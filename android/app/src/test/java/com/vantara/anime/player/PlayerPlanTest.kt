package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerPlanTest {
    @Test fun timelineSplitsAtOpeningAndEnding() {
        val parts = TimelineParts.of(1_400_000L, listOf(90_000L, 180_000L, 1_300_000L, 1_399_500L))
        assertEquals(listOf(0L to 90_000L, 90_000L to 180_000L, 180_000L to 1_300_000L, 1_300_000L to 1_400_000L), parts)
    }

    @Test fun openingAtZeroDoesNotMakeAnEmptyPiece() {
        assertEquals(listOf(0L to 90_000L, 90_000L to 600_000L), TimelineParts.of(600_000L, listOf(0L, 90_000L)))
        assertEquals(listOf(0L to 600_000L), TimelineParts.of(600_000L, emptyList()))
    }

    @Test fun arabicComesFirstThenTheMostTracks() {
        val order = SubtitleLanguages.ordered(listOf("en", "eng", "es", "ara", null, "fr", "en-US"))
        assertEquals(listOf("ar" to 1, "en" to 3, "es" to 1, "fr" to 1, "und" to 1), order)
    }

    @Test fun speedWheelWrapsAround() {
        assertEquals(0, SpeedSteps.index(7f))
        assertEquals(6, SpeedSteps.index(-1f))
        assertEquals(2, SpeedSteps.index(1.6f))
        assertEquals(2, SpeedSteps.nearest(1f))
        assertEquals("1", SpeedSteps.label(1f))
        assertEquals("1.25", SpeedSteps.label(1.25f))
    }
}
