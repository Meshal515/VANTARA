package com.vantara.verification

import android.webkit.CookieManager
import com.vantara.plugins.SafDocumentSessionStore
import eu.kanade.tachiyomi.network.interceptor.BrowserVerifyState
import eu.kanade.tachiyomi.network.interceptor.CloudflareCooldownAction
import eu.kanade.tachiyomi.network.interceptor.classifyBrowserVerificationOutcome
import eu.kanade.tachiyomi.network.interceptor.classifyCloudflareCooldownAction
import eu.kanade.tachiyomi.network.interceptor.SILENT_RETRY_MS
import eu.kanade.tachiyomi.network.interceptor.validateWebViewByteFetch
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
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
}
