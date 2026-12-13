package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Test

class EpisodeRangesTest {
    @Test fun aShortShowIsOneList() {
        assertEquals(listOf(1..12), EpisodeRanges.of(12))
        assertEquals(listOf(1..120), EpisodeRanges.of(120))
    }

    @Test fun aLongShowComesInHundreds() {
        val parts = EpisodeRanges.of(1122)
        assertEquals(12, parts.size)
        assertEquals(1..100, parts.first())
        assertEquals(1101..1122, parts.last())
    }

    @Test fun theCurrentEpisodeOpensItsOwnPart() {
        val parts = EpisodeRanges.of(500)
        assertEquals(0, EpisodeRanges.indexOf(parts, 1))
        assertEquals(1, EpisodeRanges.indexOf(parts, 101))
        assertEquals(4, EpisodeRanges.indexOf(parts, 500))
        assertEquals(4, EpisodeRanges.indexOf(parts, 501))
        assertEquals(0, EpisodeRanges.indexOf(parts, 0))
    }
}
