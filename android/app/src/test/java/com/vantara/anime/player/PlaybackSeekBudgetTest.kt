package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PlaybackSeekBudgetTest {
    private val torrent = "vantara-torrent://ticket/file"

    @Test fun torrentSeekCanRefillPastTheOrdinaryStallDeadline() {
        val budget = PlaybackSeekBudget()
        budget.seek(torrent, 10_000)
        assertEquals(85_000L, budget.stalledMs(torrent, 45_000))
    }

    @Test fun bufferingNotificationsCannotRenewTheSameSeekForever() {
        val budget = PlaybackSeekBudget()
        budget.seek(torrent, 10_000)
        assertEquals(10_000L, budget.stalledMs(torrent, 120_000))
        assertEquals(0L, budget.stalledMs(torrent, 130_000))
    }

    @Test fun readyPlaybackRestoresTheOrdinaryStallBudget() {
        val budget = PlaybackSeekBudget()
        budget.seek(torrent, 10_000)
        budget.reset()
        assertEquals(35_000L, budget.stalledMs(torrent, 20_000))
    }

    @Test fun anotherExplicitSeekGetsABudgetForItsNewTarget() {
        val budget = PlaybackSeekBudget()
        budget.seek(torrent, 10_000)
        budget.seek(torrent, 120_000)
        assertEquals(120_000L, budget.stalledMs(torrent, 120_000))
    }

    @Test fun ordinaryPlaybackAndHttpSeeksKeepTheirExistingLimits() {
        val budget = PlaybackSeekBudget()
        assertEquals(35_000L, budget.stalledMs(torrent, 0))
        budget.seek("https://video.example/movie.mp4", 10_000)
        assertEquals(20_000L, budget.stalledMs("https://video.example/movie.mp4", 10_000))
        assertEquals(90_000L, PlaybackBudgets.startupMs(torrent))
        assertEquals(15_000L, PlaybackBudgets.startupMs("https://video.example/movie.mp4"))
    }

    @Test fun aTorrentSavedBelowFiveSecondsStartsFromTheBeginningLikeTheUiSays() {
        // Reacher: «انتظار عند 0:01» من محاولة سابقة، فطُلب فهرس MKV من آخر الملف (12.6 ث) بدل أول صورة من الرأس
        assertEquals(0L, PlaybackStart.torrent(1_000, shared = false))
        assertEquals(0L, PlaybackStart.torrent(4_999, shared = false))
        assertEquals(5_000L, PlaybackStart.torrent(5_000, shared = false))
        assertEquals(148_000L, PlaybackStart.torrent(148_000, shared = false))
        assertEquals(0L, PlaybackStart.torrent(-5, shared = false))
        // الغرفة والمقطع على موضعهما بالضبط
        assertEquals(1_000L, PlaybackStart.torrent(1_000, shared = true))
    }
}

/** السهمان في المشغّل هما رسمة الهوية نفسها (seek.json «ب»)، كما اعتمدهما المالك: رأس الرجوع يسار، ورأس التقديم يمين. */
class SeekArrowsTest {
    private fun json(): String {
        var dir: File? = File("").absoluteFile
        while (dir != null && !File(dir, "docs/brand/icons/seek.json").exists()) dir = dir.parentFile
        return File(dir!!, "docs/brand/icons/seek.json").readText()
    }

    private fun d(variant: String, key: String): String {
        val block = json().substringAfter("\"$variant\":").substringAfter("{")
        return block.substringAfter("\"$key\": \"").substringBefore("\"")
    }

    @Test fun pathsAreTheBrandDrawing() {
        assertEquals(d("b", "back"), SeekArrows.REWIND)
        assertEquals(d("b", "fwd"), SeekArrows.FORWARD)
    }

    /** الرأس = أعلى نقاط الشكل (y أصغر). رأس الرجوع في النصف الأيسر من الشبكة، والتقديم في الأيمن. */
    @Test fun rewindHeadPointsLeftAndForwardHeadPointsRight() {
        fun headX(d: String) = SeekArrows.points(d).flatten().filter { it.second < 4f }.map { it.first }.average()
        assertTrue("رأس الرجوع يسار: ${headX(SeekArrows.REWIND)}", headX(SeekArrows.REWIND) < 12.0)
        assertTrue("رأس التقديم يمين: ${headX(SeekArrows.FORWARD)}", headX(SeekArrows.FORWARD) > 12.0)
        assertTrue(SeekArrows.points(SeekArrows.REWIND).flatten().size > 40)
    }
}
