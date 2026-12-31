package com.vantara.anime.player

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** معاينة فورية لحلقة رُئيت من قبل، ومخبأ لا يكبر بلا حد. */
class PreviewShelfTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test fun `an episode opened again has its frames at once, in order`() {
        val shelf = PreviewShelf(tmp.root)
        for (at in listOf(90_000L, 30_000L, 60_000L)) shelf.put("a", at, byteArrayOf(at.toByte()))
        assertEquals(listOf(30_000L, 60_000L, 90_000L), PreviewShelf(tmp.root).times("a"))
        assertArrayEquals(byteArrayOf(60_000L.toByte()), PreviewShelf(tmp.root).read("a", 60_000L))
        assertTrue(shelf.times("b").isEmpty())
        assertNull(shelf.read("a", 1L))
    }

    @Test fun `a half written frame is never shown`() {
        val shelf = PreviewShelf(tmp.root)
        shelf.put("a", 1_000L, byteArrayOf(1))
        File(tmp.root.listFiles()!!.single(), "2000.part").writeBytes(byteArrayOf(2))
        assertEquals(listOf(1_000L), shelf.times("a"))
    }

    @Test fun `over the limit the least recently used episodes go whole, never the open one`() {
        val shelf = PreviewShelf(tmp.root, maxBytes = 250)
        for ((i, key) in listOf("old", "middle", "open").withIndex()) {
            shelf.put(key, 1L, ByteArray(100)); shelf.put(key, 2L, ByteArray(20))
            tmp.root.listFiles()!!.maxByOrNull { it.lastModified() }
            tmp.root.listFiles()!!.filter { it.lastModified() > 10_000_000L }.forEach { it.setLastModified(1_000_000L * (i + 1)) }
        }
        shelf.trim("open")
        assertTrue(shelf.times("old").isEmpty())
        assertEquals(2, shelf.times("middle").size)
        assertEquals(2, shelf.times("open").size)
        PreviewShelf(tmp.root, maxBytes = 10).trim("open")
        assertEquals(2, shelf.times("open").size)
        assertTrue(shelf.times("middle").isEmpty())
    }

    @Test fun `the same episode from another server shares them, a different cut does not`() {
        val a = PreviewShelf.key("anime", "21", null, "5", 1_440_500L)
        assertEquals(a, PreviewShelf.key("anime", "21", null, "5", 1_441_200L))
        assertNotEquals(a, PreviewShelf.key("anime", "21", null, "5", 1_530_000L))
        assertNotEquals(a, PreviewShelf.key("anime", "21", 2, "5", 1_440_500L))
        assertNotEquals(a, PreviewShelf.key("cinema", "21", null, "5", 1_440_500L))
        assertNull(PreviewShelf.key("anime", "", null, "5", 1L))
        assertNull(PreviewShelf.key("anime", "21", null, "5", 0L))
    }
}
