package com.vantara.anime

import com.vantara.usage.WatchJournal
import com.vantara.usage.WatchPoint
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files

class WatchJournalTest {
    private val dir = Files.createTempDirectory("watch").toFile()
    private val file = java.io.File(dir, "watch-points.json")
    private fun at(minute: Int, episode: Float = 3f, user: String = "u1", work: String = "21") =
        WatchPoint(user, "anime", work, "One", null, episode, minute * 60_000L, 24 * 60_000L, 0.1, 1_800_000_000_000 + minute * 60_000L)

    @After fun clean() { dir.deleteRecursively() }

    @Test fun `what was watched while the interface was dead is there after a restart`() {
        val player = WatchJournal(file)
        for (minute in 1..20) player.put(at(minute))
        val point = WatchJournal(file).pending("u1").single()
        assertEquals(20 * 60_000L, point.positionMs)
        assertEquals(3f, point.episode)
    }

    @Test fun `acknowledging an older point keeps the newer one`() {
        val journal = WatchJournal(file)
        journal.put(at(5))
        val seen = journal.pending("u1").map { it.id }.toSet()
        journal.put(at(6))
        journal.ack("u1", seen)
        assertEquals(6 * 60_000L, journal.pending("u1").single().positionMs)
        journal.ack("u1", journal.pending("u1").map { it.id }.toSet())
        assertTrue(WatchJournal(file).pending("u1").isEmpty())
    }

    @Test fun `accounts and episodes never mix`() {
        val journal = WatchJournal(file)
        journal.put(at(5)); journal.put(at(7, episode = 4f)); journal.put(at(9, user = "u2"))
        assertEquals(listOf(3f, 4f), journal.pending("u1").map { it.episode })
        journal.ack("u2", journal.pending("u1").map { it.id }.toSet())
        assertEquals(2, journal.pending("u1").size)
        assertEquals(1, journal.pending("u2").size)
    }

    @Test fun `nothing started leaves no trace and a damaged file does not stop recording`() {
        file.writeText("[{")
        val journal = WatchJournal(file)
        journal.put(at(0)); journal.put(at(3, user = ""))
        assertTrue(journal.pending("u1").isEmpty())
        journal.put(at(4))
        assertEquals(1, WatchJournal(file).pending("u1").size)
    }
}
