package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayerRulesTest {
    @Test fun `the embedded track returns after an addon subtitle, but not after the user turned subtitles off`() {
        val hold = TextTrackHold()
        hold.hold()
        assertTrue(hold.release())
        assertFalse("returned once; a later user choice is not undone", hold.release())
    }

    @Test fun `a subtitle still downloading loses to a newer choice`() {
        val pick = SubtitlePick()
        val downloading = pick.ticket()
        assertTrue(pick.current(downloading))
        pick.changed()
        assertFalse(pick.current(downloading))
    }

    @Test fun `the next episode never starts while the app is in the background`() {
        val countdown = NextCountdown(2)
        assertFalse(countdown.tick(watching = true))
        repeat(60) { assertFalse(countdown.tick(watching = false)) }
        assertEquals("continues where it stopped", 1, countdown.left)
        assertFalse(countdown.tick(watching = true))
        assertTrue(countdown.tick(watching = true))
    }

    @Test fun `a paused video is not watch time, buffering is`() {
        assertFalse(countsAsWatching(visible = true, started = true, playWhenReady = false, readyOrBuffering = true))
        assertTrue(countsAsWatching(visible = true, started = true, playWhenReady = true, readyOrBuffering = true))
        assertFalse(countsAsWatching(visible = false, started = true, playWhenReady = true, readyOrBuffering = true))
    }

    @Test fun `a film and an anime with the same number keep separate watched ranges`() {
        assertEquals("coverage:u:5:1.0", PlayerRules.coverageKey("u", "anime", "5", 1f))
        assertEquals("coverage:u:cinema:5:1.0", PlayerRules.coverageKey("u", "cinema", "5", 1f))
    }
}
