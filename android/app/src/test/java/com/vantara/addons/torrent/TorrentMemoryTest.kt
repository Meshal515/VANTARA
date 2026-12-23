package com.vantara.addons.torrent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TorrentMemoryTest {
    private val mib = 1024L * 1024
    private val file = TorrentFile(2, "Show/S01E03.mkv", 1000 * mib, 500 * mib)

    @Test fun `peers survive a round trip, fastest first, and bad entries are dropped`() {
        val text = TorrentMemory.encodePeers(listOf(
            TorrentMemory.Peer("1.1.1.1", 6881, 10), TorrentMemory.Peer("2001:db8::1", 51413, 900),
            TorrentMemory.Peer("2.2.2.2", 0, 5000), TorrentMemory.Peer("1.1.1.1", 6881, 10)))
        assertEquals(listOf("2001:db8::1" to 51413, "1.1.1.1" to 6881), TorrentMemory.decodePeers(text))
        assertTrue(TorrentMemory.decodePeers("garbage\n1.1.1.1 99999\n\n3.3.3.3").isEmpty())
        assertNull("an empty list never replaces a saved one", TorrentMemory.encodePeers(emptyList()))
    }

    @Test fun `the byte of a moment is what had been read when the buffer ended there, not its share of the size`() {
        val track = TorrentMemory.Track()
        track.sample(60_000, 200 * mib)   // مقدمة كثيفة: 200MB في دقيقة
        track.sample(120_000, 260 * mib)
        assertNull("not reached yet: no guess", track.byteAt(30_000))
        assertEquals(200 * mib, track.byteAt(60_000))
        assertEquals(230 * mib, track.byteAt(90_000))
    }

    @Test fun `a jump back starts a new track`() {
        val track = TorrentMemory.Track()
        track.sample(600_000, 900 * mib)
        track.sample(40_000, 50 * mib)
        assertNull(track.byteAt(39_000))
        assertEquals(50 * mib, track.byteAt(45_000))
    }

    @Test fun `no resume point at the start, at the end, or for another file of the pack`() {
        assertNull(TorrentMemory.point(5 * mib, 10_000, 1_400_000, file.size))
        assertNull(TorrentMemory.point(990 * mib, 1_390_000, 1_400_000, file.size))
        val saved = TorrentMemory.encodeResume(2, TorrentMemory.point(400 * mib, 600_000, 1_400_000, file.size)!!)
        assertEquals(400 * mib, TorrentMemory.decodeResume(saved, 2)!!.byte)
        assertNull(TorrentMemory.decodeResume(saved, 3))
        assertNull(TorrentMemory.decodeResume("2 oops 7", 2))
    }

    @Test fun `warming covers the resume position after the head and the index, inside the budget, and nothing on mobile data`() {
        val piece = 4 * mib.toInt()
        val resume = TorrentMemory.resumePieces(TorrentMemory.Point(400 * mib, mib), file, piece)
        assertEquals("the watched piece leads", 225, resume.first())
        assertTrue(222 in resume && 226 in resume)
        val edges = listOf(125, 373, 374)
        val warmed = TorrentPrefetch.warmPieces(edges, piece, unmetered = true, resume = resume)
        assertEquals(listOf(125, 374, 373, 225), warmed.take(4))
        assertTrue(warmed.size * piece.toLong() <= TorrentPrefetch.WARM_BUDGET)
        assertTrue(TorrentPrefetch.warmPieces(edges, piece, unmetered = false, resume = resume).isEmpty())
        assertEquals("unwatched files warm exactly as before", listOf(125, 374, 373), TorrentPrefetch.warmPieces(edges, piece, unmetered = true))
    }
}
