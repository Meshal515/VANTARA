package com.vantara.verification

import android.webkit.CookieManager
import com.vantara.plugins.SafDocumentSessionStore
import eu.kanade.tachiyomi.network.AndroidCookieJar
import eu.kanade.tachiyomi.network.interceptor.BrowserVerifyState
import eu.kanade.tachiyomi.network.interceptor.CloudflareCooldownAction
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.RefCountedHostLocks
import eu.kanade.tachiyomi.network.interceptor.classifyBrowserVerificationOutcome
import eu.kanade.tachiyomi.network.interceptor.classifyCloudflareCooldownAction
import eu.kanade.tachiyomi.network.interceptor.SILENT_RETRY_MS
import eu.kanade.tachiyomi.network.interceptor.validateWebViewByteFetch
import okhttp3.Call
import okhttp3.Connection
import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class Unit1EngineeringLoopTest {

    @Before
    fun setUp() {
        VantaraProfiles.resetForTesting()
        VantaraProfiles.runtimeHostScopeSync = {}
        PinGrantVault.elapsedRealtimeProvider = { 100_000L }
    }

    @After
    fun tearDown() {
        VantaraProfiles.resetForTesting()
    }

    // ───────────────────────── VantaraProfiles + PinGrantVault ─────────────────────────

    @Test
    fun multiProfileSupportedFailsClosedAndNeverFallsBackToDefaultCookieManager() {
        val defaultAccessed = AtomicBoolean(false)
        VantaraProfiles.multiProfileSupportProvider = { true }
        VantaraProfiles.profileCookieManagerResolver = { null }
        VantaraProfiles.defaultCookieManagerProvider = {
            defaultAccessed.set(true)
            throw AssertionError("Default CookieManager MUST NEVER be accessed when MULTI_PROFILE is supported")
        }

        try {
            VantaraProfiles.tachiyomiCookieManager("srv:alice")
            fail("Expected ProfileIsolationException when MULTI_PROFILE resolution returns null")
        } catch (_: ProfileIsolationException) {
            assertFalse("Default CookieManager must never be touched on MULTI_PROFILE failure", defaultAccessed.get())
        }
    }

    @Test
    fun nonMultiProfilePreservesOwnerSessionsOnSwitchAndRestrictsSecondAccount() {
        val defaultCalls = AtomicInteger(0)
        // Use a dummy subclass via reflection/null-safe sentinel? CookieManager is abstract; we can subclass it directly in JVM!
        val fakeCm = object : CookieManager() {
            override fun setAcceptCookie(accept: Boolean) {}
            override fun acceptCookie(): Boolean = true
            override fun setAcceptThirdPartyCookies(webview: android.webkit.WebView?, accept: Boolean) {}
            override fun acceptThirdPartyCookies(webview: android.webkit.WebView?): Boolean = true
            override fun setCookie(url: String?, value: String?) {}
            override fun setCookie(url: String?, value: String?, callback: android.webkit.ValueCallback<Boolean>?) {}
            override fun getCookie(url: String?): String = ""
            override fun removeSessionCookie() {}
            override fun removeSessionCookies(callback: android.webkit.ValueCallback<Boolean>?) {}
            override fun removeAllCookie() { throw AssertionError("Must NOT wipe owner cookies on account switch") }
            override fun removeAllCookies(callback: android.webkit.ValueCallback<Boolean>?) {
                throw AssertionError("Must NOT wipe owner cookies on account switch")
            }
            override fun hasCookies(): Boolean = true
            override fun removeExpiredCookie() {}
            override fun flush() {}
        }

        VantaraProfiles.multiProfileSupportProvider = { false }
        VantaraProfiles.defaultCookieManagerProvider = {
            defaultCalls.incrementAndGet()
            fakeCm
        }

        // First active account binds ownership cleanly.
        VantaraProfiles.setActiveAccountScope("srv:alice")
        assertTrue(VantaraProfiles.isSourceSessionAllowedForScope("srv:alice"))
        assertEquals(fakeCm, VantaraProfiles.tachiyomiCookieManager("srv:alice"))
        assertEquals(1, defaultCalls.get())

        // Switching to Bob does NOT wipe Alice's cookies, AND restricts Bob from accessing Alice's CookieManager.
        VantaraProfiles.setActiveAccountScope("srv:bob")
        assertFalse(VantaraProfiles.isSourceSessionAllowedForScope("srv:bob"))
        try {
            VantaraProfiles.tachiyomiCookieManager("srv:bob")
            fail("Expected ProfileIsolationException for second account on non-MULTI_PROFILE device")
        } catch (_: ProfileIsolationException) {
            assertEquals("Default CM must not be served to second account", 1, defaultCalls.get())
        }

        // Switching back to Alice restores access without ever having wiped Alice's cookies.
        VantaraProfiles.setActiveAccountScope("srv:alice")
        assertTrue(VantaraProfiles.isSourceSessionAllowedForScope("srv:alice"))
        assertEquals(fakeCm, VantaraProfiles.tachiyomiCookieManager("srv:alice"))
    }

    @Test
    fun pinGrantVaultAtomicallyRevokesOnAccountSwitchAndRejectsStaleCrossAccountPut() {
        var now = 1_000_000L
        PinGrantVault.elapsedRealtimeProvider = { now }

        VantaraProfiles.setActiveAccountScope("srv:alice")
        val aliceSnap = VantaraProfiles.currentScopeSnapshot()
        assertTrue(PinGrantVault.put("srv:alice", "grant-alice-123"))
        assertEquals("grant-alice-123", PinGrantVault.get("srv:alice"))

        // Switch to Bob: epoch advances, Alice's snapshot becomes stale, Alice's grant is revoked.
        VantaraProfiles.setActiveAccountScope("srv:bob")
        assertFalse(VantaraProfiles.isScopeCurrent(aliceSnap))
        assertNull(PinGrantVault.get("srv:alice"))

        // Delayed put from Alice while Bob is active MUST be rejected!
        assertFalse(PinGrantVault.put("srv:alice", "stale-alice-grant"))
        assertNull(PinGrantVault.get("srv:alice"))

        // Bob can store his grant and it expires monotonically.
        assertTrue(PinGrantVault.put("srv:bob", "grant-bob-456", ttlMs = 60_000L))
        assertEquals("grant-bob-456", PinGrantVault.get("srv:bob"))
        now += 60_001L
        assertNull(PinGrantVault.get("srv:bob"))
    }

    @Test
    fun pinGrantVaultConcurrentPutAndAccountSwitchNeverLeaksOldAccountGrant() {
        PinGrantVault.elapsedRealtimeProvider = { 500_000L }
        val pool = Executors.newFixedThreadPool(2)
        try {
            for (round in 0 until 80) {
                VantaraProfiles.setActiveAccountScope("srv:alice-$round")
                val gate = CountDownLatch(1)
                val f1 = pool.submit {
                    gate.await()
                    PinGrantVault.put("srv:alice-$round", "secret-alice-$round")
                }
                val f2 = pool.submit {
                    gate.await()
                    VantaraProfiles.setActiveAccountScope("srv:bob-$round")
                }
                gate.countDown()
                f1.get(3, TimeUnit.SECONDS)
                f2.get(3, TimeUnit.SECONDS)
                // After switching to Bob, Alice's grant must NEVER be readable!
                assertNull("Round $round leaked Alice grant after switch to Bob", PinGrantVault.get("srv:alice-$round"))
            }
        } finally {
            pool.shutdownNow()
        }
    }

    // ───────────────────────── CloudflareInterceptor policy & native byte-fetch ─────────────────────────

    @Test
    fun cloudflareCooldownNeverEscalatesImageOrCooldownToFreshHumanCheck() {
        val now = 2_000_000L
        // Image request without prior interactive proof MUST skip silently, NOT demand human verification.
        assertEquals(
            CloudflareCooldownAction.SKIP_IMAGE_NON_INTERACTIVE,
            classifyCloudflareCooldownAction(isImage = true, lastInteractiveFailedAt = null, now = now),
        )
        // Non-image without cooldown tries silent solve first.
        assertEquals(
            CloudflareCooldownAction.TRY_SILENT,
            classifyCloudflareCooldownAction(isImage = false, lastInteractiveFailedAt = null, now = now),
        )
        // Active cooldown after proven interactive challenge fails fast as IN_INTERACTIVE_COOLDOWN.
        assertEquals(
            CloudflareCooldownAction.IN_INTERACTIVE_COOLDOWN,
            classifyCloudflareCooldownAction(isImage = false, lastInteractiveFailedAt = now - 5_000L, now = now),
        )
        // Expired cooldown tries silent solve again.
        assertEquals(
            CloudflareCooldownAction.TRY_SILENT,
            classifyCloudflareCooldownAction(isImage = false, lastInteractiveFailedAt = now - SILENT_RETRY_MS, now = now),
        )
    }

    @Test
    fun nativeByteFetchValidatorRejectsOversizeHtmlDisguisedAsImageAndVerificationShell() {
        val jvmDecoder: (String) -> ByteArray = { Base64.getDecoder().decode(it) }
        val jpegBytes = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())
        val validImg = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(jpegBytes)

        val ok = validateWebViewByteFetch(validImg, isImageRequest = true, maxBytes = 1024, decoder = jvmDecoder)
        assertNotNull(ok)
        assertEquals("image/jpeg", ok!!.mime)
        assertArrayEquals(jpegBytes, ok.bytes)

        // HTML returned for an image request MUST be rejected!
        val htmlForImage = "data:text/html;base64," + Base64.getEncoder().encodeToString("<html>blocked</html>".toByteArray())
        assertNull(validateWebViewByteFetch(htmlForImage, isImageRequest = true, maxBytes = 1024, decoder = jvmDecoder))

        // نفس الصفحة بنوع «صورة»: النوع المعلن لا يكفي، والبايتات هي الحكم
        for (text in listOf("<html>blocked</html>", "\n  <!DOCTYPE html>", "\uFEFF<html>", "{\"error\":1}")) {
            val disguised = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(text.toByteArray())
            assertNull(text, validateWebViewByteFetch(disguised, isImageRequest = true, maxBytes = 1024, decoder = jvmDecoder))
        }

        // Verification shell HTML returned for a document request MUST be rejected!
        val shellHtml = "<title>One moment, please...</title>Please wait while your request is being verified"
        val shellDataUrl = "data:text/html;base64," + Base64.getEncoder().encodeToString(shellHtml.toByteArray())
        assertNull(validateWebViewByteFetch(shellDataUrl, isImageRequest = false, maxBytes = 4096, decoder = jvmDecoder))

        // Oversized payload MUST be rejected in Kotlin BEFORE/AFTER decode!
        val bigPayload = ByteArray(200) { 1 }
        val bigDataUrl = "data:image/png;base64," + Base64.getEncoder().encodeToString(bigPayload)
        assertNull(validateWebViewByteFetch(bigDataUrl, isImageRequest = true, maxBytes = 100, decoder = jvmDecoder))
    }

    // ───────────────────────── BrowserVerificationInterceptor classifier ─────────────────────────

    @Test
    fun browserVerificationClassifierNeverMisclassifiesCrashNetworkOrBlankErrorPage() {
        // Renderer crash AFTER seeing verification page -> TRANSIENT_ERROR, NEVER CHALLENGE_PERSISTED!
        assertEquals(
            BrowserVerifyState.TRANSIENT_ERROR,
            classifyBrowserVerificationOutcome(
                lastDomState = "wait",
                rendererGone = true,
                networkError = false,
                httpError = false,
                cancelled = false,
                scopeChanged = false,
            ),
        )
        // Network drop AFTER seeing verification page -> TRANSIENT_ERROR!
        assertEquals(
            BrowserVerifyState.TRANSIENT_ERROR,
            classifyBrowserVerificationOutcome(
                lastDomState = "wait",
                rendererGone = false,
                networkError = true,
                httpError = false,
                cancelled = false,
                scopeChanged = false,
            ),
        )
        // Main-frame HTTP 502 error -> TRANSIENT_ERROR!
        assertEquals(
            BrowserVerifyState.TRANSIENT_ERROR,
            classifyBrowserVerificationOutcome(
                lastDomState = "wait",
                rendererGone = false,
                networkError = false,
                httpError = true,
                cancelled = false,
                scopeChanged = false,
            ),
        )
        // Blank/Chrome error page where verification text disappeared -> TRANSIENT_ERROR, NEVER SOLVED!
        assertEquals(
            BrowserVerifyState.TRANSIENT_ERROR,
            classifyBrowserVerificationOutcome(
                lastDomState = "empty",
                rendererGone = false,
                networkError = false,
                httpError = false,
                cancelled = false,
                scopeChanged = false,
            ),
        )
        // Account switched mid-solve -> TRANSIENT_ERROR!
        assertEquals(
            BrowserVerifyState.TRANSIENT_ERROR,
            classifyBrowserVerificationOutcome(
                lastDomState = "wait",
                rendererGone = false,
                networkError = false,
                httpError = false,
                cancelled = false,
                scopeChanged = true,
            ),
        )
        // Genuine live persisted challenge with zero errors -> CHALLENGE_PERSISTED
        assertEquals(
            BrowserVerifyState.CHALLENGE_PERSISTED,
            classifyBrowserVerificationOutcome(
                lastDomState = "wait",
                rendererGone = false,
                networkError = false,
                httpError = false,
                cancelled = false,
                scopeChanged = false,
            ),
        )
        // Real loaded document with zero errors -> SOLVED
        assertEquals(
            BrowserVerifyState.SOLVED,
            classifyBrowserVerificationOutcome(
                lastDomState = "ok",
                rendererGone = false,
                networkError = false,
                httpError = false,
                cancelled = false,
                scopeChanged = false,
            ),
        )
    }

    // ───────────────────────── SystemUiPlugin SafDocumentSessionStore ─────────────────────────

    @Test
    fun safDocumentSessionStoreDeletesCorruptFileOnHashMismatchAndCleansUpOnDestroy() {
        val backing = ConcurrentHashMap<String, ByteArrayOutputStream>()
        val deleted = ConcurrentHashMap.newKeySet<String>()
        val openOutputs = AtomicInteger(0)
        val closedOutputs = AtomicInteger(0)

        val store = SafDocumentSessionStore<String>(
            maxFileBytes = 1024L,
            maxOpenSessions = 4,
            openOutput = { uri ->
                openOutputs.incrementAndGet()
                val baos = ByteArrayOutputStream()
                backing[uri] = baos
                object : OutputStream() {
                    override fun write(b: Int) = baos.write(b)
                    override fun write(b: ByteArray, off: Int, len: Int) = baos.write(b, off, len)
                    override fun close() { closedOutputs.incrementAndGet() }
                }
            },
            openInput = { uri -> ByteArrayInputStream(backing[uri]?.toByteArray() ?: ByteArray(0)) },
            deleteTarget = { uri -> deleted.add(uri) },
        )

        // 1. Valid save verifies bytes + SHA-256 and does NOT delete
        val tok1 = store.register("doc://good")
        val payload = "hello vantara passport".toByteArray()
        store.write(tok1, payload)
        val expectedSha = MessageDigest.getInstance("SHA-256").digest(payload).joinToString("") { "%02x".format(it) }
        val res1 = store.finish(tok1, expectedSha, payload.size.toLong())
        assertTrue(res1.ok)
        assertFalse(res1.deletedCorrupt)
        assertFalse(deleted.contains("doc://good"))

        // 2. Corrupt SHA-256 mismatch MUST delete the target file immediately so no broken file remains!
        val tok2 = store.register("doc://corrupt")
        store.write(tok2, payload)
        val res2 = store.finish(tok2, "0000000000000000000000000000000000000000000000000000000000000000", payload.size.toLong())
        assertFalse(res2.ok)
        assertTrue(res2.deletedCorrupt)
        assertTrue("Corrupt file MUST be deleted on verify mismatch", deleted.contains("doc://corrupt"))

        // 3. Concurrent writes on same token open ONLY ONE output stream (no FD leak) and preserve exact byte count
        val tok3 = store.register("doc://concurrent")
        val beforeOpens = openOutputs.get()
        val pool = Executors.newFixedThreadPool(4)
        try {
            val start = CountDownLatch(1)
            val tasks = (0 until 8).map {
                pool.submit {
                    start.await()
                    store.write(tok3, "0123456789".toByteArray())
                }
            }
            start.countDown()
            tasks.forEach { it.get(3, TimeUnit.SECONDS) }
        } finally {
            pool.shutdownNow()
        }
        assertEquals("Concurrent writes must open exactly 1 OutputStream", 1, openOutputs.get() - beforeOpens)
        val res3 = store.finish(tok3, null, 80L)
        assertTrue(res3.ok)
        assertEquals(80L, res3.bytes)

        // 4. handleOnDestroy -> closeAndAbortAll closes open stream and deletes incomplete document
        val tok4 = store.register("doc://abandoned")
        store.write(tok4, "partial".toByteArray())
        assertEquals(1, store.openCount())
        store.closeAndAbortAll()
        assertEquals(0, store.openCount())
        assertTrue("Abandoned document MUST be deleted on destroy", deleted.contains("doc://abandoned"))
        assertEquals("Every opened OutputStream must be closed", openOutputs.get(), closedOutputs.get())
    }

    // ───────────────────────── Batch 1 Hostile Adversarial Tests ─────────────────────────

    private fun stubCookieManager(
        onSetCookie: (String?, String?) -> Unit = { _, _ -> },
        onGetCookie: (String?) -> String? = { "" },
        onRemoveAll: () -> Unit = {},
        onFlush: () -> Unit = {},
    ): CookieManager = object : CookieManager() {
        override fun setAcceptCookie(accept: Boolean) {}
        override fun acceptCookie(): Boolean = true
        override fun setAcceptThirdPartyCookies(webview: android.webkit.WebView?, accept: Boolean) {}
        override fun acceptThirdPartyCookies(webview: android.webkit.WebView?): Boolean = true
        override fun setCookie(url: String?, value: String?) = onSetCookie(url, value)
        override fun setCookie(url: String?, value: String?, callback: android.webkit.ValueCallback<Boolean>?) = onSetCookie(url, value)
        override fun getCookie(url: String?): String? = onGetCookie(url)
        override fun removeSessionCookie() {}
        override fun removeSessionCookies(callback: android.webkit.ValueCallback<Boolean>?) {}
        override fun removeAllCookie() = onRemoveAll()
        override fun removeAllCookies(callback: android.webkit.ValueCallback<Boolean>?) = onRemoveAll()
        override fun hasCookies(): Boolean = true
        override fun removeExpiredCookie() {}
        override fun flush() = onFlush()
    }

    @Test
    fun nonMultiProfileLocalAccountClaimsOwnershipAndReleaseAlwaysWipesCookiesOrFailsClosed() {
        val wiped = AtomicInteger(0)
        val flushed = AtomicInteger(0)
        val wipeFinishedBeforeReturn = AtomicBoolean(false)
        val listenerFired = AtomicInteger(0)
        var failWipe = true
        val cm = object : CookieManager() {
            override fun setAcceptCookie(accept: Boolean) {}
            override fun acceptCookie(): Boolean = true
            override fun setAcceptThirdPartyCookies(webview: android.webkit.WebView?, accept: Boolean) {}
            override fun acceptThirdPartyCookies(webview: android.webkit.WebView?): Boolean = true
            override fun setCookie(url: String?, value: String?) {}
            override fun setCookie(url: String?, value: String?, callback: android.webkit.ValueCallback<Boolean>?) {}
            override fun getCookie(url: String?): String = ""
            override fun removeSessionCookie() {}
            override fun removeSessionCookies(callback: android.webkit.ValueCallback<Boolean>?) {}
            override fun removeAllCookie() {}
            override fun removeAllCookies(callback: android.webkit.ValueCallback<Boolean>?) {
                if (failWipe) throw RuntimeException("Cookie store busy")
                // Simulate real Android async Chromium cookie wipe completing 60ms later on another thread
                Thread {
                    Thread.sleep(60)
                    wiped.incrementAndGet()
                    wipeFinishedBeforeReturn.set(true)
                    callback?.onReceiveValue(true)
                }.start()
            }
            override fun hasCookies(): Boolean = true
            override fun removeExpiredCookie() {}
            override fun flush() { flushed.incrementAndGet() }
        }
        VantaraProfiles.multiProfileSupportProvider = { false }
        VantaraProfiles.defaultCookieManagerProvider = { cm }
        VantaraProfiles.onScopeChanged { _, _ -> listenerFired.incrementAndGet() }

        // 0. Unconfirmed cold-boot local:default MUST fail closed and NOT lock out a signed-in user!
        assertFalse(VantaraProfiles.isSourceSessionAllowedForScope(VantaraProfiles.DEFAULT_ACCOUNT_SCOPE))
        try {
            VantaraProfiles.tachiyomiCookieManager(VantaraProfiles.DEFAULT_ACCOUNT_SCOPE)
            fail("Unconfirmed cold-boot local:default must fail closed")
        } catch (_: ProfileIsolationException) {
            // Expected
        }

        // 1. Explicitly confirmed local account (local:default) MUST claim single-profile ownership!
        val localSnap = VantaraProfiles.setActiveAccountScope(VantaraProfiles.DEFAULT_ACCOUNT_SCOPE)
        assertEquals(cm, VantaraProfiles.tachiyomiCookieManager(VantaraProfiles.DEFAULT_ACCOUNT_SCOPE))

        // 2. Signed-in account MUST be rejected instead of inheriting local account's cookies!
        val aliceSnapBeforeRelease = VantaraProfiles.setActiveAccountScope("srv:alice")
        assertTrue(PinGrantVault.put(aliceSnapBeforeRelease, "alice-grant-before-release"))
        assertFalse(VantaraProfiles.isSourceSessionAllowedForScope("srv:alice"))
        try {
            VantaraProfiles.tachiyomiCookieManager("srv:alice")
            fail("Expected ProfileIsolationException: signed-in account must not inherit local account cookies")
        } catch (_: ProfileIsolationException) {
            // Expected
        }

        // 3. Releasing ownership when cookie wipe fails MUST fail closed (return false and keep lock)!
        assertFalse("Release must fail closed if cookie wipe fails", VantaraProfiles.releaseSingleProfileOwner())
        assertFalse(VantaraProfiles.isSourceSessionAllowedForScope("srv:alice"))

        // 4. Releasing ownership MUST await async removeAllCookies(callback) + flush, advance epoch,
        //    invalidate old snapshots, revoke PinGrantVault, and notify scope listeners!
        failWipe = false
        val listenersBefore = listenerFired.get()
        assertTrue(VantaraProfiles.releaseSingleProfileOwner())
        assertTrue("releaseSingleProfileOwner MUST await async cookie wipe before returning", wipeFinishedBeforeReturn.get())
        assertEquals(1, wiped.get())
        assertEquals(1, flushed.get())
        assertFalse("Old snapshot must be invalidated by releaseSingleProfileOwner", VantaraProfiles.isScopeCurrent(aliceSnapBeforeRelease))
        assertFalse("Local snapshot must be invalidated", VantaraProfiles.isScopeCurrent(localSnap))
        assertNull("PinGrantVault must be revoked on releaseSingleProfileOwner", PinGrantVault.get("srv:alice"))
        assertTrue("Scope listeners must be notified on release", listenerFired.get() > listenersBefore)
        assertTrue(VantaraProfiles.isSourceSessionAllowedForScope("srv:alice"))
        assertEquals(cm, VantaraProfiles.tachiyomiCookieManager("srv:alice"))
    }

    @Test
    fun pinGrantVaultBlocksABAReplayAcrossAccountSwitchesAndVerificationPluginReportsFalse() {
        PinGrantVault.elapsedRealtimeProvider = { 1_000_000L }

        val snapA1 = VantaraProfiles.setActiveAccountScope("srv:alice")
        assertTrue(PinGrantVault.put(snapA1, "grant-alice-epoch-1"))
        assertEquals("grant-alice-epoch-1", PinGrantVault.get("srv:alice"))

        // Switch A -> B -> A (epoch advances 1 -> 2 -> 3)
        VantaraProfiles.setActiveAccountScope("srv:bob")
        val snapA3 = VantaraProfiles.setActiveAccountScope("srv:alice")
        assertTrue("Epoch must advance across A -> B -> A", snapA3.epoch > snapA1.epoch)
        assertNull("Old grant must be revoked across A -> B -> A", PinGrantVault.get("srv:alice"))

        // Delayed put from epoch 1 MUST be rejected even though active scope is A again!
        assertFalse(
            "ABA delayed put from old epoch MUST be rejected",
            PinGrantVault.put(snapA1, "stale-grant-from-epoch-1"),
        )
        assertNull(PinGrantVault.get("srv:alice"))

        // VerificationPlugin helper MUST propagate false (never lie ok=true on rejection!)
        assertFalse(
            "VerificationPlugin.applyPinGrantUpdate must return false when rejected",
            VerificationPlugin.applyPinGrantUpdate("srv:alice", "stale-grant", expectedEpoch = snapA1.epoch),
        )
        assertFalse(
            "VerificationPlugin.applyPinGrantUpdate must return false for wrong account",
            VerificationPlugin.applyPinGrantUpdate("srv:bob", "wrong-account-grant"),
        )

        // Fresh grant matching current epoch succeeds and returns true.
        assertTrue(
            VerificationPlugin.applyPinGrantUpdate("srv:alice", "fresh-grant-epoch-3", expectedEpoch = snapA3.epoch),
        )
        assertEquals("fresh-grant-epoch-3", PinGrantVault.get("srv:alice"))

        // Stale epoch-1 revoke MUST NOT wipe fresh epoch-3 grant (A -> B -> A)!
        PinGrantVault.revoke("srv:alice", expectedEpoch = snapA1.epoch)
        assertEquals("Stale epoch revoke must not clear newer epoch grant", "fresh-grant-epoch-3", PinGrantVault.get("srv:alice"))
        PinGrantVault.revoke("srv:alice", expectedEpoch = snapA3.epoch)
        assertNull("Matching epoch revoke clears grant", PinGrantVault.get("srv:alice"))
    }

    @Test
    fun androidCookieJarDropsStaleResponseCookiesAndBlocksWrongAccountReadsOnMidFlightSwitch() {
        val aliceCookies = mutableListOf<String>()
        val bobCookies = mutableListOf<String>()
        val cmAlice = stubCookieManager(
            onSetCookie = { _, v -> if (v != null) aliceCookies.add(v) },
            onGetCookie = { "cf_clearance=alice-token" },
        )
        val cmBob = stubCookieManager(
            onSetCookie = { _, v -> if (v != null) bobCookies.add(v) },
            onGetCookie = { "cf_clearance=bob-token" },
        )

        VantaraProfiles.multiProfileSupportProvider = { true }
        val profileAlice = VantaraProfiles.tachiyomiProfileName("srv:alice")
        val profileBob = VantaraProfiles.tachiyomiProfileName("srv:bob")
        VantaraProfiles.profileCookieManagerResolver = { name ->
            when (name) {
                profileAlice -> cmAlice
                profileBob -> cmBob
                else -> null
            }
        }

        val jar = AndroidCookieJar()
        val url = "https://source.example/manga".toHttpUrl()
        val snapAlice = VantaraProfiles.setActiveAccountScope("srv:alice")
        val cookieA = Cookie.parse(url, "session=alice_secret; Path=/")!!

        AndroidCookieJar.withRequestScope(snapAlice) {
            // Before switch: Alice can read her own cookies.
            assertEquals("alice-token", jar.loadForRequest(url).firstOrNull()?.value)

            // Mid-flight account switch to Bob!
            VantaraProfiles.setActiveAccountScope("srv:bob")

            // Response for Alice arrives after switch -> MUST drop Set-Cookie, NEVER write into Bob's store!
            jar.saveFromResponse(url, listOf(cookieA))
            assertTrue("Bob's CookieManager MUST receive zero cookies from Alice's in-flight response", bobCookies.isEmpty())
            assertTrue("Alice's stale response must not write after switch", aliceCookies.isEmpty())

            // Any further load under Alice's stale snapshot MUST return emptyList, NEVER Bob's cookies!
            assertTrue("Stale snapshot loadForRequest must return emptyList", jar.loadForRequest(url).isEmpty())
        }
    }

    @Test
    fun refCountedHostLocksNeverSplitsMutualExclusionUnderLruEvictionPressure() {
        val locks = RefCountedHostLocks(maxEntries = 4)
        // Thread 1 obtains handle for "victim.example" WITHOUT locking yet (isLocked == false!)
        val h1 = locks.acquireHandle("victim.example")

        // Flood with 20 other hosts to trigger LRU eviction pressure.
        for (i in 0 until 20) {
            val other = locks.acquireHandle("other-$i.example")
            locks.releaseHandle(other)
        }

        // Thread 2 requests "victim.example" while h1 is still held -> MUST get the EXACT same lock!
        val h2 = locks.acquireHandle("victim.example")
        assertSame("Held host lock handle must NEVER be evicted under LRU pressure", h1, h2)
        assertSame("Held ReentrantLock instance must be identical", h1.lock, h2.lock)

        locks.releaseHandle(h1)
        locks.releaseHandle(h2)
        assertTrue("Idle lock map must stay bounded to maxEntries", locks.size() <= 4)
    }

    @Test
    fun cloudflareInterceptorClosesAndRejectsNormalResponseWhenAccountSwitchesMidFlight() {
        val snapAlice = VantaraProfiles.setActiveAccountScope("srv:alice")
        assertEquals("srv:alice", snapAlice.scope)

        val jar = AndroidCookieJar()
        val interceptor = CloudflareInterceptor(
            context = object : android.content.ContextWrapper(null) {},
            cookieManager = jar,
            defaultUserAgentProvider = { "TestUA" },
        )

        val req = Request.Builder().url("https://manga.example/chapter").build()
        val bodyClosed = AtomicBoolean(false)
        val trackedBody = object : okhttp3.ResponseBody() {
            private val delegate = "alice-private-page".toResponseBody(null)
            override fun contentType() = delegate.contentType()
            override fun contentLength() = delegate.contentLength()
            override fun source() = delegate.source()
            override fun close() {
                bodyClosed.set(true)
                delegate.close()
            }
        }

        val fakeChain = object : Interceptor.Chain {
            override fun request() = req
            override fun proceed(request: Request): Response {
                // Simulate user switching account while HTTP response is in flight
                VantaraProfiles.setActiveAccountScope("srv:bob")
                return Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(trackedBody)
                    .build()
            }
            override fun connection(): Connection? = null
            override fun call(): Call = throw UnsupportedOperationException()
            override fun connectTimeoutMillis() = 1000
            override fun withConnectTimeout(timeout: Int, unit: TimeUnit) = this
            override fun readTimeoutMillis() = 1000
            override fun withReadTimeout(timeout: Int, unit: TimeUnit) = this
            override fun writeTimeoutMillis() = 1000
            override fun withWriteTimeout(timeout: Int, unit: TimeUnit) = this
        }

        try {
            interceptor.intercept(fakeChain)
            fail("Expected IOException when account switches mid-flight during normal 200 response")
        } catch (_: IOException) {
            assertTrue("Stale cross-account Response MUST be closed immediately", bodyClosed.get())
        }
    }

    @Test
    fun accountScopeInterceptorRejectsCrossAccountCacheHitAndForcesNetwork() {
        val snapAlice = VantaraProfiles.setActiveAccountScope("srv:alice")
        val snapBob = VantaraProfiles.setActiveAccountScope("srv:bob")
        val aliceTag = eu.kanade.tachiyomi.network.AccountScopeInterceptor.scopeTag(snapAlice)
        val bobTag = eu.kanade.tachiyomi.network.AccountScopeInterceptor.scopeTag(snapBob)

        val interceptor = eu.kanade.tachiyomi.network.AccountScopeInterceptor()
        val req = Request.Builder().url("https://manga.example/private").build()
        val staleCacheBodyClosed = AtomicBoolean(false)
        val calls = AtomicInteger(0)
        val sawForceNetwork = AtomicBoolean(false)

        val staleBody = object : okhttp3.ResponseBody() {
            private val delegate = "alice-cached-secret".toResponseBody(null)
            override fun contentType() = delegate.contentType()
            override fun contentLength() = delegate.contentLength()
            override fun source() = delegate.source()
            override fun close() { staleCacheBodyClosed.set(true); delegate.close() }
        }

        val fakeChain = object : Interceptor.Chain {
            override fun request() = req
            override fun proceed(request: Request): Response {
                val n = calls.incrementAndGet()
                return if (n == 1) {
                    // Simulate OkHttp returning a disk-cached response from Alice even after switch to Bob!
                    val cachedShell = Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .header(eu.kanade.tachiyomi.network.AccountScopeInterceptor.HEADER_CACHE_SCOPE, aliceTag)
                        .build()
                    Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .header(eu.kanade.tachiyomi.network.AccountScopeInterceptor.HEADER_CACHE_SCOPE, aliceTag)
                        .cacheResponse(cachedShell)
                        .body(staleBody)
                        .build()
                } else {
                    if (request.cacheControl.noCache) sawForceNetwork.set(true)
                    Response.Builder()
                        .request(request)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .header(eu.kanade.tachiyomi.network.AccountScopeInterceptor.HEADER_CACHE_SCOPE, bobTag)
                        .body("bob-fresh-page".toResponseBody(null))
                        .build()
                }
            }
            override fun connection(): Connection? = null
            override fun call(): Call = throw UnsupportedOperationException()
            override fun connectTimeoutMillis() = 1000
            override fun withConnectTimeout(timeout: Int, unit: TimeUnit) = this
            override fun readTimeoutMillis() = 1000
            override fun withReadTimeout(timeout: Int, unit: TimeUnit) = this
            override fun writeTimeoutMillis() = 1000
            override fun withWriteTimeout(timeout: Int, unit: TimeUnit) = this
        }

        val finalRes = interceptor.intercept(fakeChain)
        assertTrue("Stale cross-account cache body MUST be closed", staleCacheBodyClosed.get())
        assertTrue("Cache mismatch MUST re-fetch with FORCE_NETWORK", sawForceNetwork.get())
        assertEquals(2, calls.get())
        assertEquals("bob-fresh-page", finalRes.body?.string())
    }

    @Test
    fun scopeCacheTagNetworkInterceptorMarksStaleMidFlightResponseNoStore() {
        val snapAlice = VantaraProfiles.setActiveAccountScope("srv:alice")
        val netInterceptor = eu.kanade.tachiyomi.network.ScopeCacheTagNetworkInterceptor()
        val req = Request.Builder().url("https://manga.example/feed").build()

        val fakeChain = object : Interceptor.Chain {
            override fun request() = req
            override fun proceed(request: Request): Response {
                VantaraProfiles.setActiveAccountScope("srv:bob")
                return Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .header("Cache-Control", "public, max-age=3600")
                    .body("alice-data".toResponseBody(null))
                    .build()
            }
            override fun connection(): Connection? = null
            override fun call(): Call = throw UnsupportedOperationException()
            override fun connectTimeoutMillis() = 1000
            override fun withConnectTimeout(timeout: Int, unit: TimeUnit) = this
            override fun readTimeoutMillis() = 1000
            override fun withReadTimeout(timeout: Int, unit: TimeUnit) = this
            override fun writeTimeoutMillis() = 1000
            override fun withWriteTimeout(timeout: Int, unit: TimeUnit) = this
        }

        val res = AndroidCookieJar.withRequestScope(snapAlice) {
            netInterceptor.intercept(fakeChain)
        }
        assertEquals("no-store", res.header("Cache-Control"))
        assertNull(res.header(eu.kanade.tachiyomi.network.AccountScopeInterceptor.HEADER_CACHE_SCOPE))
        res.close()
    }

    @Test
    fun documentOutputIsClosedWhenFlushFailsAndAFailedDeleteIsNotReportedAsDeleted() {
        var closed = 0
        val full = SafDocumentSessionStore<String>(
            maxFileBytes = 1024L,
            openOutput = { object : OutputStream() {
                override fun write(b: Int) = Unit
                override fun flush() = throw java.io.IOException("ENOSPC")
                override fun close() { closed++ }
            } },
            openInput = { ByteArrayInputStream(ByteArray(0)) },
            deleteTarget = {},
        )
        val token = full.register("doc://full")
        full.write(token, byteArrayOf(1))
        assertTrue(runCatching { full.finish(token, null, null) }.isFailure)
        assertEquals(1, closed)

        val stuck = SafDocumentSessionStore<String>(
            maxFileBytes = 1024L,
            openOutput = { ByteArrayOutputStream() },
            openInput = { ByteArrayInputStream(ByteArray(0)) },
            deleteTarget = { error("provider refused") },
        )
        val other = stuck.register("doc://stuck")
        stuck.write(other, byteArrayOf(1))
        val result = stuck.finish(other, null, null)
        assertFalse(result.ok)
        assertFalse(result.deletedCorrupt)
    }

    @Test
    fun aConfirmedLocalAccountDoesNotStoreAnotherAccountsPinGrant() {
        VantaraProfiles.setActiveAccountScope(VantaraProfiles.DEFAULT_ACCOUNT_SCOPE)
        assertFalse(PinGrantVault.put("srv:alice", "grant-alice-123"))
    }
}
