package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** الأرقام نفسها في apps/web/lib/moment.test.js: طرفا العقد لا يختلفان. */
class MomentMathTest {
    private val d = 1_440_000L

    @Test fun startsWithWhatJustHappened() {
        assertEquals(ClipRange(591_000, 603_000, 600_000), MomentMath.initial(600_000, d))
        assertEquals(ClipRange(0, 4_000, 1_000), MomentMath.initial(1_000, d))
        assertEquals(d, MomentMath.initial(d, d).endMs)
    }

    @Test fun neverLongerThanTwentySecondsAndTheOtherEdgeFollows() {
        val r = ClipRange(100_000, 115_000, 110_000)
        assertEquals(80_000L to 100_000L, MomentMath.moveEdge(r, true, 80_000, d).let { it.startMs to it.endMs })
        assertEquals(120_000L to 140_000L, MomentMath.moveEdge(r, false, 140_000, d).let { it.startMs to it.endMs })
    }

    @Test fun neverShorterThanTwoSecondsNorInverted() {
        val r = ClipRange(100_000, 110_000, 105_000)
        assertEquals(88_000L to 90_000L, MomentMath.moveEdge(r, false, 90_000, d).let { it.startMs to it.endMs })
        val last = MomentMath.moveEdge(r, true, d + 5_000, d)
        assertEquals(MomentMath.MIN_MS, last.durationMs); assertEquals(d, last.endMs)
    }

    @Test fun bodyMovesWithItsLengthInsideTheStrip() {
        val (lo, hi) = MomentMath.window(600_000, d)
        val r = MomentMath.shift(MomentMath.initial(600_000, d), hi, lo, hi)
        assertEquals(12_000L, r.durationMs); assertEquals(hi, r.endMs)
        assertTrue(MomentMath.shift(r, 0, lo, hi).startMs == lo)
    }
}
