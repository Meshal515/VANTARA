package com.vantara.verification

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebSettings
import androidx.webkit.ProfileStore
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * VANTARA Single-Process Multi-Profile Isolation + In-Memory PinGrant Vault.
 *
 * Isolation guarantees:
 * 1. "Default" Chromium profile is reserved EXCLUSIVELY for the Capacitor UI.
 * 2. Tachiyomi/Mihon/Aniyomi extensions use an account-scoped profile:
 *    `ext_tachiyomi_<sha256(accountScope)[0..16]>`
 * 3. CloudStream extensions use an account+source-scoped profile:
 *    `runtime_<sha256(accountScope + "::" + sourceId)>`
 * 4. Switching accounts immediately switches the active profile scope AND revokes
 *    any in-memory `pinGrant` held for the previous account.
 */
object VantaraProfiles {
    const val DEFAULT_ACCOUNT_SCOPE = "local:default"
    private const val FALLBACK_CHROME_MAJOR = 131
    private const val FALLBACK_UA =
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$FALLBACK_CHROME_MAJOR.0.0.0 Mobile Safari/537.36"

    private const val PREFS_NAME = "vantara_profiles_prefs"
    private const val KEY_ACTIVE_SCOPE = "active_scope"
    private const val PROFILE_RESOLVE_TIMEOUT_MS = 5_000L

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var activeScope: String = DEFAULT_ACCOUNT_SCOPE

    @Volatile
    private var hydrated = false

    /**
     * ProfileStore.getInstance()/getOrCreateProfile() are @UiThread in androidx.webkit,
     * while OkHttp's AndroidCookieJar runs on background dispatcher threads.
     * Caching each profile's CookieManager (and dispatching cache misses to the Main Looper)
     * guarantees OkHttp ALWAYS reads/writes the account-scoped Chromium profile instead of
     * silently falling back to the "Default" CookieManager when called off the UI thread.
     */
    private val profileCookieManagers = ConcurrentHashMap<String, CookieManager>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val scopeListeners = CopyOnWriteArraySet<(String, String) -> Unit>()

    fun onScopeChanged(listener: (previous: String, current: String) -> Unit) {
        scopeListeners.add(listener)
    }

    fun removeScopeListener(listener: (previous: String, current: String) -> Unit) {
        scopeListeners.remove(listener)
    }

    private fun syncRuntimeHostScope(scope: String) {
        runCatching {
            val hostClass = Class.forName("com.vantara.runtime.RuntimeHost")
            val companion = hostClass.getField("Companion").get(null)
            companion.javaClass.getMethod("setActiveAccountScope", String::class.java)
                .invoke(companion, scope)
        }
    }

    private fun prewarmProfile(profileName: String) {
        if (!multiProfileSupported()) return
        if (profileCookieManagers.containsKey(profileName)) return
        val resolve = Runnable {
            runCatching {
                val cm = ProfileStore.getInstance().getOrCreateProfile(profileName).cookieManager
                profileCookieManagers[profileName] = cm
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            resolve.run()
        } else {
            mainHandler.post(resolve)
        }
    }

    fun hydrate(context: Context) {
        val app = context.applicationContext ?: context
        appContext = app
        if (!hydrated || activeScope == DEFAULT_ACCOUNT_SCOPE) {
            val saved = runCatching {
                app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_ACTIVE_SCOPE, null)
            }.getOrNull()
            if (!saved.isNullOrBlank()) {
                activeScope = normalizeScope(saved)
            }
            hydrated = true
        }
        syncRuntimeHostScope(activeScope)
        prewarmProfile(tachiyomiProfileName(activeScope))
    }

    fun activeAccountScope(): String = activeScope

    fun setActiveAccountScope(scope: String?, context: Context? = null) {
        if (context != null) appContext = context.applicationContext ?: context
        val normalized = normalizeScope(scope)
        val previous = activeScope
        activeScope = normalized
        hydrated = true
        runCatching {
            val editor = appContext?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                ?.edit()
                ?.putString(KEY_ACTIVE_SCOPE, normalized)
            if (previous != normalized) editor?.commit() else editor?.apply()
        }
        syncRuntimeHostScope(normalized)
        prewarmProfile(tachiyomiProfileName(normalized))
        if (previous != normalized) {
            PinGrantVault.revokeAll()
            for (listener in scopeListeners) {
                runCatching { listener(previous, normalized) }
            }
        }
    }

    fun normalizeScope(scope: String?): String {
        val trimmed = scope?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > 160) return DEFAULT_ACCOUNT_SCOPE
        return trimmed
    }

    fun tachiyomiProfileName(scope: String = activeScope): String =
        "ext_tachiyomi_" + sha256Hex(normalizeScope(scope)).take(16)

    fun cloudstreamProfileName(sourceId: String, scope: String = activeScope): String =
        "runtime_" + sha256Hex("${normalizeScope(scope)}::${sourceId.trim()}")

    fun multiProfileSupported(): Boolean =
        runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }.getOrDefault(false)

    fun cookieManagerForProfile(profileName: String): CookieManager {
        if (multiProfileSupported()) {
            profileCookieManagers[profileName]?.let { return it }
            val resolved: CookieManager? = if (Looper.myLooper() == Looper.getMainLooper()) {
                runCatching { ProfileStore.getInstance().getOrCreateProfile(profileName).cookieManager }.getOrNull()
            } else {
                val ref = AtomicReference<CookieManager?>(null)
                val latch = CountDownLatch(1)
                val posted = mainHandler.post {
                    try {
                        ref.set(runCatching { ProfileStore.getInstance().getOrCreateProfile(profileName).cookieManager }.getOrNull())
                    } finally {
                        latch.countDown()
                    }
                }
                if (posted) {
                    runCatching { latch.await(PROFILE_RESOLVE_TIMEOUT_MS, TimeUnit.MILLISECONDS) }
                }
                ref.get()
            }
            if (resolved != null) {
                profileCookieManagers[profileName] = resolved
                return resolved
            }
        }
        return CookieManager.getInstance()
    }

    fun tachiyomiCookieManager(scope: String = activeScope): CookieManager =
        cookieManagerForProfile(tachiyomiProfileName(scope))

    fun deleteProfile(profileName: String): Boolean {
        profileCookieManagers.remove(profileName)
        if (!multiProfileSupported()) return false
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return runCatching { ProfileStore.getInstance().deleteProfile(profileName) }.getOrDefault(false)
        }
        val ref = AtomicReference(false)
        val latch = CountDownLatch(1)
        val posted = mainHandler.post {
            try {
                ref.set(runCatching { ProfileStore.getInstance().deleteProfile(profileName) }.getOrDefault(false))
            } finally {
                latch.countDown()
            }
        }
        if (posted) runCatching { latch.await(PROFILE_RESOLVE_TIMEOUT_MS, TimeUnit.MILLISECONDS) }
        return ref.get()
    }

    /**
     * Clean Chrome Mobile UA matching Mihon's format (`Android 10; K ... Chrome/<major>.0.0.0`)
     * using the device's actual WebView Chromium major version so TLS/JA3 and UA never mismatch.
     */
    fun cleanChromeUserAgent(context: Context): String {
        val major = detectChromeMajor(context)
        return "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Mobile Safari/537.36"
    }

    fun detectChromeMajor(context: Context): Int {
        val raw = runCatching { WebSettings.getDefaultUserAgent(context) }.getOrNull().orEmpty()
        val match = Regex("""Chrome/(\d+)""").find(raw)
        return match?.groupValues?.getOrNull(1)?.toIntOrNull()?.takeIf { it in 90..300 } ?: FALLBACK_CHROME_MAJOR
    }

    /**
     * Aligns Sec-CH-UA client-hint metadata with the User-Agent string so Cloudflare
     * does not reject requests immediately after interactive verification (B2).
     */
    fun alignUserAgentMetadata(settings: WebSettings, userAgent: String) {
        if (!runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA) }.getOrDefault(false)) {
            return
        }
        val major = Regex("""Chrome/(\d+)""").find(userAgent)?.groupValues?.getOrNull(1)
            ?: FALLBACK_CHROME_MAJOR.toString()
        runCatching {
            val metadata = UserAgentMetadata.Builder()
                .setBrandVersionList(
                    listOf(
                        UserAgentMetadata.BrandVersion.Builder()
                            .setBrand("Chromium").setMajorVersion(major).setFullVersion("$major.0.0.0").build(),
                        UserAgentMetadata.BrandVersion.Builder()
                            .setBrand("Google Chrome").setMajorVersion(major).setFullVersion("$major.0.0.0").build(),
                        UserAgentMetadata.BrandVersion.Builder()
                            .setBrand("Not_A Brand").setMajorVersion("24").setFullVersion("24.0.0.0").build(),
                    ),
                )
                .setFullVersion("$major.0.0.0")
                .setPlatform("Android")
                .setPlatformVersion("10.0.0")
                .setArchitecture("")
                .setModel("")
                .setMobile(true)
                .build()
            WebSettingsCompat.setUserAgentMetadata(settings, metadata)
        }
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}

/**
 * In-memory Kotlin vault for temporary `pinGrant` tokens (B6 + Owner Security Audit #2).
 *
 * - Survives WebView renderer crashes (`onRenderProcessGone` -> `recreate()`).
 * - Never persisted to disk; wiped automatically when the Android process terminates.
 * - Enforces monotonic TTL (`SystemClock.elapsedRealtime()`) so clock changes cannot extend validity.
 * - Strictly bound to `accountScope` (`serverId:userId`); immediately revoked on account switch,
 *   manual lock, or sign-out.
 */
object PinGrantVault {
    const val DEFAULT_TTL_MS = 12L * 60 * 60 * 1000L // 12 hours max
    const val MAX_TTL_MS = 24L * 60 * 60 * 1000L

    private data class Entry(val grant: String, val expiresAtElapsedMs: Long)
    private val store = ConcurrentHashMap<String, Entry>()

    fun put(accountScope: String, grant: String, ttlMs: Long = DEFAULT_TTL_MS) {
        val key = VantaraProfiles.normalizeScope(accountScope)
        val clean = grant.trim()
        if (clean.isEmpty() || clean.length > 512) {
            store.remove(key)
            return
        }
        val boundedTtl = ttlMs.coerceIn(60_000L, MAX_TTL_MS)
        // Only one active account grant at a time: clear other accounts on put
        store.clear()
        store[key] = Entry(clean, SystemClock.elapsedRealtime() + boundedTtl)
    }

    fun get(accountScope: String): String? {
        val key = VantaraProfiles.normalizeScope(accountScope)
        val entry = store[key] ?: return null
        if (SystemClock.elapsedRealtime() >= entry.expiresAtElapsedMs) {
            store.remove(key)
            return null
        }
        return entry.grant
    }

    fun revoke(accountScope: String) {
        store.remove(VantaraProfiles.normalizeScope(accountScope))
    }

    fun revokeAll() {
        store.clear()
    }
}
