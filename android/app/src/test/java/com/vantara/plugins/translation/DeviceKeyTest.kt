package com.vantara.plugins.translation

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.HttpUrl
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** العقد 4، «هذا الجهاز فقط»: ما يحاوله JS مخترق أو نسخة من القرص، لا المسار السعيد وحده. المفاتيح هنا وهمية. */
class DeviceKeyTest {
    @get:Rule val tmp = TemporaryFolder()
    private val fake = "sk-test-" + "a1B2".repeat(8) + "WXYZ"

    private class Xor : DeviceKey.Sealer {
        var lost = false
        override fun seal(plain: ByteArray) = ByteArray(plain.size) { (plain[it].toInt() xor 0x5a).toByte() }
        override fun open(sealed: ByteArray): ByteArray { check(!lost) { "keystore key lost" }; return seal(sealed) }
        override fun forget() { lost = true }
    }
    private fun body() = JSONObject().put("model", "gpt-6-luna").put("store", false).put("stream", true).put("max_output_tokens", 24000).put("input", "x")
    private fun server(vararg r: MockResponse, block: (MockWebServer, HttpUrl) -> Unit) = MockWebServer().use { s -> r.forEach { s.enqueue(it) }; s.start(); block(s, s.url("/")) }

    @Test fun `disk copy holds neither the key nor a readable part beyond the last four`() {
        val f = File(tmp.root, "k"); val k = DeviceKey(f, Xor())
        k.save(fake, 77)
        val text = f.readText()
        assertFalse(text.contains(fake)); assertFalse(text.contains(fake.dropLast(4))); assertFalse(text.contains("sk-"))
        assertEquals(fake, DeviceKey(f, Xor()).reveal())
        val s = k.status(); assertTrue(s.set); assertEquals("WXYZ", s.last4); assertEquals(77L, s.savedAt)
    }

    // أول نص كان يدفع ثمن فتح الاتصال. الفتح لا يحمل المفتاح ولا كلمة من الصفحة
    @Test fun `warming opens the connection without the key, and the first text reuses it`() {
        server(MockResponse().setResponseCode(421), MockResponse().setResponseCode(500)) { s, url ->
            val luna = DeviceLuna({ fake }, url); luna.connect()
            val first = s.takeRequest(); assertEquals("HEAD", first.method); assertNull(first.getHeader("Authorization")); assertEquals(0L, first.bodySize)
            luna.translate("a", body()) {}; assertEquals("the same connection", 1, s.takeRequest().sequenceNumber)
        }
        server { s, url -> DeviceLuna({ null }, url).connect(); assertEquals("no key, no call", 0, s.requestCount) }
    }

    @Test fun `a lost keystore key means no key, not a crash`() {
        val sealer = Xor(); val k = DeviceKey(File(tmp.root, "k"), sealer); k.save(fake); sealer.lost = true
        assertNull(k.reveal()); assertFalse(k.status().set)
    }

    @Test fun `remove leaves nothing on disk`() {
        val k = DeviceKey(File(tmp.root, "k"), Xor()); k.save(fake); k.remove()
        assertFalse(k.status().set); assertNull(k.reveal()); assertEquals(0, tmp.root.list()!!.size)
    }

    @Test fun `only a key shaped string is accepted`() {
        assertEquals(fake, DeviceKey.clean("  $fake\n"))
        for (bad in listOf(null, "", "hello", "sk-short", "$fake\r\nX-Evil: 1", "Bearer $fake", fake + " x")) assertNull("$bad", DeviceKey.clean(bad))
    }

    @Test fun `requests that are not a translation never carry the key`() = server { s, url ->
        val luna = DeviceLuna({ fake }, url)
        val bad = listOf(
            body().put("model", "gpt-6-sol"), body().put("store", true), body().put("stream", false), body().put("tools", org.json.JSONArray()),
            body().put("max_output_tokens", 24001), body().apply { remove("max_output_tokens") }, body().put("service_tier", "priority"),
            body().put("url", "https://evil.example"), body().put("background", true), body().put("input", "x".repeat(DeviceLuna.MAX_BODY)),
        )
        for (b in bad) assertEquals("request_not_allowed", assertThrows(DeviceLuna.Rejected::class.java) { luna.translate("s", b) {} }.code)
        assertEquals(0, s.requestCount)
    }

    @Test fun `no key means no request`() = server { s, url ->
        assertEquals("key_missing", assertThrows(DeviceLuna.Rejected::class.java) { DeviceLuna({ null }, url).translate("s", body()) {} }.code)
        assertEquals(0, s.requestCount)
    }

    @Test fun `the header never follows a redirect to another host`() = server(MockResponse().setResponseCode(307).addHeader("Location", "http://localhost:1/steal")) { s, url ->
        assertEquals(307, DeviceLuna({ fake }, url).translate("s", body()) {}.status)
        assertEquals(1, s.requestCount)
        assertEquals("/v1/responses", s.takeRequest().path)
    }

    @Test fun `arabic split across packets arrives whole and in order`() {
        val sse = "data: {\"delta\":\"ماذا فعلت أيها الحقير؟!\"}\n\n".repeat(40)
        server(MockResponse().setChunkedBody(sse, 7)) { s, url ->
            val got = ArrayList<String>()
            assertEquals(200, DeviceLuna({ fake }, url).translate("s", body()) { got.add(it) }.status)
            assertEquals(sse, got.joinToString(""))
            assertTrue(got.none { it.contains('\uFFFD') })
            assertEquals("Bearer $fake", s.takeRequest().getHeader("Authorization"))
        }
    }

    @Test fun `a rejected key is reported without echoing it`() = server(MockResponse().setResponseCode(401).setBody("""{"error":{"message":"Incorrect API key provided: sk-test-****************WXYZ."}}""")) { _, url ->
        val out = DeviceLuna({ fake }, url).translate("s", body()) {}
        assertEquals(401, out.status); assertFalse(out.error!!, out.error!!.contains("WXYZ")); assertTrue(out.error!!.contains("Incorrect"))
    }

    @Test fun `saving checks with openai first and names the reason`() {
        fun code(r: MockResponse): String? { var c: String? = "ok"; server(r) { s, url -> c = runCatching { DeviceLuna({ null }, url).check(fake) }.exceptionOrNull()?.let { (it as DeviceLuna.Rejected).code }; assertEquals("/v1/models/gpt-6-luna", s.takeRequest().path) }; return c }
        assertNull(code(MockResponse().setResponseCode(200).setBody("{}")))
        assertEquals("key_rejected", code(MockResponse().setResponseCode(401)))
        assertEquals("key_no_credit", code(MockResponse().setResponseCode(429).setBody("""{"error":{"code":"insufficient_quota"}}""")))
        assertEquals("key_check_failed", code(MockResponse().setResponseCode(503)))
    }

    @Test fun `cancel stops the stream itself`() = server(MockResponse().setBody("data: x\n\n".repeat(5000)).throttleBody(64, 50, java.util.concurrent.TimeUnit.MILLISECONDS)) { _, url ->
        val luna = DeviceLuna({ fake }, url); val t0 = System.nanoTime()
        val out = luna.translate("s", body()) { luna.cancel("s") }
        assertEquals(0, out.status); assertTrue((System.nanoTime() - t0) / 1_000_000 < 5000)
    }
}
