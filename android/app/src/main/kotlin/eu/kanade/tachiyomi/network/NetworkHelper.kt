/*
 * Vendored Tachiyomi network API. Must stay under `eu.kanade.tachiyomi.network`
 * for extension runtime compatibility. Signatures mirror keiyoushi/extensions-lib
 * (Apache 2.0 — see NOTICE).
 *
 * Extensions resolve `Injekt.get<NetworkHelper>()` to this class at runtime, so it
 * MUST keep the `NetworkHelper(context)` constructor and the `client` property.
 * `cloudflareClient` / `cookieJar` / `defaultUserAgentProvider()` are supersets
 * provided for extensions compiled against richer extensions-lib variants.
 */
package eu.kanade.tachiyomi.network

import android.content.Context
import android.webkit.WebSettings
import com.vantara.verification.ProfileIsolationException
import com.vantara.verification.ScopeSnapshot
import com.vantara.verification.VantaraProfiles
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.CloudflareBypassException
import eu.kanade.tachiyomi.network.interceptor.BrowserVerificationInterceptor
import eu.kanade.tachiyomi.network.interceptor.BrowserVerificationException
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.io.IOException
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Application interceptor enforcing account-scope isolation for every OkHttp call:
 * 1. Binds [AndroidCookieJar] to the request's initiating [ScopeSnapshot].
 * 2. Rejects and closes any response whose account scope changed while in flight.
 * 3. Rejects any OkHttp disk-cache hit whose stored `X-Vantara-Account-Scope` tag does not
 *    match the active `(scope, epoch)` (eliminating evict-before-write cache poisoning races)
 *    and transparently refetches with [CacheControl.FORCE_NETWORK].
 */
internal class AccountScopeInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
        val expectedTag = scopeTag(scopeSnapshot)
        val request = chain.request()
        var response = AndroidCookieJar.withRequestScope(scopeSnapshot) {
            chain.proceed(request)
        }
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            response.close()
            throw IOException("Account scope changed during request")
        }
        if (response.cacheResponse != null && response.header(HEADER_CACHE_SCOPE) != expectedTag) {
            response.close()
            val forced = request.newBuilder().cacheControl(CacheControl.FORCE_NETWORK).build()
            response = AndroidCookieJar.withRequestScope(scopeSnapshot) {
                chain.proceed(forced)
            }
            if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                response.close()
                throw IOException("Account scope changed during cache-bypassed request")
            }
        }
        return response
    }

    companion object {
        const val HEADER_CACHE_SCOPE = "X-Vantara-Account-Scope"
        fun scopeTag(snapshot: ScopeSnapshot): String = "${snapshot.scope}#${snapshot.epoch}"
    }
}

/**
 * Network interceptor that stamps every network response with the initiating `(scope, epoch)`
 * before OkHttp's `CacheInterceptor` writes it to disk, and forces `Cache-Control: no-store`
 * if the account switched while the network call was in flight.
 */
internal class ScopeCacheTagNetworkInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val snapshot = AndroidCookieJar.currentRequestScope() ?: VantaraProfiles.currentScopeSnapshot()
        val response = chain.proceed(chain.request())
        return if (VantaraProfiles.isScopeCurrent(snapshot)) {
            response.newBuilder()
                .header(AccountScopeInterceptor.HEADER_CACHE_SCOPE, AccountScopeInterceptor.scopeTag(snapshot))
                .build()
        } else {
            response.newBuilder()
                .header("Cache-Control", "no-store")
                .removeHeader(AccountScopeInterceptor.HEADER_CACHE_SCOPE)
                .build()
        }
    }
}

class NetworkHelper(context: Context) {

    private val cacheDir = File(context.cacheDir, "network_cache")
    private val cacheSize = 5L * 1024 * 1024 // 5 MiB
    private val httpCache = Cache(cacheDir, cacheSize)

    init {
        VantaraProfiles.hydrate(context)
        val weakCache = WeakReference(httpCache)
        val listenerRef = AtomicReference<((String, String) -> Unit)?>(null)
        val listener: (String, String) -> Unit = { _, _ ->
            val cache = weakCache.get()
            if (cache != null) {
                cacheEvictExecutor.execute { runCatching { cache.evictAll() } }
            } else {
                listenerRef.get()?.let { VantaraProfiles.removeScopeListener(it) }
            }
        }
        listenerRef.set(listener)
        VantaraProfiles.onScopeChanged(listener)
    }

    val cookieJar = AndroidCookieJar()

    /**
     * Realistic mobile Chrome UA. Falls back to the system WebView UA when
     * available so the UA matches the WebView used for Cloudflare clearance.
     */
    private val defaultUserAgent: String by lazy {
        val major = try {
            dev.vantara.spike.ChromeUserAgent.parse(WebSettings.getDefaultUserAgent(context))?.major
        } catch (_: Throwable) {
            null
        }
        if (!major.isNullOrBlank()) {
            "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Mobile Safari/537.36"
        } else {
            FALLBACK_USER_AGENT
        }
    }

    fun defaultUserAgentProvider(): String = defaultUserAgent

    /**
     * Default client. The Cloudflare WebView solver is attached here (not only on
     * [cloudflareClient]) so any source hitting a challenge can recover, even if
     * it doesn't explicitly opt into the Cloudflare client. The interceptor is a
     * no-op for non-challenge responses.
     *
     * The interceptor set is part of the extension contract, not a detail:
     * keiyoushi's `KeiSource` base class checks this client, by simple class
     * name, for `UncaughtExceptionInterceptor`, `UserAgentInterceptor` and
     * `CloudflareInterceptor` and throws before its first request if any is
     * missing. Renaming or dropping one breaks every extension built on it.
     */
    val client: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .cache(httpCache)
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(2, TimeUnit.MINUTES)
        // محلّل الأسماء قابل للاستبدال (DNS عبر HTTPS لمضيفات محجوبة)؛ افتراضيًا النظام
        .dns(HostRouting)
        // عزل نطاق الحساب على مستوى كل طلب OkHttp وكاش القرص
        .addInterceptor(AccountScopeInterceptor())
        .addInterceptor(eu.kanade.tachiyomi.network.interceptor.TextResponseLimit())
        .addNetworkInterceptor(ScopeCacheTagNetworkInterceptor())
        // الأول دائمًا: توجيه مضيفات مسجّلة (محرك الأنمي)؛ بلا تسجيل لا يفعل شيئًا
        .addInterceptor(HostRouting)
        // http لموقع خارجي يُرقّى إلى https: السياسة تمنع غير المشفّر، والمواقع تحوّل إليه أصلًا
        .addInterceptor(eu.kanade.tachiyomi.network.interceptor.HttpsUpgradeInterceptor())
        .addNetworkInterceptor(eu.kanade.tachiyomi.network.interceptor.HttpsUpgradeInterceptor.Redirects)
        // قاطع دائرة لكل مضيف قبل إعادة المحاولة: موقع طلب التوقف (429/Retry-After) لا يُطرق من كل الإضافات
        .addInterceptor(eu.kanade.tachiyomi.network.interceptor.HostCircuitBreaker())
        // Transient GET/HEAD retry: the real-device run resolved sparkmanga.net
        // for search/details then briefly returned EAI_NODATA for chapters.
        // Retry only idempotent methods; never replay POST/PUT blindly.
        .addInterceptor { chain ->
            val request = chain.request()
            val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
            if (request.method != "GET" && request.method != "HEAD") {
                chain.proceed(request)
            } else {
                var last: IOException? = null
                var response: okhttp3.Response? = null
                repeat(3) { attempt ->
                    if (chain.call().isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                        throw IOException("Canceled or account scope changed")
                    }
                    try {
                        response = chain.proceed(request)
                        return@addInterceptor response!!
                    } catch (io: IOException) {
                        // إعادة الطلب بنفس البصمة لا تحل تحدي Cloudflare أو أخطاء العزل/الشهادة/الإلغاء/المهلة
                        if (
                            chain.call().isCanceled() ||
                            !VantaraProfiles.isScopeCurrent(scopeSnapshot) ||
                            io is ProfileIsolationException ||
                            io is CloudflareBypassException ||
                            io is BrowserVerificationException ||
                            io is javax.net.ssl.SSLException ||
                            io is java.io.InterruptedIOException
                        ) throw io
                        last = io
                        if (attempt < 2) Thread.sleep(500L * (attempt + 1))
                    }
                }
                throw last ?: IOException("GET/HEAD retry exhausted")
            }
        }
        .addInterceptor(UncaughtExceptionInterceptor())
        .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))
        .addInterceptor(BrowserVerificationInterceptor(context, ::defaultUserAgentProvider))
        .addInterceptor(CloudflareInterceptor(context, cookieJar, ::defaultUserAgentProvider))
        .addInterceptor(::sanitizeNullSlugJsonArrays)
        .build()

    /**
     * إصلاح Despair Manga وأي واجهة JSON مشابهة ترجع مصفوفة أعمال فيها سجل أو أكثر بـ`slug: null` وسط سجلات
     * صالحة: يحذف السجلات الفاسدة وحدها من المصفوفة (فقط إذا احتوت المصفوفة نفسها على سجلات بـslug نصي صالح)
     * حتى لا ينهار kotlinx.serialization على الصفحة كلها. لا يمس الردود غير JSON ولا الكائنات السليمة.
     */
    private fun sanitizeNullSlugJsonArrays(chain: okhttp3.Interceptor.Chain): okhttp3.Response {
        val res = chain.proceed(chain.request())
        if (!res.isSuccessful) return res
        val contentType = res.header("Content-Type").orEmpty()
        if (!contentType.contains("json", ignoreCase = true)) return res
        val contentLength = res.body?.contentLength() ?: -1L
        if (contentLength > MAX_JSON_SANITIZE_BYTES) return res
        val peek = runCatching { res.peekBody(MAX_JSON_SANITIZE_BYTES).string() }.getOrNull() ?: return res
        if (!NULL_SLUG_HINT.containsMatchIn(peek)) return res
        val sanitized = runCatching {
            val parsed = kotlinx.serialization.json.Json.parseToJsonElement(peek)
            val cleaned = stripNullSlugEntries(parsed)
            if (cleaned === parsed) null else cleaned.toString()
        }.getOrNull() ?: return res
        val mediaType = res.body?.contentType()
        res.close()
        return res.newBuilder()
            .body(okhttp3.ResponseBody.create(mediaType, sanitized))
            .removeHeader("Content-Length")
            .build()
    }

    private fun stripNullSlugEntries(el: kotlinx.serialization.json.JsonElement): kotlinx.serialization.json.JsonElement = when (el) {
        is kotlinx.serialization.json.JsonArray -> {
            val hasValidSlug = el.any { item ->
                val obj = item as? kotlinx.serialization.json.JsonObject ?: return@any false
                val slug = obj["slug"] as? kotlinx.serialization.json.JsonPrimitive ?: return@any false
                slug.isString && slug.content.isNotBlank()
            }
            val hasNullSlug = hasValidSlug && el.any { item ->
                val obj = item as? kotlinx.serialization.json.JsonObject ?: return@any false
                obj["slug"] is kotlinx.serialization.json.JsonNull
            }
            val filtered = if (hasNullSlug) {
                el.filterNot { item -> (item as? kotlinx.serialization.json.JsonObject)?.get("slug") is kotlinx.serialization.json.JsonNull }
            } else {
                el
            }
            val mapped = filtered.map(::stripNullSlugEntries)
            if (!hasNullSlug && mapped.indices.all { mapped[it] === filtered[it] }) el
            else kotlinx.serialization.json.JsonArray(mapped)
        }
        is kotlinx.serialization.json.JsonObject -> {
            var changed = false
            val out = LinkedHashMap<String, kotlinx.serialization.json.JsonElement>(el.size)
            for ((k, v) in el) {
                val next = stripNullSlugEntries(v)
                if (next !== v) changed = true
                out[k] = next
            }
            if (changed) kotlinx.serialization.json.JsonObject(out) else el
        }
        else -> el
    }

    /** Alias of [client]; the Cloudflare solver is already attached above. */
    val cloudflareClient: OkHttpClient
        get() = client

    companion object {
        private val cacheEvictExecutor = Executors.newSingleThreadExecutor { r ->
            Thread(r, "vantara-http-cache-evict").apply { isDaemon = true }
        }
        private const val MAX_JSON_SANITIZE_BYTES = 2L * 1024L * 1024L
        private val NULL_SLUG_HINT = Regex(""""slug"\s*:\s*null""")
        private const val FALLBACK_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) " +
                "Chrome/120.0.0.0 Mobile Safari/537.36"
    }
}
