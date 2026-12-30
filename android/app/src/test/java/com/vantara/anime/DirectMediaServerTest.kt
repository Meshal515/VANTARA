package com.vantara.anime

import com.vantara.anime.hosts.EmbedResolver
import com.vantara.anime.hosts.Sniffer
import com.vantara.anime.stream.Container
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.asResponseBody
import okio.Buffer
import okio.Source
import okio.Timeout
import okio.buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** إضافة تعطي ملف الفيديو نفسه حيث تُنتظر صفحة مشغّل. */
class DirectMediaServerTest {
    private var served = 0L

    /** ملف من 64 ميغابايت يبدأ بـ[head]، ويعدّ ما قُرئ منه. */
    private fun file(head: ByteArray, size: Long = 64L * 1024 * 1024) = object : Source {
        private var at = 0L
        override fun read(sink: Buffer, byteCount: Long): Long {
            if (at >= size) return -1
            val chunk = if (at == 0L) head + ByteArray(8192 - head.size) else ByteArray(8192)
            sink.write(chunk)
            at += chunk.size
            served += chunk.size
            return chunk.size.toLong()
        }
        override fun timeout() = Timeout.NONE
        override fun close() {}
    }

    private fun resolver(type: String, head: ByteArray, sniffed: MutableList<String> = mutableListOf()) = EmbedResolver(
        OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body(file(head).buffer().asResponseBody(type.toMediaType(), -1)).build()
        }.build(),
        Sniffer { url, _ -> sniffed += url; null },
    )

    private val mp4 = byteArrayOf(0, 0, 0, 24) + "ftypisom".toByteArray()

    @Test fun `a video file named as a server plays and is not read into memory`() = runBlocking {
        for (type in listOf("video/mp4", "application/octet-stream")) {
            served = 0
            val got = resolver(type, mp4).resolve("https://files.example/watch/movie", "https://site.example/")
            assertEquals("https://files.example/watch/movie", got.single().url)
            assertEquals(Container.MP4, got.single().container)
            assertEquals("https://files.example", got.single().headers["Origin"])
            assertTrue("$type: قُرئ $served بايت", served <= 64 * 1024)
        }
    }

    @Test fun `an endless page is read up to a limit then left to the browser`() = runBlocking {
        val sniffed = mutableListOf<String>()
        resolver("text/html", "<html><body>".toByteArray(), sniffed).resolve("https://player.example/e/1", null)
        assertEquals(listOf("https://player.example/e/1"), sniffed)
        assertTrue("قُرئ $served بايت", served <= 9L * 1024 * 1024)
    }
}
