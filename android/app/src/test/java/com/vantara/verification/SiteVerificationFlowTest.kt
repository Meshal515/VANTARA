package com.vantara.verification

import com.vantara.addons.AddonChallengeException
import com.vantara.addons.RemoteAddonClient
import com.vantara.anime.health.HealthStore
import com.vantara.anime.net.AnimeHostRouter
import com.vantara.anime.net.DomainPlan
import com.vantara.plugins.ExtensionFailure
import eu.kanade.tachiyomi.network.interceptor.CloudflareBypassException
import eu.kanade.tachiyomi.network.interceptor.SILENT_RETRY_MS
import eu.kanade.tachiyomi.network.interceptor.SolveOutcome
import eu.kanade.tachiyomi.network.interceptor.UnsolvedChallenge
import eu.kanade.tachiyomi.network.interceptor.unsolvedChallenge
import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** تحقق الموقع من أول رفض حتى عودة المصدر: ما يُقال للمستخدم، ومتى يظهر زر، ومن يستفيد من تحقق واحد. */
class SiteVerificationFlowTest {
    private fun VerificationLedger.ask(host: String, kind: String = "cloudflare", source: String? = null) =
        require(host, "https://$host", "https://$host/", "ua", kind, host, 0, source)

    @Test fun anExplicitChallengeTheHiddenPageCouldNotPassWaitsForTheUser() {
        for (outcome in listOf(SolveOutcome.INTERACTIVE, SolveOutcome.TIMEOUT, SolveOutcome.NOT_A_CHALLENGE, SolveOutcome.SOLVED))
            assertEquals("$outcome", UnsolvedChallenge.ASK_USER, unsolvedChallenge(outcome, null, 1_000))
        for (outcome in listOf(SolveOutcome.CANCELLED, SolveOutcome.RENDERER_GONE))
            assertEquals("$outcome", UnsolvedChallenge.TRANSIENT, unsolvedChallenge(outcome, null, 1_000))
    }

    @Test fun aSiteThatStillRefusesAfterTheUserPassedDoesNotAskAgainInALoop() {
        assertEquals(UnsolvedChallenge.REJECTED, unsolvedChallenge(SolveOutcome.INTERACTIVE, 1_000, 2_000))
        assertEquals(UnsolvedChallenge.ASK_USER, unsolvedChallenge(SolveOutcome.INTERACTIVE, 1_000, 1_000 + SILENT_RETRY_MS))
        val verdict = ExtensionFailure.classify(CloudflareBypassException("x", interactive = false, host = "a.example", rejected = true))
        assertEquals("SITE_PROTECTED", verdict.code)
    }

    @Test fun anExtensionThatSendsTheUserToTheSitePageIsAVerificationNotAConnectionFailure() {
        for (message in listOf(
            "Shape-selecting captcha detected. Open in WebView to solve manually or turn on the setting to solve automatically.",
            "Log in via WebView to read this chapter", "Solve Captcha with WebView and try again",
        )) assertEquals(message, "VERIFICATION_REQUIRED", ExtensionFailure.classify(IOException(message)).code)
        for (message in listOf("WebView renderer terminated while checking a.example; source probe can resume safely", "timeout", "Failed to open connection"))
            assertFalse(message, ExtensionFailure.asksForSitePage(message))
    }

    @Test fun eachRefusalHasItsOwnReason() {
        fun code(status: Int) = ExtensionFailure.classify(IOException("HTTP error $status"))
        val texts = listOf(403, 429, 503).map { code(it).message } +
            ExtensionFailure.classify(CloudflareBypassException("x", interactive = true)).message
        assertEquals(texts.size, texts.toSet().size)
        assertTrue(listOf(403, 429, 503).none { code(it).code in setOf("SITE_VERIFICATION", "VERIFICATION_REQUIRED") })
    }

    @Test fun oneCheckAnswersTheWholeSiteAndNoOther() {
        val ledger = VerificationLedger()
        ledger.ask("www.site.example"); ledger.ask("api.site.example"); ledger.ask("other.example")
        ledger.ask("www.site.example", VerificationLedger.CLOUDSTREAM, "addon|cs3|a")
        val token = ledger.begin("www.site.example", 1, cloudstream = false)!!.token
        assertNotNull(ledger.finish("www.site.example", token))
        assertEquals(listOf("api.site.example"), ledger.finishSite("www.site.example").map { it.host })
        assertEquals(setOf("other.example" to null, "www.site.example" to "addon|cs3|a"), ledger.snapshot().map { it.host to it.sourceId }.toSet())
    }

    @Test fun twoCloudStreamSourcesOnOneSiteEachKeepTheirOwnRequest() {
        val ledger = VerificationLedger()
        ledger.ask("site.example"); ledger.ask("site.example", "cloudstream", "a"); ledger.ask("site.example", "cloudstream", "b")
        assertEquals(3, ledger.snapshot().size)
        assertEquals("b", ledger.begin("site.example", 1, cloudstream = true, sourceId = "b")?.sourceId)
        assertEquals(listOf("a"), ledger.discardSource("a").map { it.sourceId })
        assertEquals(2, ledger.snapshot().size)
    }

    @Test fun aWideSearchKeepsAButtonForEverySite() {
        val ledger = VerificationLedger()
        assertTrue((1..20).all { ledger.ask("site$it.example") != null })
    }

    @Test fun aCheckPassedOnAnyScreenReturnsTheSourceToSearch() {
        val before = AnimeHostRouter.health
        val health = HealthStore(null)
        try {
            AnimeHostRouter.health = health
            for ((id, site) in listOf("flow-one" to "https://www.one.example", "flow-two" to "https://two.example")) {
                AnimeHostRouter.register(id, DomainPlan(current = site))
                health.fail(HealthStore.sourceKey(id), "x", blocked = AnimeHostRouter.NEEDS_HUMAN)
            }
            AnimeHostRouter.verified("one.example")
            assertNull(health.get(HealthStore.sourceKey("flow-one"))?.blocked)
            assertEquals(AnimeHostRouter.NEEDS_HUMAN, health.get(HealthStore.sourceKey("flow-two"))?.blocked)
        } finally { AnimeHostRouter.health = before }
    }

    /** موقع يحاكي التحدي: 403 مع cf-mitigated، ثم 200 فقط بالكوكي وبهوية الصفحة التي أخذته. */
    @Test fun anAddonSiteIsAskedOnceThenAnswersWithTheUsersSession() {
        val sent = mutableListOf<String?>()
        val site = OkHttpClient.Builder().addInterceptor { chain ->
            val r = chain.request()
            sent += r.header("Cookie")
            val passed = r.header("Cookie") == "cf_clearance=PASSED" && r.header("User-Agent") == RemoteAddonClient.USER_AGENT
            Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(if (passed) 200 else 403).message("x")
                .apply { if (!passed) header("cf-mitigated", "challenge") }
                .body((if (passed) """{"streams":[]}""" else "<title>Just a moment...</title>").toResponseBody()).build()
        }.build()
        val session = mutableMapOf<String, String>()
        val client = RemoteAddonClient(site) { session[it.host] }
        val url = "https://addon.example/manifest.json"
        assertEquals("addon.example", assertThrows(AddonChallengeException::class.java) { client.request(url, "1") }.url.host)
        session["other.example"] = "PASSED"
        assertThrows(AddonChallengeException::class.java) { client.request(url, "2") }
        session["addon.example"] = "PASSED"
        assertEquals("""{"streams":[]}""", client.request(url, "3"))
        assertEquals(listOf(null, null, "cf_clearance=PASSED"), sent)
    }
}
