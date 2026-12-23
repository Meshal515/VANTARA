package com.vantara.verification

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * Thrown when Chromium MULTI_PROFILE isolation is supported by the device yet
 * per-account profile resolution or WebView binding fails. Callers MUST treat
 * this as a fail-closed isolation error and NEVER fall back to the "Default"
 * Capacitor UI profile.
 */
class ProfileIsolationException(message: String, cause: Throwable? = null) : IOException(message, cause)

/**
 * Immutable account-scope token captured at the start of an async/network
 * operation so late completions or retries after an account switch abort safely.
 */
data class ScopeSnapshot(val scope: String, val epoch: Long)

/**
 * VANTARA Single-Process Multi-Profile Isolation + In-Memory PinGrant Vault.
 *
 * Isolation guarantees:
 * 1. "Default" Chromium profile is reserved EXCLUSIVELY for the Capacitor UI.
 * 2. Tachiyomi/Mihon/Aniyomi extensions use an account-scoped profile:
 *    `ext_tachiyomi_<sha256(accountScope)[0..16]>`
 * 3. CloudStream extensions use an account+source-scoped profile:
 *    `runtime_<sha256(accountScope + "::" + sourceId)>`
 * 4. When MULTI_PROFILE is supported, profile resolution/binding FAILS CLOSED
 *    (`ProfileIsolationException`) rather than silently falling back to the
 *    global `CookieManager.getInstance()`.
 * 5. Switching accounts atomically advances `scopeEpoch`, revokes any previous
 *    account's `PinGrantVault` entry, preserves the single-profile owner's
 *    sessions on legacy WebViews without MULTI_PROFILE while restricting
 *    secondary accounts (Fail Closed), and notifies listeners outside the lock.
 */
object VantaraProfiles {
    const val DEFAULT_ACCOUNT_SCOPE = "local:default"
    private const val FALLBACK_CHROME_MAJOR = 131
    private const val FALLBACK_UA =
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$FALLBACK_CHROME_MAJOR.0.0.0 Mobile Safari/537.36"

    private const val PREFS_NAME = "vantara_profiles_prefs"
    private const val KEY_ACTIVE_SCOPE = "active_scope"
    private const val KEY_SINGLE_PROFILE_OWNER = "single_profile_owner_scope"
    private const val PROFILE_RESOLVE_TIMEOUT_MS = 5_000L
    private const val MAX_CACHED_PROFILES = 32

    private val scopeLock = Any()
    private val cacheLock = Any()

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var currentSnapshot: ScopeSnapshot = ScopeSnapshot(DEFAULT_ACCOUNT_SCOPE, 0L)

    @Volatile
    private var singleProfileOwnerScope: String? = null

    @Volatile
    private var hydrated = false

    @Volatile
    private var scopeExplicitlyConfirmed = false

    private val scopeEpoch = AtomicLong(0L)

    /**
     * Bounded LRU cache of account-scoped profile CookieManagers.
     * ProfileStore.getInstance()/getOrCreateProfile() are @UiThread in androidx.webkit,
     * while OkHttp's AndroidCookieJar runs on background dispatcher threads.
     */
    private val profileCookieManagers = object : LinkedHashMap<String, CookieManager>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CookieManager>?): Boolean =
            size > MAX_CACHED_PROFILES
    }

    private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    private val scopeListeners = CopyOnWriteArraySet<(String, String) -> Unit>()

    // Test-injectable hooks (defaulting to real Android WebView/ProfileStore APIs).
    @Volatile
    internal var multiProfileSupportProvider: () -> Boolean = {
        runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }.getOrDefault(false)
    }

    @Volatile
    internal var profileCookieManagerResolver: (String) -> CookieManager? = { profileName ->
        resolveProfileCookieManagerOnUiThread(profileName)
    }

    @Volatile
    internal var defaultCookieManagerProvider: () -> CookieManager = {
        CookieManager.getInstance()
    }

    @Volatile
    internal var cookieWiper: (CookieManager) -> Boolean = { cm ->
        wipeCookieManagerSync(cm)
    }

    @Volatile
    internal var runtimeHostScopeSync: (String) -> Unit = { scope ->
        syncRuntimeHostScope(scope)
    }

    internal fun resetForTesting() {
        synchronized(scopeLock) {
            appContext = null
            scopeEpoch.set(0L)
            currentSnapshot = ScopeSnapshot(DEFAULT_ACCOUNT_SCOPE, 0L)
            singleProfileOwnerScope = null
            hydrated = false
            scopeExplicitlyConfirmed = false
            PinGrantVault.revokeAll()
        }
        synchronized(cacheLock) {
            profileCookieManagers.clear()
        }
        scopeListeners.clear()
        multiProfileSupportProvider = {
            runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }.getOrDefault(false)
        }
        profileCookieManagerResolver = { profileName -> resolveProfileCookieManagerOnUiThread(profileName) }
        defaultCookieManagerProvider = { CookieManager.getInstance() }
        cookieWiper = { cm -> wipeCookieManagerSync(cm) }
        runtimeHostScopeSync = { scope -> syncRuntimeHostScope(scope) }
    }

    fun onScopeChanged(listener: (previous: String, current: String) -> Unit) {
        scopeListeners.add(listener)
    }

    fun removeScopeListener(listener: (previous: String, current: String) -> Unit) {
        scopeListeners.remove(listener)
    }

    private val runtimeSyncLock = Any()

    /** الحالي لحظة التنفيذ لا ما طلبه صاحب النداء: تبديلان متزامنان لا يتركان المحرك على الحساب الأول. */
    private fun syncRuntimeHostToCurrent() = synchronized(runtimeSyncLock) { runtimeHostScopeSync(currentSnapshot.scope) }

    private fun syncRuntimeHostScope(scope: String) {
        runCatching {
            val hostClass = Class.forName("com.vantara.runtime.RuntimeHost")
            val companion = hostClass.getField("Companion").get(null)
            companion.javaClass.getMethod("setActiveAccountScope", String::class.java)
                .invoke(companion, scope)
        }.onFailure {
            // محرك غير موجود في هذه النسخة طبيعي؛ غيره يعني أن المحرك بقي على حساب آخر
            if (it !is ClassNotFoundException) runCatching { android.util.Log.e("VantaraProfiles", "RUNTIME_SCOPE_SYNC_FAILED ${it.javaClass.simpleName}") }
        }
    }

    private fun prewarmProfile(profileName: String) {
        if (!multiProfileSupported()) return
        synchronized(cacheLock) {
            if (profileCookieManagers.containsKey(profileName)) return
        }
        val resolve = Runnable {
            runCatching {
                val cm = ProfileStore.getInstance().getOrCreateProfile(profileName).cookieManager
                synchronized(cacheLock) { profileCookieManagers[profileName] = cm }
            }
        }
        runCatching {
            if (Looper.myLooper() == Looper.getMainLooper()) {
                resolve.run()
            } else {
                mainHandler.post(resolve)
            }
        }
    }

    fun hydrate(context: Context) {
        val app = context.applicationContext ?: context
        val resolvedScope: String
        synchronized(scopeLock) {
            appContext = app
            if (!hydrated) {
                val prefs = runCatching {
                    app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                }.getOrNull()
                val saved = runCatching { prefs?.getString(KEY_ACTIVE_SCOPE, null) }.getOrNull()
                if (!saved.isNullOrBlank()) {
                    val normalized = normalizeScope(saved)
                    currentSnapshot = ScopeSnapshot(normalized, scopeEpoch.get())
                    scopeExplicitlyConfirmed = true
                }
                val savedOwner = runCatching { prefs?.getString(KEY_SINGLE_PROFILE_OWNER, null) }.getOrNull()
                if (!savedOwner.isNullOrBlank()) {
                    singleProfileOwnerScope = normalizeScope(savedOwner)
                    scopeExplicitlyConfirmed = true
                }
                hydrated = true
            }
            resolvedScope = currentSnapshot.scope
        }
        syncRuntimeHostToCurrent()
        prewarmProfile(tachiyomiProfileName(resolvedScope))
    }

    fun activeAccountScope(): String = currentSnapshot.scope

    /** الواجهة حدّدت الحساب (ولو كان المحلي)، لا افتراض ما قبل الإقلاع. */
    internal fun scopeConfirmed(): Boolean = scopeExplicitlyConfirmed

    fun currentScopeEpoch(): Long = currentSnapshot.epoch

    fun currentScopeSnapshot(): ScopeSnapshot = currentSnapshot

    internal fun <T> withScopeLock(block: (ScopeSnapshot) -> T): T = synchronized(scopeLock) {
        block(currentSnapshot)
    }

    fun isScopeCurrent(snapshot: ScopeSnapshot): Boolean =
        currentSnapshot == snapshot

    /**
     * On devices without MULTI_PROFILE, returns whether [scope] is permitted to access
     * the single shared source-session CookieManager without cross-account leakage.
     */
    fun isSourceSessionAllowedForScope(scope: String = currentSnapshot.scope): Boolean {
        if (multiProfileSupported()) return true
        val normalized = normalizeScope(scope)
        synchronized(scopeLock) {
            val owner = singleProfileOwnerScope
            if (owner == null) {
                return normalized != DEFAULT_ACCOUNT_SCOPE || scopeExplicitlyConfirmed
            }
            return owner == normalized
        }
    }

    private fun wipeCookieManagerSync(cm: CookieManager): Boolean {
        // Must NOT deadlock Android's main Looper awaiting a callback posted to the main Looper.
        val isRealMainThread = runCatching {
            val main = Looper.getMainLooper()
            main != null && Looper.myLooper() == main
        }.getOrDefault(false)
        if (isRealMainThread) {
            return false
        }
        val latch = CountDownLatch(1)
        val started = runCatching {
            cm.removeAllCookies { latch.countDown() }
            true
        }.getOrDefault(false)
        if (!started) return false
        val completed = try {
            latch.await(PROFILE_RESOLVE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
        if (!completed) return false
        return runCatching {
            cm.flush()
            true
        }.getOrDefault(false)
    }

    /**
     * Explicit user-initiated release of the single-profile source-session owner
     * (never invoked automatically on account switch so sessions are preserved).
     *
     * Security contract (Fail Closed):
     * On devices without MULTI_PROFILE, releasing ownership MUST synchronously await
     * `removeAllCookies(callback)` + `flush()` BEFORE clearing `singleProfileOwnerScope`
     * so the next account can NEVER inherit or race with the previous owner's cookies.
     * Also advances `scopeEpoch`, revokes `PinGrantVault`, and notifies scope listeners so
     * any in-flight request from the released session is invalidated immediately.
     */
    fun releaseSingleProfileOwner(): Boolean {
        val targetApp: Context?
        val currentScope: String
        synchronized(scopeLock) {
            if (!multiProfileSupported()) {
                val wiped = runCatching {
                    cookieWiper(defaultCookieManagerProvider())
                }.getOrDefault(false)
                if (!wiped) {
                    return false
                }
            }
            singleProfileOwnerScope = null
            currentScope = currentSnapshot.scope
            val nextEpoch = scopeEpoch.incrementAndGet()
            currentSnapshot = ScopeSnapshot(currentScope, nextEpoch)
            PinGrantVault.revokeAll()
            targetApp = appContext
        }
        runCatching {
            targetApp?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                ?.edit()
                ?.remove(KEY_SINGLE_PROFILE_OWNER)
                ?.commit()
        }
        for (listener in scopeListeners) {
            runCatching { listener(currentScope, currentScope) }
        }
        return true
    }

    fun setActiveAccountScope(scope: String?, context: Context? = null): ScopeSnapshot {
        val normalized = normalizeScope(scope)
        val previous: String
        val changed: Boolean
        val targetApp: Context?
        val updatedSnapshot: ScopeSnapshot
        synchronized(scopeLock) {
            if (context != null) appContext = context.applicationContext ?: context
            targetApp = appContext
            previous = currentSnapshot.scope
            changed = previous != normalized
            val nextEpoch = if (changed) scopeEpoch.incrementAndGet() else scopeEpoch.get()
            updatedSnapshot = ScopeSnapshot(normalized, nextEpoch)
            currentSnapshot = updatedSnapshot
            hydrated = true
            scopeExplicitlyConfirmed = true
            if (changed) {
                // Consistent lock order: scopeLock -> PinGrantVault.lock
                PinGrantVault.onScopeTransition(previous, normalized, nextEpoch)
            }
        }
        runCatching {
            val editor = targetApp?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                ?.edit()
                ?.putString(KEY_ACTIVE_SCOPE, normalized)
            if (changed) editor?.commit() else editor?.apply()
        }
        syncRuntimeHostToCurrent()
        prewarmProfile(tachiyomiProfileName(normalized))
        if (changed) {
            for (listener in scopeListeners) {
                runCatching { listener(previous, normalized) }
            }
        }
        return updatedSnapshot
    }

    fun normalizeScope(scope: String?): String {
        val trimmed = scope?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > 160) return DEFAULT_ACCOUNT_SCOPE
        return trimmed
    }

    fun tachiyomiProfileName(scope: String = currentSnapshot.scope): String =
        "ext_tachiyomi_" + sha256Hex(normalizeScope(scope)).take(16)

    fun cloudstreamProfileName(sourceId: String, scope: String = currentSnapshot.scope): String =
        "runtime_" + sha256Hex("${normalizeScope(scope)}::${sourceId.trim()}")

    fun multiProfileSupported(): Boolean = multiProfileSupportProvider()

    private fun resolveProfileCookieManagerOnUiThread(profileName: String): CookieManager? {
        return if (Looper.myLooper() == Looper.getMainLooper()) {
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
                try {
                    latch.await(PROFILE_RESOLVE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    return null
                }
            }
            ref.get()
        }
    }

    /**
     * Claims or validates single-account ownership on devices without MULTI_PROFILE.
     * - Refuses to claim ownership during unconfirmed cold boot (`local:default` before
     *   `setActiveAccountScope` or persisted hydration) so a background probe cannot lock
     *   out a signed-in user on first launch.
     * - Once confirmed, claims ownership for ANY active account including local (`local:default`)
     *   so a local account's cookies can never be silently inherited by a later signed-in account.
     * - Never wipes the owner's sessions on switch; restricts any second account with
     *   [ProfileIsolationException] instead of risking cross-account session leakage.
     */
    @Throws(ProfileIsolationException::class)
    private fun ensureSingleProfileOwner(scope: String) {
        val normalized = normalizeScope(scope)
        val persistApp: Context?
        synchronized(scopeLock) {
            val owner = singleProfileOwnerScope
            if (owner == null) {
                if (normalized == DEFAULT_ACCOUNT_SCOPE && !scopeExplicitlyConfirmed) {
                    throw ProfileIsolationException(
                        "Account scope is not confirmed yet during cold boot; refusing to bind single-profile ownership to local:default",
                    )
                }
                singleProfileOwnerScope = normalized
                persistApp = appContext
            } else if (owner != normalized) {
                throw ProfileIsolationException(
                    "MULTI_PROFILE is unavailable on this WebView: source sessions are restricted to the active single-profile account to prevent cross-account leakage",
                )
            } else {
                persistApp = null
            }
        }
        if (persistApp != null) {
            runCatching {
                persistApp.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_SINGLE_PROFILE_OWNER, normalized)
                    .commit()
            }
        }
    }

    /**
     * Resolves the CookieManager for [profileName].
     *
     * Security contract (Fail Closed):
     * - When MULTI_PROFILE is supported, this NEVER falls back to `CookieManager.getInstance()`
     *   (the Default Capacitor UI profile). If profile resolution fails or times out, it throws
     *   [ProfileIsolationException] so the caller aborts instead of leaking/mixing cookies.
     * - When MULTI_PROFILE is unavailable on an older WebView, binds source sessions to ONE active
     *   account (including local) without wiping sessions on switch, and restricts secondary accounts
     *   with [ProfileIsolationException] rather than risking cross-account exposure.
     */
    @Throws(ProfileIsolationException::class)
    fun cookieManagerForProfile(profileName: String, scope: String = currentSnapshot.scope): CookieManager {
        if (multiProfileSupported()) {
            synchronized(cacheLock) {
                profileCookieManagers[profileName]?.let { return it }
            }
            val resolved = try {
                profileCookieManagerResolver(profileName)
            } catch (t: Throwable) {
                throw ProfileIsolationException("Failed to resolve isolated WebView profile '$profileName'", t)
            }
            if (resolved != null) {
                synchronized(cacheLock) {
                    profileCookieManagers[profileName] = resolved
                }
                return resolved
            }
            throw ProfileIsolationException("Isolated WebView profile '$profileName' unavailable; refusing Default fallback")
        }
        ensureSingleProfileOwner(scope)
        return defaultCookieManagerProvider()
    }

    /**
     * Verifies that [view] is strictly bound to [profileName] and caches its CookieManager so
     * WebView and OkHttp ALWAYS share the exact same isolated store. Fails closed on mismatch.
     */
    @Throws(ProfileIsolationException::class)
    fun verifyWebViewProfile(view: WebView, profileName: String, scope: String = currentSnapshot.scope): CookieManager {
        if (!multiProfileSupported()) {
            ensureSingleProfileOwner(scope)
            return defaultCookieManagerProvider()
        }
        val profile = try {
            WebViewCompat.getProfile(view)
        } catch (t: Throwable) {
            throw ProfileIsolationException("Failed to verify WebView profile '$profileName'", t)
        }
        if (profile.name != profileName) {
            throw ProfileIsolationException(
                "WebView profile mismatch: expected '$profileName' but got '${profile.name}'",
            )
        }
        val cm = profile.cookieManager
        synchronized(cacheLock) {
            profileCookieManagers[profileName] = cm
        }
        return cm
    }

    @Throws(ProfileIsolationException::class)
    fun tachiyomiCookieManager(scope: String = currentSnapshot.scope): CookieManager =
        cookieManagerForProfile(tachiyomiProfileName(scope), scope)

    @Throws(ProfileIsolationException::class)
    fun tachiyomiCookieManagerForSnapshot(snapshot: ScopeSnapshot): CookieManager? {
        if (!isScopeCurrent(snapshot)) return null
        return tachiyomiCookieManager(snapshot.scope)
    }

    fun deleteProfile(profileName: String): Boolean {
        synchronized(cacheLock) {
            profileCookieManagers.remove(profileName)
        }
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
        if (posted) {
            try {
                latch.await(PROFILE_RESOLVE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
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
 * - Strictly bound to `(accountScope, scopeEpoch)` under a single lock so concurrent `put` and
 *   account switches can NEVER interleave or leave an old account's grant alive.
 */
object PinGrantVault {
    const val DEFAULT_TTL_MS = 12L * 60 * 60 * 1000L // 12 hours max
    const val MAX_TTL_MS = 24L * 60 * 60 * 1000L

    private data class Entry(
        val scope: String,
        val epoch: Long,
        val grant: String,
        val expiresAtElapsedMs: Long,
    )

    private val lock = Any()
    private var activeEntry: Entry? = null

    @Volatile
    internal var elapsedRealtimeProvider: () -> Long = { SystemClock.elapsedRealtime() }

    /**
     * Stores [grant] for [accountScope] ONLY if it matches the currently active account scope
     * AND (when [expectedEpoch] is provided) the exact [ScopeSnapshot.epoch] from when the
     * operation started — blocking delayed `A -> B -> A` ABA replays.
     */
    fun put(
        accountScope: String,
        grant: String,
        ttlMs: Long = DEFAULT_TTL_MS,
        expectedEpoch: Long? = null,
    ): Boolean {
        val key = VantaraProfiles.normalizeScope(accountScope)
        val clean = grant.trim()
        return VantaraProfiles.withScopeLock { snapshot ->
            synchronized(lock) {
                if (expectedEpoch != null && snapshot.epoch != expectedEpoch) {
                    return@withScopeLock false
                }
                if (clean.isEmpty() || clean.length > 512) {
                    if (activeEntry?.scope == key) activeEntry = null
                    return@withScopeLock false
                }
                if (key != snapshot.scope && (snapshot.scope != VantaraProfiles.DEFAULT_ACCOUNT_SCOPE || VantaraProfiles.scopeConfirmed())) {
                    // Reject stale write targeting a different account than the active scope.
                    return@withScopeLock false
                }
                val boundedTtl = ttlMs.coerceIn(60_000L, MAX_TTL_MS)
                val now = elapsedRealtimeProvider()
                activeEntry = Entry(
                    scope = key,
                    epoch = snapshot.epoch,
                    grant = clean,
                    expiresAtElapsedMs = now + boundedTtl,
                )
                true
            }
        }
    }

    fun put(snapshot: ScopeSnapshot, grant: String, ttlMs: Long = DEFAULT_TTL_MS): Boolean =
        put(snapshot.scope, grant, ttlMs, expectedEpoch = snapshot.epoch)

    fun get(accountScope: String): String? {
        val key = VantaraProfiles.normalizeScope(accountScope)
        return VantaraProfiles.withScopeLock { snapshot ->
            synchronized(lock) {
                val entry = activeEntry ?: return@withScopeLock null
                if (entry.scope != key || entry.epoch != snapshot.epoch) {
                    return@withScopeLock null
                }
                if (elapsedRealtimeProvider() >= entry.expiresAtElapsedMs) {
                    activeEntry = null
                    return@withScopeLock null
                }
                entry.grant
            }
        }
    }

    internal fun onScopeTransition(previousScope: String, nextScope: String, nextEpoch: Long) {
        synchronized(lock) {
            val current = activeEntry ?: return
            // Cold-boot race allowance: if a grant for nextScope arrived moments before
            // setActiveAccountScope transitioned out of DEFAULT_ACCOUNT_SCOPE, rebind its epoch.
            // On ANY real account switch (A -> B or A -> default), revoke unconditionally.
            if (previousScope == VantaraProfiles.DEFAULT_ACCOUNT_SCOPE && current.scope == nextScope) {
                activeEntry = current.copy(epoch = nextEpoch)
            } else {
                activeEntry = null
            }
        }
    }

    fun revoke(accountScope: String, expectedEpoch: Long? = null) {
        val key = VantaraProfiles.normalizeScope(accountScope)
        synchronized(lock) {
            val current = activeEntry ?: return
            if (current.scope != key) return
            if (expectedEpoch != null && current.epoch != expectedEpoch) return
            activeEntry = null
        }
    }

    fun revokeAll() {
        synchronized(lock) {
            activeEntry = null
        }
    }
}
