package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayRulesTest {
    private val opening = IntroSkip.Segment(true, IntroSkip.Interval(60_000, 150_000))
    private val ending = IntroSkip.Segment(false, IntroSkip.Interval(1_300_000, 1_390_000))

    @Test fun introAndOutroFollowTheirOwnChoice() {
        val skip = AutoSkip()
        val play = PlayerTune.Play(intro = "auto", outro = "ask")
        assertEquals(AutoSkip.Act.SKIP, skip.act(opening, play))
        // رجع إلى المقدمة بنفسه: لا تُنتزع منه ثانية، والزر حاضر
        assertEquals(AutoSkip.Act.ASK, skip.act(opening, play))
        assertEquals(AutoSkip.Act.ASK, skip.act(ending, play))
        assertEquals(AutoSkip.Act.NONE, skip.act(opening, play.copy(intro = "off")))
        skip.reset()
        assertEquals(AutoSkip.Act.SKIP, skip.act(opening, play))
    }

    @Test fun sleepTimerStopsOnceAtItsTime() {
        var now = 0L
        val timer = SleepTimer { now }
        assertFalse(timer.due()); assertNull(timer.leftMinutes)
        timer.set("30"); now = 29 * 60_000L
        assertFalse(timer.due()); assertEquals(2, timer.leftMinutes)
        now = 30 * 60_000L
        assertTrue(timer.due()); assertFalse(timer.due()); assertEquals("0", timer.choice)
        timer.set("end"); now = 99 * 60_000L
        assertTrue(timer.atEnd); assertFalse(timer.due())
    }

    @Test fun qualityCapFollowsTheNetwork() {
        assertNull(videoCap(PlayerTune.Play(), metered = true))
        val play = PlayerTune.Play(capWifi = 0, capMobile = 480)
        assertNull(videoCap(play, metered = false)); assertEquals(480, videoCap(play, metered = true))
    }

    @Test fun whatTheSettingsSendIsWhatThePlayerReads() {
        val play = PlayerTune.parse("""{"player":{"skip":30,"speed":1.5,"hold":0,"doubleTap":false,"next":0,"intro":"auto","sleep":"end","capMobile":720,"subs":{"font":"plex","size":140,"color":"ffe45c","edge":"outline","box":"dark","pos":19,"bold":false,"force":true}}}""").player
        assertEquals(PlayerTune.Play(skip = 30, speed = 1.5f, hold = 0f, doubleTap = false, next = 0, intro = "auto", sleep = "end", capMobile = 720,
            subs = PlayerTune.SubStyle("plex", 140, 19, "ffe45c", "outline", "dark", false)), play)
        assertEquals(PlayerTune.Play(), PlayerTune.parse("{}").player)
    }
}
