package eu.kanade.tachiyomi.network

import com.vantara.plugins.ExtensionFailure
import dev.vantara.spike.PayloadTooLargeException
import eu.kanade.tachiyomi.network.interceptor.TextResponseLimit
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.Source
import okio.Timeout
import okio.buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** موقع يرد بنص بلا نهاية يفشل وحده قبل أن يملأ ذاكرة التطبيق، والوسائط تمر مهما كبرت ومهما قالت ترويستها. */
class TextResponseLimitTest {
    private val limit = 256 * 1024L
    private var served = 0L

    /** يبدأ بـ[head] ثم يكمل حشوًا حتى [size] بايت. */
    private fun body(head: ByteArray, size: Long) = object : ResponseBody() {
        private val source = object : Source {
            override fun read(sink: Buffer, byteCount: Long): Long {
                if (served >= size) return -1
                val chunk = if (served == 0L) head else ByteArray(minOf(byteCount, 8192L, size - served).toInt()) { 'x'.code.toByte() }
                sink.write(chunk); served += chunk.size; return chunk.size.toLong()
            }
            override fun timeout() = Timeout.NONE
            override fun close() {}
        }.buffer()
        override fun contentType(): MediaType = "text/html".toMediaType()
        override fun contentLength() = -1L
        override fun source(): BufferedSource = source
    }
    private fun get(head: ByteArray, size: Long): Response = OkHttpClient.Builder()
        .addInterceptor(TextResponseLimit(limit))
        .addInterceptor { chain -> Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(body(head, size)).build() }
        .build().newCall(Request.Builder().url("https://source.example/").build()).execute()

    @Test fun anEndlessPageFailsAloneAfterABoundedRead() {
        for (head in listOf("<html>", "{\"a\":\"", "\uFEFF \n[")) {
            served = 0
            val failure = assertThrows(PayloadTooLargeException::class.java) { get(head.toByteArray(), Long.MAX_VALUE).use { it.body.string() } }
            assertTrue("read $served", served < limit * 2)
            assertEquals("SITE_RESPONSE_TOO_LARGE", ExtensionFailure.classify(failure).code)
        }
    }
    @Test fun ordinaryPagesAndLargeMediaPassUnchanged() {
        assertEquals("<p>ok</p>", get("<p>ok</p>".toByteArray(), 9).use { it.body.string() })
        served = 0
        val video = byteArrayOf(0, 0, 0, 0x20, 'f'.code.toByte(), 't'.code.toByte(), 'y'.code.toByte(), 'p'.code.toByte())
        assertEquals(limit * 4, get(video, limit * 4).use { it.body.bytes().size.toLong() })
    }
}
