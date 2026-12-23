package com.vantara.plugins

import org.junit.Assert.assertEquals
import org.junit.Test

class CoverShrinkTest {
    @Test
    fun keepsCardSizedCoversAndHalvesHugeOnes() {
        assertEquals(1, CoverShrink.sampleFor(420))
        assertEquals(1, CoverShrink.sampleFor(1100))
        assertEquals(2, CoverShrink.sampleFor(1200))
        assertEquals(4, CoverShrink.sampleFor(2600))
    }

    @Test
    fun aTallStripIsBoundedByPixelsNotWidthAlone() {
        val sample = CoverShrink.sampleFor(600, 30_000)
        assertEquals(4, sample)
        // غلاف عادي لا يتأثر
        assertEquals(1, CoverShrink.sampleFor(1100, 1600))
        assertEquals(2, CoverShrink.sampleFor(2000, 3000))
    }
}
