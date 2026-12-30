package com.vantara.plugins.translation

import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files

class ModelDownloadTest {
    private val server = MockWebServer()
    private val client = OkHttpClient()
    private val dir: File = Files.createTempDirectory("models").toFile()
    private val part = File(dir, "lama.onnx.part")
    private val body = ByteArray(900_000) { (it * 31 % 251).toByte() }
    private val sha = ModelStore.sha256Hex(body)

    @Before fun start() = server.start()
    @After fun stop() { server.shutdown(); dir.deleteRecursively() }

    private fun bytes(from: Int, until: Int = body.size) = Buffer().write(body, from, until - from)
    private fun fetch() = ModelDownload.fetch(client, server.url("/m").toString(), part, body.size.toLong(), { false }) {}

    @Test fun `a cut download continues from where it stopped and the whole file is verified`() {
        server.enqueue(MockResponse().setBody(bytes(0)).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY))
        assertThrows(IOException::class.java) { fetch() }
        val had = part.length().toInt()
        assertTrue("what arrived is kept: $had", had in 1 until body.size)
        server.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes $had-${body.size - 1}/${body.size}").setBody(bytes(had)))
        assertEquals(sha, fetch())
        server.takeRequest()
        assertEquals("bytes=$had-", server.takeRequest().getHeader("Range"))
        assertArrayEquals(body, part.readBytes())
    }

    @Test fun `a server that ignores the resume starts the file over instead of gluing`() {
        part.writeBytes(body.copyOf(1_000))
        server.enqueue(MockResponse().setBody(bytes(0)))
        assertEquals(sha, fetch())
        assertArrayEquals(body, part.readBytes())
    }

    @Test fun `a damaged leftover never passes as the model`() {
        part.writeBytes(ByteArray(1_000))
        server.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 1000-${body.size - 1}/${body.size}").setBody(bytes(1_000)))
        assertNotEquals(sha, fetch())
    }

    @Test fun `a range from another position is refused`() {
        part.writeBytes(body.copyOf(1_000))
        server.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 0-${body.size - 1}/${body.size}").setBody(bytes(0)))
        assertThrows(IOException::class.java) { fetch() }
        assertFalse(part.exists())
    }

    @Test fun `cancelling removes the partial file`() {
        server.enqueue(MockResponse().setBody(bytes(0)))
        assertThrows(IllegalStateException::class.java) { ModelDownload.fetch(client, server.url("/m").toString(), part, body.size.toLong(), { true }) {} }
        assertFalse(part.exists())
    }
}
