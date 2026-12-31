/*
 * Vendored Tachiyomi network API. Inspired by Mihon's WebView-based
 * CloudflareInterceptor (Apache 2.0 — see NOTICE), extended to also handle
 * fingerprint-gated image CDNs that issue no solvable cookie.
 *
 * When a request is rejected by a Cloudflare challenge (HTTP 403/503 from
 * `cloudflare`, or a `cf-mitigated: challenge` header) we recover in two ways,
 * using a WebView attached to the live Activity window (a detached WebView has
 * its JS timers throttled and never completes the challenge):
 *
 *  1. Cookie solve — load the host root (an HTML document) so Cloudflare serves
 *     the managed/Turnstile challenge, let it run, and poll the shared
 *     [AndroidCookieJar] for the host-scoped `cf_clearance` cookie. Once set,
 *     the OkHttp retry (and every later request to that host) carries it.
 *
 *  2. WebView byte-fetch — some image CDNs (e.g. s2.<site>) gate on the client's
 *     TLS/HTTP fingerprint rather than a cookie: the real WebView is served the
 *     image directly while OkHttp is permanently 403'd, and no `cf_clearance` is
 *     ever issued. For those we load the asset in the WebView (which passes) and
 *     read its bytes via a same-origin JS `fetch`, returning them as a synthetic
 *     OkHttp response so the rest of the app is none the wiser.
 *
 * The WebView User-Agent MUST match the OkHttp User-Agent or a cf_clearance
 * cookie is rejected, so we reuse the request's User-Agent for the WebView.
 */
package eu.kanade.tachiyomi.network.interceptor

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import com.vantara.verification.ProfileIsolationException
import com.vantara.verification.ScopeSnapshot
import com.vantara.verification.VantaraProfiles
import eu.kanade.tachiyomi.network.AndroidCookieJar
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.io.IOException
import java.lang.ref.WeakReference
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.ReentrantLock

internal enum class CloudflareCooldownAction {
    TRY_SILENT,
    SKIP_IMAGE_NON_INTERACTIVE,
    IN_INTERACTIVE_COOLDOWN,
}

internal fun classifyCloudflareCooldownAction(
    isImage: Boolean,
    lastInteractiveFailedAt: Long?,
    now: Long,
): CloudflareCooldownAction = when {
    lastInteractiveFailedAt != null && now - lastInteractiveFailedAt < SILENT_RETRY_MS ->
        CloudflareCooldownAction.IN_INTERACTIVE_COOLDOWN
    isImage ->
        CloudflareCooldownAction.SKIP_IMAGE_NON_INTERACTIVE
    else ->
        CloudflareCooldownAction.TRY_SILENT
}

private fun startsLikeText(bytes: ByteArray): Boolean {
    val bom = bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()
    val first = bytes.drop(if (bom) 3 else 0).take(256).firstOrNull { it.toInt() !in setOf(0x20, 0x09, 0x0A, 0x0D) }
    return first == '<'.code.toByte() || first == '{'.code.toByte()
}

internal data class ValidatedByteFetch(val mime: String, val bytes: ByteArray)

/**
 * Native-side validator for WebView `fetch -> data:` responses.
 * Enforces byte cap BEFORE and AFTER Base64 decoding, rejects HTML/text masquerading as images,
 * and rejects browser-verification HTML shells so a synthetic 200 OK can never poison callers.
 */
internal fun validateWebViewByteFetch(
    dataUrl: String?,
    isImageRequest: Boolean,
    maxBytes: Int = 12 * 1024 * 1024,
    decoder: (String) -> ByteArray = { b64 -> Base64.decode(b64, Base64.DEFAULT) },
): ValidatedByteFetch? {
    if (dataUrl.isNullOrBlank()) return null
    val maxEncodedChars = ((maxBytes.toLong() * 4L) / 3L) + 2048L
    if (dataUrl.length > maxEncodedChars) return null
    val comma = dataUrl.indexOf(',')
    if (comma <= 0) return null
    val meta = dataUrl.substring(0, comma).lowercase()
    if (!meta.startsWith("data:") || !meta.contains(";base64")) return null
    val mime = meta.substringAfter("data:").substringBefore(';').trim()
    if (mime.isEmpty()) return null
    if (isImageRequest && (mime.startsWith("text/") || mime.contains("html") || mime.contains("xml") || mime.contains("json"))) {
        return null
    }
    val bytes = try {
        decoder(dataUrl.substring(comma + 1))
    } catch (_: Throwable) {
        return null
    }
    if (bytes.isEmpty() || bytes.size > maxBytes) return null
    // صفحة خطأ أو حجب بنوع «صورة»: لا صيغة صورة تبدأ بـ«<» (SVG مرفوض أعلاه) أو «{»
    if (isImageRequest && startsLikeText(bytes)) return null
    if (mime.contains("text/html")) {
        val sample = String(bytes, 0, minOf(bytes.size, 32 * 1024), Charsets.UTF_8)
        if (looksLikeBrowserVerification(mime, sample)) return null
    }
    return ValidatedByteFetch(mime, bytes)
}

/**
 * Concurrency-safe bounded per-host lock registry.
 *
 * Unlike a LinkedHashMap checking `eldest.value.isLocked == false`, entries are
 * reference-counted inside the registry monitor (`refs++` before returning, `refs--`
 * on release). An entry can NEVER be evicted while any thread holds a handle to it,
 * preventing two threads for the same host from ever acquiring different ReentrantLock
 * instances under LRU pressure.
 */
internal class RefCountedHostLocks(private val maxEntries: Int = 128) {
    internal class Entry(val key: String, val lock: ReentrantLock = ReentrantLock(true), var refs: Int = 0)

    private val map = LinkedHashMap<String, Entry>(32, 0.75f, true)

    fun acquireHandle(host: String): Entry {
        val key = host.trim().lowercase()
        synchronized(map) {
            val entry = map.getOrPut(key) { Entry(key) }
            entry.refs++
            evictIdleLocked()
            return entry
        }
    }

    fun releaseHandle(entry: Entry) {
        synchronized(map) {
            if (entry.refs > 0) entry.refs--
            evictIdleLocked()
        }
    }

    private fun evictIdleLocked() {
        if (map.size <= maxEntries) return
        val it = map.entries.iterator()
        while (map.size > maxEntries && it.hasNext()) {
            val candidate = it.next().value
            if (candidate.refs == 0 && !candidate.lock.isLocked) {
                it.remove()
            }
        }
    }

    internal fun size(): Int = synchronized(map) { map.size }
}

class CloudflareInterceptor(
    private val context: Context,
    private val cookieManager: AndroidCookieJar,
    private val defaultUserAgentProvider: () -> String,
) : Interceptor {

    private val handler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private val scopeListener: (String, String) -> Unit

    init {
        val weakSelf = WeakReference(this)
        val listenerRef = AtomicReference<((String, String) -> Unit)?>(null)
        val listener: (String, String) -> Unit = { _, _ ->
            val inst = weakSelf.get()
            if (inst != null) {
                inst.resetAccountState()
            } else {
                listenerRef.get()?.let { VantaraProfiles.removeScopeListener(it) }
            }
        }
        listenerRef.set(listener)
        scopeListener = listener
        synchronized(companionLock) {
            current?.let { prev -> VantaraProfiles.removeScopeListener(prev.scopeListener) }
            current = this
            VantaraProfiles.onScopeChanged(listener)
        }
    }

    /** مسح حالات التبريد والفشل الصامت عند تبديل الحساب لمنع تسرب حالات التحقق بين الحسابات. */
    fun resetAccountState() {
        silentFailedAt.clear()
        userPassedAt.clear()
        passiveChallengeUntil.clear()
        byteFetchHosts.clear()
        lastSolvedAtByHost.clear()
    }

    /**
     * حلّ صامت لتحدٍّ غير تفاعلي يطلبه محرك آخر (محرك CloudStream المعزول): نفس الـWebView المخفي ونفس
     * الكشف عن التحدي التفاعلي. يرجع قيمة cf_clearance للمضيف أو null (تحدٍّ يطلب إنسانًا، لا تحدّي،
     * لا نافذة أمامية، أو انتهاء المهلة). لا يفتح واجهة ولا يحذف كوكيز. لا يُنادى من الخيط الرئيسي.
     */
    fun silentClearance(url: String, userAgent: String): String? {
        val target = url.toHttpUrlOrNull() ?: return null
        val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
        val request = Request.Builder().url(target).header("User-Agent", userAgent).build()
        val handle = hostLocks.acquireHandle(target.host)
        val deadlineMs = System.currentTimeMillis() + OP_DEADLINE_MS
        val outcome = try {
            if (!lockCancellable(handle.lock, null, scopeSnapshot, deadlineMs)) return null
            try {
                solveClearance(request, scopeSnapshot = scopeSnapshot, call = null, deadlineMs = deadlineMs)
            } finally {
                handle.lock.unlock()
            }
        } finally {
            hostLocks.releaseHandle(handle)
        }
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) return null
        if (outcome != SolveOutcome.SOLVED && outcome != SolveOutcome.NOT_A_CHALLENGE) return null
        return clearanceValue(target, scopeSnapshot)
    }

    /** Bounded per-host locks so one slow/blocked host never stalls unrelated hosts. */
    private val lastSolvedAtByHost = BoundedHostMap<Long>(MAX_HOST_ENTRIES)

    /** آخر حل صامت فشل لكل مضيف أمام تحدٍّ يطلب إنسانًا (CFI1): مشترك لتصفيره فور التحقق الناجح. */
    private val silentFailedAt = sharedSilentFailedAt

    /** فحص الخلفية لا يعيد فتح تحدّي تفاعلي لنفس المضيف مع كل سيرفر. */
    private val passiveChallengeUntil = sharedPassiveChallengeUntil

    /** المستخدم أكمل تحقق المضيف في صفحته ولم يقبل الموقع طلبًا بعدها حتى الآن. */
    private val userPassedAt = sharedUserPassedAt

    /** Hosts known to gate on fingerprint (no cookie possible) → byte-fetch. */
    private val byteFetchHosts = BoundedHostMap<Long>(MAX_HOST_ENTRIES)

    private fun proceedScoped(chain: Interceptor.Chain, request: Request, scopeSnapshot: ScopeSnapshot): Response {
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            throw IOException("Account scope changed before proceeding request for ${request.url.host}")
        }
        val response = AndroidCookieJar.withRequestScope(scopeSnapshot) {
            chain.proceed(request)
        }
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            response.close()
            throw IOException("Account scope changed during request for ${request.url.host}")
        }
        return response
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
        val response = proceedScoped(chain, request, scopeSnapshot)

        if (!response.isChallenge()) {
            // الموقع قبل الجلسة: تحدٍّ لاحق (تغيّرت الشبكة، انتهى الكوكي) تحقق جديد لا رفض للجلسة نفسها
            userPassedAt.remove(request.url.host.lowercase())
            return response
        }

        Log.i(TAG, "Cloudflare challenge detected for ${request.url.host}")
        if (classifyCloudflareRequest(response.code, response.header("Server"), response.header("cf-mitigated"), request.isImageRequest()) == CloudflareRequestKind.HUMAN_CHALLENGE) {
            response.close()
            return humanChallenge(chain, request, scopeSnapshot)
        }
        response.close()

        val host = request.url.host.lowercase()
        val handle = hostLocks.acquireHandle(host)
        val deadlineMs = System.currentTimeMillis() + OP_DEADLINE_MS
        try {
            val hostLock = handle.lock
            if (!lockCancellable(hostLock, chain.call(), scopeSnapshot, deadlineMs)) {
                throw cloudflareError(request)
            }
            try {
                if (!VantaraProfiles.isScopeCurrent(scopeSnapshot) || chain.call().isCanceled()) {
                    throw cloudflareError(request)
                }

                // A concurrent/earlier solve may have already cleared this host.
                if (hasClearance(request.url, scopeSnapshot)) {
                    val retry = proceedScoped(chain, request, scopeSnapshot)
                    if (!retry.isChallenge()) return retry
                    retry.close()
                }

                // Passive cooldown: fail fast without spamming duplicate human-verification prompts.
                if (eu.kanade.tachiyomi.network.HostRouting.hiddenOnly(host) &&
                    System.currentTimeMillis() < (passiveChallengeUntil[host] ?: 0L)) {
                    throw unsolvedError(request, scopeSnapshot, fresh = false)
                }

                // Host previously found to be fingerprint-gated: skip the (useless)
                // cookie solve and fetch the bytes through the browser engine.
                if (byteFetchHosts[host] != null) {
                    return byteFetchResponse(request, scopeSnapshot, chain.call(), deadlineMs)
                        ?: throw cloudflareError(request)
                }

                // Try to obtain a cf_clearance cookie for the whole host.
                val now = System.currentTimeMillis()
                val lastSolvedAt = lastSolvedAtByHost[host] ?: 0L
                val recentlyTried = lastSolvedAt > 0L && now - lastSolvedAt < RECENT_SOLVE_MS
                if (!recentlyTried) {
                    lastSolvedAtByHost[host] = now
                    when (solveClearance(request, dropStale = true, scopeSnapshot = scopeSnapshot, call = chain.call(), deadlineMs = deadlineMs)) {
                        SolveOutcome.SOLVED -> {
                            val retry = proceedScoped(chain, request, scopeSnapshot)
                            if (!retry.isChallenge()) return retry
                            retry.close()
                            // Cookie obtained but the host still blocks OkHttp → fingerprint.
                        }
                        // Freshly confirmed interactive challenge: record cooldown and report once.
                        SolveOutcome.INTERACTIVE -> {
                            if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                                if (eu.kanade.tachiyomi.network.HostRouting.hiddenOnly(host)) {
                                    passiveChallengeUntil[host] = System.currentTimeMillis() + PASSIVE_CHALLENGE_COOLDOWN_MS
                                }
                                throw unsolvedError(request, scopeSnapshot, fresh = true)
                            }
                            throw cloudflareError(request)
                        }
                        SolveOutcome.RENDERER_GONE -> throw rendererGoneError(request)
                        SolveOutcome.ISOLATION_FAILED -> throw ProfileIsolationException("Cloudflare WebView isolation failed for $host")
                        SolveOutcome.CANCELLED -> throw cloudflareError(request)
                        SolveOutcome.NOT_A_CHALLENGE, SolveOutcome.TIMEOUT -> Unit
                    }
                }

                if (chain.call().isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    throw cloudflareError(request)
                }

                // Fall back to fetching the resource through the WebView.
                val fetched = byteFetchResponse(request, scopeSnapshot, chain.call(), deadlineMs)
                if (fetched != null) {
                    byteFetchHosts[host] = System.currentTimeMillis()
                    return fetched
                }
                throw cloudflareError(request)
            } finally {
                hostLock.unlock()
            }
        } finally {
            hostLocks.releaseHandle(handle)
        }
    }

    /**
     * CFI1 بلا تعليق وبلا تحديات كاذبة:
     * 1. إن وُجد `cf_clearance` حديث يُجرَّب فورًا (ثم WebView byte-fetch إذا بقي TLS مرفوضًا).
     * 2. الصور (أغلفة/صفحات) لا تنشئ WebView مخفيًا ولا ترفع طلب تحقق بشري دون دليل تفاعلي سابق.
     * 3. التبريد بعد تحدّي تفاعلي سابق يرفض بسرعة دون إعادة استدعاء `SourceVerificationRequests.require`.
     * 4. فقط عند إثبات `SolveOutcome.INTERACTIVE` حديثًا على نفس نطاق الحساب يُبلَّغ `SourceVerificationRequests.require`.
     */
    private fun humanChallenge(chain: Interceptor.Chain, request: Request, scopeSnapshot: ScopeSnapshot): Response {
        val host = request.url.host.lowercase()
        val now = System.currentTimeMillis()
        val deadlineMs = now + OP_DEADLINE_MS

        if (humanChallengeFirstStep(hasClearance(request.url, scopeSnapshot), request.isImageRequest(), silentFailedAt[host], now) == HumanChallengeStep.RETRY_WITH_CLEARANCE) {
            val retry = proceedScoped(chain, request, scopeSnapshot)
            if (!retry.isChallenge()) {
                silentFailedAt.remove(host)
                return retry
            }
            retry.close()
            byteFetchResponse(request, scopeSnapshot, chain.call(), deadlineMs)?.let {
                byteFetchHosts[host] = System.currentTimeMillis()
                silentFailedAt.remove(host)
                return it
            }
        }

        when (classifyCloudflareCooldownAction(request.isImageRequest(), silentFailedAt[host], System.currentTimeMillis())) {
            CloudflareCooldownAction.IN_INTERACTIVE_COOLDOWN ->
                // Interactive challenge was already proven and reported during this cooldown window;
                // fail fast without firing duplicate verification prompts.
                throw unsolvedError(request, scopeSnapshot, fresh = false)
            CloudflareCooldownAction.SKIP_IMAGE_NON_INTERACTIVE ->
                // Image requests skip hidden WebView to avoid scroll jank, AND do NOT claim
                // human verification is required without fresh interactive evidence.
                throw cloudflareError(request)
            CloudflareCooldownAction.TRY_SILENT -> Unit
        }

        val clearanceBeforeWait = clearanceValue(request.url, scopeSnapshot)
        val handle = hostLocks.acquireHandle(host)
        try {
            val hostLock = handle.lock
            if (!lockCancellable(hostLock, chain.call(), scopeSnapshot, deadlineMs)) {
                throw cloudflareError(request)
            }
            try {
                if (chain.call().isCanceled() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    throw cloudflareError(request)
                }
                // Re-check cooldown after waiting on host lock (another thread may have just resolved or hit interactive).
                val failedAfterWait = silentFailedAt[host]
                if (failedAfterWait != null && System.currentTimeMillis() - failedAfterWait < SILENT_RETRY_MS) {
                    throw unsolvedError(request, scopeSnapshot, fresh = false)
                }
                val clearanceNow = clearanceValue(request.url, scopeSnapshot)
                if (clearanceNow != null && clearanceNow != clearanceBeforeWait) {
                    val retry = proceedScoped(chain, request, scopeSnapshot)
                    if (!retry.isChallenge()) {
                        silentFailedAt.remove(host)
                        return retry
                    }
                    retry.close()
                }
                val outcome = solveClearance(request, dropStale = true, scopeSnapshot = scopeSnapshot, call = chain.call(), deadlineMs = deadlineMs)
                if (outcome == SolveOutcome.SOLVED) {
                    val retry = proceedScoped(chain, request, scopeSnapshot)
                    if (!retry.isChallenge()) {
                        silentFailedAt.remove(host)
                        return retry
                    }
                    retry.close()
                    // Cookie issued cleanly, yet host still rejects OkHttp TLS fingerprint -> serve via WebView
                    byteFetchResponse(request, scopeSnapshot, chain.call(), deadlineMs)?.let {
                        byteFetchHosts[host] = System.currentTimeMillis()
                        silentFailedAt.remove(host)
                        return it
                    }
                }
                when (outcome) {
                    SolveOutcome.RENDERER_GONE -> throw rendererGoneError(request)
                    SolveOutcome.ISOLATION_FAILED -> throw ProfileIsolationException("Cloudflare WebView isolation failed for $host")
                    else -> Unit
                }
                if (!VantaraProfiles.isScopeCurrent(scopeSnapshot) || unsolvedChallenge(outcome, null, 0L) == UnsolvedChallenge.TRANSIENT) throw cloudflareError(request)
                silentFailedAt[host] = System.currentTimeMillis()
                throw unsolvedError(request, scopeSnapshot, fresh = true)
            } finally {
                hostLock.unlock()
            }
        } finally {
            hostLocks.releaseHandle(handle)
        }
    }

    private fun lockCancellable(
        lock: ReentrantLock,
        call: Call?,
        scopeSnapshot: ScopeSnapshot,
        deadlineMs: Long,
    ): Boolean {
        while (true) {
            if (call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) return false
            val remaining = deadlineMs - System.currentTimeMillis()
            if (remaining <= 0L) return false
            val waitMs = minOf(remaining, LOCK_POLL_MS)
            try {
                if (lock.tryLock(waitMs, TimeUnit.MILLISECONDS)) return true
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        }
    }

    private fun acquireWebViewSlot(call: Call?, scopeSnapshot: ScopeSnapshot, deadlineMs: Long): Boolean {
        while (true) {
            if (call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) return false
            val remaining = deadlineMs - System.currentTimeMillis()
            if (remaining <= 0L) return false
            val waitMs = minOf(remaining, LOCK_POLL_MS)
            try {
                if (webViewSlots.tryAcquire(waitMs, TimeUnit.MILLISECONDS)) return true
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        }
    }

    private fun cloudflareError(request: Request): IOException =
        CloudflareBypassException("Failed to bypass Cloudflare for ${request.url.host}", interactive = false)

    /**
     * The site answered «challenge» and nothing hidden got past it. It waits for the user, unless the user has just
     * passed it and the site still refuses the app: asking again would be an endless loop, so that is said instead.
     * Within the cooldown ([fresh] = false) it fails fast; the ledger keeps one entry per site and announces only a new
     * one, so a request it no longer lists gets its button back without a second prompt.
     */
    private fun unsolvedError(request: Request, scopeSnapshot: ScopeSnapshot, fresh: Boolean): IOException {
        val host = request.url.host
        if (unsolvedChallenge(SolveOutcome.INTERACTIVE, userPassedAt[host.lowercase()], System.currentTimeMillis()) == UnsolvedChallenge.REJECTED)
            return CloudflareBypassException("Cloudflare rejected the verified session for $host", interactive = false, host = host, rejected = true)
        if (VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            SourceVerificationRequests.require(
                request.url, request.header("User-Agent") ?: defaultUserAgentProvider(),
            )
        }
        return CloudflareBypassException(
            if (fresh) "Cloudflare wants a human check for $host; open the site in the WebView to pass it"
            else "Cloudflare interactive verification already pending for $host",
            interactive = true, host = host,
        )
    }

    private fun rendererGoneError(request: Request): IOException =
        CloudflareBypassException(
            "WebView renderer terminated while checking ${request.url.host}; source probe can resume safely",
            interactive = false,
        )

    @Throws(ProfileIsolationException::class)
    private fun hasClearance(url: HttpUrl, scopeSnapshot: ScopeSnapshot): Boolean =
        try {
            cookieManager.get(url, scopeSnapshot).any { it.name == "cf_clearance" }
        } catch (e: ProfileIsolationException) {
            throw e
        } catch (_: Throwable) {
            false
        }

    @Throws(ProfileIsolationException::class)
    private fun clearanceValue(url: HttpUrl, scopeSnapshot: ScopeSnapshot): String? =
        try {
            cookieManager.get(url, scopeSnapshot).firstOrNull { it.name == "cf_clearance" }?.value
        } catch (e: ProfileIsolationException) {
            throw e
        } catch (_: Throwable) {
            null
        }

    private fun Response.isChallenge(): Boolean {
        return classifyCloudflareRequest(code, header("Server"), header("cf-mitigated"), request.isImageRequest()) != CloudflareRequestKind.NONE
    }

    private fun Request.isImageRequest(): Boolean {
        if (header("Accept")?.startsWith("image/") == true) return true
        val path = url.encodedPath.lowercase()
        return IMAGE_EXTENSIONS.any { path.endsWith(it) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun solveClearance(
        request: Request,
        dropStale: Boolean = false,
        scopeSnapshot: ScopeSnapshot = VantaraProfiles.currentScopeSnapshot(),
        call: Call? = null,
        deadlineMs: Long = System.currentTimeMillis() + TIMEOUT_SEC * 1000L,
    ): SolveOutcome {
        if (!acquireWebViewSlot(call, scopeSnapshot, deadlineMs)) return SolveOutcome.CANCELLED
        val latch = CountDownLatch(1)
        val webView = AtomicReference<WebView?>(null)
        val outcome = AtomicReference(SolveOutcome.TIMEOUT)
        val active = AtomicBoolean(true)
        val challengeFound = AtomicBoolean(false)
        val rootUrl = request.url.newBuilder()
            .encodedPath("/")
            .query(null)
            .fragment(null)
            .build()
            .toString()
        val cookieUrl = request.url
        val userAgent = request.header("User-Agent") ?: defaultUserAgentProvider()
        val staleClearance = if (dropStale) clearanceValue(cookieUrl, scopeSnapshot) else null
        Log.i(TAG, "Solving Cloudflare clearance via $rootUrl")

        fun isBypassed(): Boolean =
            VantaraProfiles.isScopeCurrent(scopeSnapshot) &&
                clearanceValue(cookieUrl, scopeSnapshot).let { it != null && it != staleClearance }

        fun finish(result: SolveOutcome) {
            if (outcome.compareAndSet(SolveOutcome.TIMEOUT, result)) {
                latch.countDown()
            }
        }

        val poller = object : Runnable {
            override fun run() {
                if (!active.get()) return
                if (call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    finish(SolveOutcome.CANCELLED)
                    return
                }
                if (isBypassed()) {
                    finish(SolveOutcome.SOLVED)
                } else if (latch.count > 0) {
                    handler.postDelayed(this, POLL_MS)
                }
            }
        }

        try {
            handler.post {
                if (!active.get() || call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    finish(SolveOutcome.CANCELLED)
                    return@post
                }
                val view = try {
                    newWebView(userAgent, scopeSnapshot)
                } catch (_: ProfileIsolationException) {
                    finish(SolveOutcome.ISOLATION_FAILED)
                    return@post
                } catch (_: RuntimeException) {
                    finish(SolveOutcome.TIMEOUT)
                    return@post
                }
                webView.set(view)
                if (!active.get() || call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    destroyOnMain(webView.getAndSet(null))
                    finish(SolveOutcome.CANCELLED)
                    return@post
                }
                view.addJavascriptInterface(
                    object {
                        @JavascriptInterface
                        fun interactiveDetected() {
                            if (!active.get() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) return
                            Log.i(TAG, "Cloudflare challenge for ${request.url.host} needs interaction")
                            finish(SolveOutcome.INTERACTIVE)
                        }
                    },
                    "kagari",
                )
                view.webViewClient = object : WebViewClient() {
                    override fun onReceivedHttpError(
                        view: WebView,
                        req: WebResourceRequest,
                        errorResponse: WebResourceResponse,
                    ) {
                        if (!req.isForMainFrame || !active.get()) return
                        val mitigated = errorResponse.responseHeaders
                            ?.entries
                            ?.firstOrNull { it.key.equals("cf-mitigated", ignoreCase = true) }
                            ?.value
                        if (mitigated.equals("challenge", ignoreCase = true)) {
                            challengeFound.set(true)
                        } else if (!challengeFound.get()) {
                            finish(SolveOutcome.NOT_A_CHALLENGE)
                        }
                    }

                    override fun onReceivedError(
                        view: WebView,
                        req: WebResourceRequest,
                        error: WebResourceError,
                    ) {
                        if (!req.isForMainFrame || !active.get()) return
                        finish(SolveOutcome.TIMEOUT)
                    }

                    override fun onPageFinished(view: WebView, url: String) {
                        if (!active.get()) return
                        if (isBypassed()) {
                            finish(SolveOutcome.SOLVED)
                            return
                        }
                        if (!challengeFound.get()) {
                            finish(SolveOutcome.NOT_A_CHALLENGE)
                            return
                        }
                        view.evaluateJavascript(INTERACTIVE_LISTENER_JS, null)
                    }

                    override fun onRenderProcessGone(
                        view: WebView,
                        detail: RenderProcessGoneDetail,
                    ): Boolean {
                        Log.e(
                            TAG,
                            "WebView renderer gone during Cloudflare solve; didCrash=${detail.didCrash()} host=${request.url.host}",
                        )
                        webView.compareAndSet(view, null)
                        finish(SolveOutcome.RENDERER_GONE)
                        destroyOnMain(view)
                        return true
                    }
                }
                view.loadUrl(rootUrl, mapOf("User-Agent" to userAgent))
                handler.postDelayed(poller, POLL_MS)
            }

            // Cancellable bounded await (never waits an extra 100s on a hidden WebView).
            val solveEnd = minOf(deadlineMs, System.currentTimeMillis() + TIMEOUT_SEC * 1000L)
            while (latch.count > 0) {
                if (call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    finish(SolveOutcome.CANCELLED)
                    break
                }
                val rem = solveEnd - System.currentTimeMillis()
                if (rem <= 0L) break
                try {
                    if (latch.await(minOf(rem, LOCK_POLL_MS), TimeUnit.MILLISECONDS)) break
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    finish(SolveOutcome.CANCELLED)
                    break
                }
            }
            // Cookie may have landed between the last poll and the deadline.
            if (outcome.get() == SolveOutcome.TIMEOUT && isBypassed()) {
                outcome.compareAndSet(SolveOutcome.TIMEOUT, SolveOutcome.SOLVED)
            }
        } finally {
            active.set(false)
            destroyOnMain(webView.getAndSet(null)) { handler.removeCallbacks(poller) }
            webViewSlots.release()
        }

        val result = outcome.get()
        if (result == SolveOutcome.SOLVED && VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            try {
                VantaraProfiles.tachiyomiCookieManager().flush()
            } catch (_: ProfileIsolationException) {
                return SolveOutcome.ISOLATION_FAILED
            } catch (_: RuntimeException) {
                // Transient cookie flush error
            }
            Log.i(TAG, "Cloudflare clearance obtained for ${request.url.host}")
        } else {
            Log.i(TAG, "Cloudflare solve for ${request.url.host} ended: $result")
        }
        return result
    }

    /**
     * Loads the exact asset in the WebView (which passes Cloudflare's fingerprint
     * gate) and reads its bytes with a same-origin JS fetch, returning them as a
     * synthetic OkHttp response after native-side size & MIME validation.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private fun byteFetchResponse(
        request: Request,
        scopeSnapshot: ScopeSnapshot,
        call: Call?,
        deadlineMs: Long,
    ): Response? {
        if (request.method != "GET") return null
        if (!acquireWebViewSlot(call, scopeSnapshot, deadlineMs)) return null
        return try {
            runByteFetchResponse(request, scopeSnapshot, call, deadlineMs)
        } finally {
            webViewSlots.release()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun runByteFetchResponse(
        request: Request,
        scopeSnapshot: ScopeSnapshot,
        call: Call?,
        deadlineMs: Long,
    ): Response? {
        val latch = CountDownLatch(1)
        val webView = AtomicReference<WebView?>(null)
        val dataUrl = AtomicReference<String?>(null)
        val active = AtomicBoolean(true)
        val isolationFailed = AtomicReference<ProfileIsolationException?>(null)

        val url = request.url.toString()
        val userAgent = request.header("User-Agent") ?: defaultUserAgentProvider()
        val referer = request.header("Referer")
        Log.d(TAG, "Fetching via WebView $url")

        try {
            handler.post {
                if (!active.get() || call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    latch.countDown()
                    return@post
                }
                val view = try {
                    newWebView(userAgent, scopeSnapshot)
                } catch (e: ProfileIsolationException) {
                    isolationFailed.set(e)
                    latch.countDown()
                    return@post
                } catch (_: Throwable) {
                    latch.countDown()
                    return@post
                }
                webView.set(view)
                if (!active.get() || call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                    destroyOnMain(webView.getAndSet(null))
                    latch.countDown()
                    return@post
                }
                view.addJavascriptInterface(
                    object {
                        @JavascriptInterface
                        fun onData(data: String) {
                            if (!active.get() || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) return
                            dataUrl.compareAndSet(null, data)
                            latch.countDown()
                        }

                        @JavascriptInterface
                        fun onError(message: String) {
                            Log.w(TAG, "WebView fetch failed: $message")
                            latch.countDown()
                        }
                    },
                    "ImgFetch",
                )
                view.webViewClient = object : WebViewClient() {
                    override fun onReceivedError(
                        view: WebView,
                        req: WebResourceRequest,
                        error: WebResourceError,
                    ) {
                        if (req.isForMainFrame) latch.countDown()
                    }

                    override fun onPageFinished(view: WebView, url: String) {
                        if (!active.get()) return
                        view.evaluateJavascript(BYTE_FETCH_JS, null)
                    }

                    override fun onRenderProcessGone(
                        view: WebView,
                        detail: RenderProcessGoneDetail,
                    ): Boolean {
                        Log.e(
                            TAG,
                            "WebView renderer gone during byte fetch; didCrash=${detail.didCrash()} host=${request.url.host}",
                        )
                        webView.compareAndSet(view, null)
                        latch.countDown()
                        destroyOnMain(view)
                        return true
                    }
                }
                val headers = mutableMapOf("User-Agent" to userAgent)
                if (!referer.isNullOrBlank()) headers["Referer"] = referer
                view.loadUrl(url, headers)
            }

            val fetchEnd = minOf(deadlineMs, System.currentTimeMillis() + TIMEOUT_SEC * 1000L)
            while (latch.count > 0) {
                if (call?.isCanceled() == true || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) break
                val rem = fetchEnd - System.currentTimeMillis()
                if (rem <= 0L) break
                try {
                    if (latch.await(minOf(rem, LOCK_POLL_MS), TimeUnit.MILLISECONDS)) break
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
        } finally {
            active.set(false)
            destroyOnMain(webView.getAndSet(null))
        }

        isolationFailed.get()?.let { throw it }
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) return null
        val validated = validateWebViewByteFetch(
            dataUrl = dataUrl.get(),
            isImageRequest = request.isImageRequest(),
            maxBytes = MAX_WEBVIEW_IMAGE_BYTES,
        ) ?: return null

        Log.d(TAG, "WebView fetch ok bytes=${validated.bytes.size} type=${validated.mime} for ${request.url}")
        return Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .header("Content-Type", validated.mime)
            .body(validated.bytes.toResponseBody(validated.mime.toMediaTypeOrNull()))
            .build()
    }

    private fun warnIfWebViewOutdated() {
        if (warnedOutdated) return
        val version = WebView.getCurrentWebViewPackage()?.versionName ?: return
        val major = version.substringBefore('.').toIntOrNull() ?: return
        if (major >= MINIMUM_WEBVIEW_VERSION) return
        warnedOutdated = true
        Log.w(TAG, "Android System WebView is older than the supported verification baseline")
    }

    @Volatile
    private var warnedOutdated = false

    @SuppressLint("SetJavaScriptEnabled")
    @Throws(ProfileIsolationException::class)
    private fun newWebView(userAgent: String, scopeSnapshot: ScopeSnapshot): WebView {
        warnIfWebViewOutdated()
        if (!VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
            throw ProfileIsolationException("Account scope changed before WebView creation")
        }
        val activity = WebViewActivityHolder.get()
        val view = WebView(activity ?: throw IllegalStateException("No foreground WebView owner"))
        try {
            val expectedProfile = VantaraProfiles.tachiyomiProfileName(scopeSnapshot.scope)
            val targetProfile = VantaraProfiles.tachiyomiProfileName()
            if (targetProfile != expectedProfile || !VantaraProfiles.isScopeCurrent(scopeSnapshot)) {
                throw ProfileIsolationException("Account scope changed during Cloudflare WebView setup")
            }
            val cookieStore = if (VantaraProfiles.multiProfileSupported()) {
                // Fail-closed: NEVER swallow WebViewCompat.setProfile failures!
                WebViewCompat.setProfile(view, targetProfile)
                VantaraProfiles.verifyWebViewProfile(view, targetProfile, scopeSnapshot.scope)
            } else {
                VantaraProfiles.tachiyomiCookieManager(scopeSnapshot.scope)
            }
            @Suppress("DEPRECATION")
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                userAgentString = userAgent
            }
            setMatchingUserAgentMetadata(view, userAgent)
            com.vantara.web.SourcePages.calm(view)
            cookieStore.apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(view, true)
            }
            (activity.window?.decorView as? ViewGroup)?.let { decor ->
                view.layoutParams = ViewGroup.LayoutParams(1, 1)
                view.alpha = 0f
                decor.addView(view)
            }
            return view
        } catch (t: Throwable) {
            runCatching { view.destroy() }
            if (t is ProfileIsolationException) throw t
            throw ProfileIsolationException("Failed to initialize isolated Cloudflare WebView", t)
        }
    }

    /**
     * `settings.userAgentString` وحده غير كافٍ في Chromium الحديث: Sec-CH-UA
     * يبقى معلنًا عن Android WebView. Cloudflare يرى التناقض ويحجب الطلب.
     */
    private fun setMatchingUserAgentMetadata(view: WebView, userAgent: String) = dev.vantara.spike.alignUserAgentMetadata(view, userAgent)

    private fun destroyOnMain(view: WebView?, also: () -> Unit = {}) {
        handler.post {
            also()
            view?.let {
                (it.parent as? ViewGroup)?.removeView(it)
                runCatching { it.stopLoading() }
                runCatching { it.webViewClient = WebViewClient() }
                runCatching { it.removeJavascriptInterface("ImgFetch") }
                runCatching { it.removeJavascriptInterface("kagari") }
                runCatching { it.destroy() }
            }
        }
    }

    /** Bounded synchronized host map preventing unbounded memory growth across browsing sessions. */
    private class BoundedHostMap<V>(private val maxEntries: Int) {
        private val map = object : LinkedHashMap<String, V>(32, 0.75f, true) {
            override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, V>?): Boolean =
                size > maxEntries
        }

        operator fun get(key: String): V? = synchronized(map) { map[key] }
        operator fun set(key: String, value: V) { synchronized(map) { map[key] = value } }
        fun remove(key: String) { synchronized(map) { map.remove(key) } }
        fun clear() { synchronized(map) { map.clear() } }
        fun removeMatching(predicate: (String) -> Boolean) {
            synchronized(map) {
                val it = map.keys.iterator()
                while (it.hasNext()) {
                    if (predicate(it.next())) it.remove()
                }
            }
        }
    }

    companion object {
        private const val TAG = "CloudflareInterceptor"
        private val companionLock = Any()

        /** آخر نسخة أنشأها NetworkHelper؛ يصل منها محرك CloudStream إلى الحل الصامت دون نسخة ثانية. */
        @Volatile @JvmStatic var current: CloudflareInterceptor? = null
            private set

        private const val TIMEOUT_SEC = 20L
        private const val OP_DEADLINE_MS = 25_000L
        private const val LOCK_POLL_MS = 150L
        private const val POLL_MS = 400L
        private const val RECENT_SOLVE_MS = 15_000L
        private const val PASSIVE_CHALLENGE_COOLDOWN_MS = 2 * 60_000L
        private const val MAX_WEBVIEW_IMAGE_BYTES = 12 * 1024 * 1024
        private const val MAX_HOST_ENTRIES = 128
        private const val MAX_CONCURRENT_WEBVIEWS = 2
        private val IMAGE_EXTENSIONS = listOf(".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif")

        /** Mihon's floor; older Chromium is rejected by the challenge script itself. */
        private const val MINIMUM_WEBVIEW_VERSION = 118

        private const val INTERACTIVE_LISTENER_JS =
            "addEventListener('message',function(e){var d=e.data;" +
                "if(d&&d.source==='cloudflare-challenge'&&d.event==='interactiveBegin'){" +
                "kagari.interactiveDetected()}})"

        private val BYTE_FETCH_JS =
            "fetch(location.href).then(function(r){" +
                "if(!r.ok){ImgFetch.onError('http '+r.status);return null}" +
                "return r.blob()})" +
                ".then(function(b){if(!b)return;" +
                "if(b.size>$MAX_WEBVIEW_IMAGE_BYTES){ImgFetch.onError('too-large '+b.size);return;}" +
                "var f=new FileReader();" +
                "f.onload=function(){ImgFetch.onData(f.result)};" +
                "f.onerror=function(){ImgFetch.onError('read')};" +
                "f.readAsDataURL(b)}).catch(function(e){ImgFetch.onError(''+e)})"

        private val webViewSlots = Semaphore(MAX_CONCURRENT_WEBVIEWS, true)
        private val hostLocks = RefCountedHostLocks(MAX_HOST_ENTRIES)

        private val sharedSilentFailedAt = BoundedHostMap<Long>(MAX_HOST_ENTRIES)
        private val sharedUserPassedAt = BoundedHostMap<Long>(MAX_HOST_ENTRIES)
        private val sharedPassiveChallengeUntil = BoundedHostMap<Long>(MAX_HOST_ENTRIES)

        /** تصفير مهل التبريد السلبية لمضيف (ونطاقاته الفرعية) فور نجاح التحقق (Section 12). */
        fun clearCooldown(host: String) {
            val h = host.trim().lowercase()
            if (h.isEmpty()) return
            val matches: (String) -> Boolean = { k ->
                val lk = k.lowercase()
                lk == h || lk.endsWith(".$h") || h.endsWith(".$lk")
            }
            sharedSilentFailedAt.removeMatching(matches)
            sharedPassiveChallengeUntil.removeMatching(matches)
            sharedUserPassedAt[h] = System.currentTimeMillis()
        }
    }
}

/**
 * A Cloudflare challenge the hidden WebView could not clear. [interactive] is
 * true when Cloudflare explicitly asked for a human, which the app turns into
 * an "open in WebView" prompt rather than a generic "didn't respond".
 */
class CloudflareBypassException(
    message: String,
    val interactive: Boolean,
    val host: String? = null,
    /** The user passed the site's page, yet it still refuses the app's own requests. */
    val rejected: Boolean = false,
) : IOException(message)
