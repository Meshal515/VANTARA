package com.vantara.addons

import com.vantara.anime.hosts.WebViewSniffer
import com.vantara.usage.WatchedRange
import com.vantara.usage.WatchedRanges
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class Batch4EngineeringLoopTest {

    @Test
    fun `B4-1 WatchedRanges merges overlapping initial ranges instead of double-counting`() {
        val ranges = WatchedRanges(
            listOf(
                WatchedRange(200_000L, 700_000L),
                WatchedRange(0L, 500_000L),
            ),
        )
        assertEquals("Overlapping initial ranges must merge to 0..700_000 (70%)", 0.70, ranges.ratio(1_000_000L), 0.001)
        assertFalse("70% merged must NOT be marked completed", ranges.isCompleted(1_000_000L))
        assertEquals(listOf(WatchedRange(0L, 700_000L)), ranges.snapshot())
    }

    @Test
    fun `B4-2 WatchedRanges clamps negative positions in sample and seek`() {
        val ranges = WatchedRanges()
        ranges.sample(-500_000L, true)
        ranges.sample(100_000L, true)
        assertEquals("Negative position must clamp to 0 so 0..100_000 is 10%", 0.10, ranges.ratio(1_000_000L), 0.001)

        val seeker = WatchedRanges()
        seeker.seek(-200_000L, -100_000L, true)
        seeker.sample(100_000L, true)
        assertEquals("Negative seek position must clamp to 0", 0.10, seeker.ratio(1_000_000L), 0.001)
    }

    @Test
    fun `B4-3 WebViewSniffer isMedia requires exact http or https scheme`() {
        assertFalse("http-evil:// must not be treated as media", WebViewSniffer.isMedia("http-evil://attacker/master.m3u8"))
        assertFalse("httpsx:// must not be treated as media", WebViewSniffer.isMedia("httpsx://attacker/video.mp4"))
        assertFalse("javascript: must not be treated as media", WebViewSniffer.isMedia("javascript:alert('a.mp4')"))
        assertEquals(true, WebViewSniffer.isMedia("https://cdn.example/master.m3u8"))
        assertFalse(WebViewSniffer.isAllowedUrl("file:///etc/passwd"))
        assertFalse(WebViewSniffer.isAllowedUrl("intent://foo"))
        assertEquals(true, WebViewSniffer.isAllowedUrl("https://embed.example/v/1"))
    }

    @Test
    fun `B4-4 CoverShrink targetHeight never returns 0 or overflows on ultra-wide covers`() {
        assertEquals(1, com.vantara.plugins.CoverShrink.targetHeight(4000, 5))
        assertEquals(900, com.vantara.plugins.CoverShrink.targetHeight(1200, 1800))
        assertEquals(1, com.vantara.plugins.CoverShrink.targetHeight(0, 100))
    }

    @Test
    fun `B4-5 ExtensionEnginePlugin readBoundedBytes rejects oversized payloads`() {
        val small = okhttp3.ResponseBody.create(null, ByteArray(32) { 1 })
        assertEquals(32, com.vantara.plugins.ExtensionEnginePlugin.readBoundedBytes(small, 64).size)

        val large = okhttp3.ResponseBody.create(null, ByteArray(128) { 2 })
        org.junit.Assert.assertThrows(IllegalArgumentException::class.java) {
            com.vantara.plugins.ExtensionEnginePlugin.readBoundedBytes(large, 64)
        }
    }
}
