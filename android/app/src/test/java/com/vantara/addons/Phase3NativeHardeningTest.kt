package com.vantara.addons

import com.vantara.plugins.CoverShrink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetAddress
import java.net.UnknownHostException

class Phase3NativeHardeningTest {

    @Test
    fun `BE-17 publicAddresses blocks IPv4-mapped IPv6 and NAT64 private addresses`() {
        val ipv4MappedLoopback = InetAddress.getByAddress(
            byteArrayOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 127, 0, 0, 1),
        )
        val nat64Private = InetAddress.getByAddress(
            byteArrayOf(0, 0x64, -1, 0x9b.toByte(), 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1),
        )
        val publicV4 = InetAddress.getByAddress(byteArrayOf(93, 184.toByte(), 216.toByte(), 34))

        assertThrows(UnknownHostException::class.java) {
            RemoteAddonClient.publicAddresses(listOf(ipv4MappedLoopback))
        }
        assertThrows(UnknownHostException::class.java) {
            RemoteAddonClient.publicAddresses(listOf(nat64Private))
        }
        assertEquals(listOf(publicV4), RemoteAddonClient.publicAddresses(listOf(publicV4)))
    }

    @Test
    fun `BE-20 CoverShrink skips oversized GIF8 payloads without flattening`() {
        val gif = ByteArray(CoverShrink.LIMIT_BYTES + 1024)
        gif[0] = 'G'.code.toByte()
        gif[1] = 'I'.code.toByte()
        gif[2] = 'F'.code.toByte()
        gif[3] = '8'.code.toByte()
        gif[4] = '9'.code.toByte()
        gif[5] = 'a'.code.toByte()
        assertNull(CoverShrink.shrink(gif))
    }

    @Test
    fun `Section 09 WatchedRanges 80 percent completion with official skip union and zero manual seek credit`() {
        val duration = 1_000_000L
        val ranges = com.vantara.usage.WatchedRanges()
        // Watch 0..700_000 (70%)
        ranges.sample(0L, true)
        ranges.sample(700_000L, true)
        assertEquals(0.70, ranges.ratio(duration), 0.001)
        assertEquals(false, ranges.isCompleted(duration))

        // Official AniSkip intro/outro covering 13% (700_000..830_000) -> 83% >= 80%
        ranges.creditOfficialSkip(700_000L, 830_000L)
        assertEquals(0.83, ranges.ratio(duration), 0.001)
        assertEquals(true, ranges.isCompleted(duration))

        // Overlapping skip or re-watching same span never double-counts
        ranges.creditOfficialSkip(650_000L, 830_000L)
        ranges.sample(200_000L, false)
        ranges.sample(200_000L, true)
        ranges.sample(500_000L, true)
        assertEquals(0.83, ranges.ratio(duration), 0.001)

        // Manual seek straight to 95% never counts as watched
        val seeker = com.vantara.usage.WatchedRanges()
        seeker.sample(0L, true)
        seeker.seek(0L, 950_000L, true)
        assertEquals(0.0, seeker.ratio(duration), 0.001)
        assertEquals(false, seeker.isCompleted(duration))
    }

    @Test
    fun `Section 06 SubtitleProviders normalizes Arabic variants to ar`() {
        assertEquals("ar", SubtitleProviders.normalizeLang("ara"))
        assertEquals("ar", SubtitleProviders.normalizeLang("arb"))
        assertEquals("ar", SubtitleProviders.normalizeLang("ar-SA"))
        assertEquals("ar", SubtitleProviders.normalizeLang("Arabic"))
        assertEquals("en", SubtitleProviders.normalizeLang("eng"))
        assertEquals("en", SubtitleProviders.normalizeLang("en-US"))
    }
}
