package com.vantara.addons

import com.vantara.plugins.SafDocumentSessionStore
import eu.kanade.tachiyomi.network.interceptor.HostBreaker
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class Batch3EngineeringLoopTest {

    @Test
    fun `B3-1 HostBreaker resetHost clears OPEN page-level cooldowns`() {
        val breaker = HostBreaker()
        val now = 1_000_000L
        // Trigger THRESHOLD (3) failures on a specific page so pageKey actually opens
        repeat(HostBreaker.THRESHOLD) {
            breaker.record("blocked.example", 500, null, now + it * 10L, "/manga/1")
        }
        assertTrue(
            "Page cooldown must be open after ${HostBreaker.THRESHOLD} failures",
            breaker.waitMs("blocked.example", now + 1_000L, "/manga/1") != null,
        )
        breaker.resetHost("blocked.example")
        assertNull(
            "resetHost must clear open page-level cooldown keys separated by space",
            breaker.waitMs("blocked.example", now + 1_000L, "/manga/1"),
        )
    }

    @Test
    fun `B3-2 HostBreaker 200 OK clears active openUntil cooldown`() {
        val breaker = HostBreaker()
        val now = 1_000_000L
        breaker.record("cool.example", 429, 60_000L, now)
        assertTrue(breaker.waitMs("cool.example", now + 1_000L) != null)
        // A successful probe/response must clear openUntil immediately
        breaker.record("cool.example", 200, null, now + 2_000L)
        assertNull(
            "Successful 200 response must clear active openUntil",
            breaker.waitMs("cool.example", now + 3_000L),
        )
    }

    @Test
    fun `B3-3 RemoteAddonClient unzipSubtitleBounded enforces cumulative 2MiB cap across multiple entries`() {
        // Entry 1: non-subtitle fallback (1.5 MiB). Entry 2: preferred .srt (1.5 MiB). Total = 3 MiB > 2 MiB limit!
        val zipBytes = ByteArrayOutputStream().use { baos ->
            ZipOutputStream(baos).use { zos ->
                val chunk = ByteArray(1536 * 1024) { 'A'.code.toByte() }
                zos.putNextEntry(ZipEntry("readme.txt"))
                zos.write(chunk)
                zos.closeEntry()
                zos.putNextEntry(ZipEntry("sub.srt"))
                zos.write(chunk)
                zos.closeEntry()
            }
            baos.toByteArray()
        }
        val mockClient = OkHttpClient.Builder()
            .addInterceptor { chain ->
                Response.Builder()
                    .request(chain.request())
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(zipBytes.toResponseBody("application/zip".toMediaType()))
                    .build()
            }
            .build()
        val client = RemoteAddonClient(mockClient)
        assertThrows(
            "Cumulative decompressed bytes across zip entries must not exceed 2 MiB",
            IllegalStateException::class.java,
        ) {
            client.request("https://subs.example/archive.zip", "req-zip-bomb")
        }
    }

    @Test
    fun `B3-4 RemoteAddonClient publicAddresses blocks IPv4-compatible IPv6, RFC 8215 NAT64, and reserved IPv4`() {
        val ipv4CompatLoopback = InetAddress.getByAddress(
            byteArrayOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 127, 0, 0, 1),
        )
        val nat64Local = InetAddress.getByAddress(
            byteArrayOf(0, 0x64, -1, 0x9b.toByte(), 0, 1, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1),
        )
        val benchV4 = InetAddress.getByAddress(byteArrayOf(198.toByte(), 18, 0, 1))
        val reservedV4 = InetAddress.getByAddress(byteArrayOf(240.toByte(), 0, 0, 1))

        assertThrows(UnknownHostException::class.java) { RemoteAddonClient.publicAddresses(listOf(ipv4CompatLoopback)) }
        assertThrows(UnknownHostException::class.java) { RemoteAddonClient.publicAddresses(listOf(nat64Local)) }
        assertThrows(UnknownHostException::class.java) { RemoteAddonClient.publicAddresses(listOf(benchV4)) }
        assertThrows(UnknownHostException::class.java) { RemoteAddonClient.publicAddresses(listOf(reservedV4)) }
    }

    @Test
    fun `B3-5 RemoteAddonClient enforces SSRF DNS pinning even when constructed with raw OkHttpClient`() {
        val privateDns = Dns { listOf(InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))) }
        val raw = OkHttpClient.Builder().dns(privateDns).build()
        val client = RemoteAddonClient(raw)
        assertThrows(UnknownHostException::class.java) {
            client.request("https://rebind.example/manifest.json", "req-ssrf")
        }
    }

    @Test
    fun `B3-6 SafDocumentSessionStore register enforces maxOpenSessions under concurrency`() {
        val store = SafDocumentSessionStore<String>(
            maxFileBytes = 1024,
            maxOpenSessions = 4,
            openOutput = { ByteArrayOutputStream() },
            openInput = { ByteArrayInputStream(ByteArray(0)) },
            deleteTarget = {},
        )
        val threads = 16
        val pool = Executors.newFixedThreadPool(threads)
        val start = CountDownLatch(1)
        val done = CountDownLatch(threads)
        val succeeded = AtomicInteger(0)
        try {
            repeat(threads) { idx ->
                pool.submit {
                    try {
                        start.await()
                        store.register("uri://$idx")
                        succeeded.incrementAndGet()
                    } catch (_: Throwable) {
                        // expected rejection beyond maxOpenSessions
                    } finally {
                        done.countDown()
                    }
                }
            }
            start.countDown()
            done.await()
            assertEquals("Exactly maxOpenSessions must succeed", 4, succeeded.get())
            assertEquals("Open sessions must never exceed maxOpenSessions", 4, store.openCount())
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun `B3-7 AppUpdatePlugin readBoundedUtf8 rejects oversized manifests`() {
        val okBody = "{\"v\":1}".toResponseBody("application/json".toMediaType())
        assertEquals("{\"v\":1}", com.vantara.plugins.AppUpdatePlugin.readBoundedUtf8(okBody, 64))

        val huge = ByteArray(128) { 'x'.code.toByte() }.toResponseBody("application/json".toMediaType())
        assertThrows(IllegalArgumentException::class.java) {
            com.vantara.plugins.AppUpdatePlugin.readBoundedUtf8(huge, 64)
        }
    }
}
