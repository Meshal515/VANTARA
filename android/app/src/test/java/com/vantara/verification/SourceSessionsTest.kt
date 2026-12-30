package com.vantara.verification

import java.net.InetAddress
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** غلاف وفيديو من موقع خلف تحدٍّ، وصورة على CDN: الموقع يقبل الكوكي مع الهوية التي أخذته فقط. */
class SourceSessionsTest {
    private val server = MockWebServer()
    private val seen = mutableListOf<RecordedRequest>()
    private lateinit var plain: OkHttpClient

    @Before fun start() {
        val cert = HeldCertificate.Builder().addSubjectAlternativeName("site.example").addSubjectAlternativeName("cdn.example").build()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
        server.protocols = listOf(Protocol.HTTP_1_1)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                synchronized(seen) { seen += request }
                val host = request.getHeader("Host").orEmpty().substringBefore(':')
                if (host == "cdn.example") return MockResponse().setBody("cdn")
                val passed = request.getHeader("User-Agent") == "Page/1" && "cf_clearance=PASSED" in request.getHeader("Cookie").orEmpty()
                return when {
                    !passed -> MockResponse().setResponseCode(403).addHeader("cf-mitigated", "challenge")
                    request.path == "/moved" -> MockResponse().setResponseCode(302).addHeader("Location", "https://cdn.example:${server.port}/file")
                    else -> MockResponse().setBody("site")
                }
            }
        }
        server.start(InetAddress.getByName("127.0.0.1"), 0)
        val tls = HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate).build()
        plain = OkHttpClient.Builder().sslSocketFactory(tls.sslSocketFactory(), tls.trustManager)
            .dns(Dns { listOf(InetAddress.getByName("127.0.0.1")) }).build()
    }
    @After fun stop() = server.shutdown()

    private fun get(client: OkHttpClient, host: String, path: String) = client.newCall(
        Request.Builder().url("https://$host:${server.port}$path").header("User-Agent", "Player/1").header("Cookie", "quality=1080").build(),
    ).execute().use { it.code to it.body.string() }

    @Test fun theHostThatAskedGetsTheSessionWithItsIdentityAndNoOtherHostDoes() {
        val client = SourceSessions.attach(plain) { SourceSessions.Grant("Page/1", "PASSED").takeIf { _ -> it.host == "site.example" } }
        assertEquals(200 to "site", get(client, "site.example", "/poster.jpg"))
        assertEquals("the session is known now: no second refusal", 200 to "site", get(client, "site.example", "/segment.ts"))
        assertEquals(200 to "cdn", get(client, "site.example", "/moved"))
        val site = seen.filter { it.getHeader("Host")!!.startsWith("site.example") }
        assertEquals(listOf("quality=1080", "quality=1080; cf_clearance=PASSED", "quality=1080; cf_clearance=PASSED", "quality=1080; cf_clearance=PASSED"), site.map { it.getHeader("Cookie") })
        val cdn = seen.single { it.getHeader("Host")!!.startsWith("cdn.example") }
        assertFalse("cf_clearance" in cdn.getHeader("Cookie").orEmpty())
        assertEquals("Player/1", cdn.getHeader("User-Agent"))
    }

    @Test fun withoutAPassedCheckNothingChanges() {
        assertEquals(403, get(SourceSessions.attach(plain) { null }, "site.example", "/poster.jpg").first)
        assertEquals(1, seen.size)
        assertEquals("Player/1", seen.single().getHeader("User-Agent"))
    }

    @Test fun anExpiredSessionIsTriedOnceNotForever() {
        val client = SourceSessions.attach(plain) { SourceSessions.Grant("Page/1", "OLD") }
        assertEquals(403, get(client, "site.example", "/poster.jpg").first)
        assertEquals(2, seen.size)
    }

    @Test fun eachSourceGivesOnlyItsOwnSessionAndNeverOverPlainHttp() {
        val before = SourceSessions.runtime
        try {
            SourceSessions.runtime = { id, _ -> SourceSessions.Grant("Page/1", "PASSED").takeIf { id == "addon|cs3|a" } }
            fun of(id: String, url: String) = SourceSessions.grant(id, okhttp3.HttpUrl.Builder().scheme(url).host("site.example").build())
            assertEquals("PASSED", of("addon|cs3|a", "https")?.clearance)
            assertNull(of("addon|cs3|b", "https"))
            assertNull(of("addon|cs3|a", "http"))
            assertNull(of("user-other", "https"))
            assertTrue("PASSED" !in SourceSessions.Grant("Page/1", "PASSED").toString())
        } finally { SourceSessions.runtime = before }
    }

    @Test fun aPageThatNeverReachedTheSiteTakesTheEnginePathOnceThenSaysBlocked() {
        fun next(landed: Boolean = false, via: Boolean = false, supported: Boolean = true, known: Boolean = true) =
            VerificationRoute.afterFailure(landed, via, supported, known)
        assertEquals(VerificationRoute.ENGINE_ROUTE, next())
        assertEquals(VerificationRoute.BLOCKED, next(via = true))
        assertEquals(VerificationRoute.BLOCKED, next(supported = false))
        assertEquals("no network at all is not a block", VerificationRoute.FAILED, next(known = false))
        assertEquals("the site itself failed later", VerificationRoute.FAILED, next(landed = true))
    }
}
