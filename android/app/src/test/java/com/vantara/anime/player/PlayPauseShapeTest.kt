package com.vantara.anime.player

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

/** تحوّل زر التشغيل والإيقاف: يبدأ مثلثًا كاملًا وينتهي عمودين كما رُسما في Glyph، وبينهما انتقال متصل. */
class PlayPauseShapeTest {
    @Test fun endsAreExactlyThePlayTriangleAndThePauseBars() {
        val play = PlayPauseShape.at(0f)
        val pause = PlayPauseShape.at(1f)
        for (q in 0..1) {
            assertArrayEquals(PlayPauseShape.PLAY[q], play[q], 0f)
            assertArrayEquals(PlayPauseShape.PAUSE[q], pause[q], 0f)
        }
        // المثلث نفسه الذي يرسمه Glyph.PLAY: رأسه عند (19، 12) وقاعدته على x = 8
        assertEquals(19f, play[1][2], 0f); assertEquals(12f, play[1][3], 0f)
        assertEquals(8f, play[0][0], 0f); assertEquals(8f, play[0][6], 0f)
    }

    @Test fun midwayIsHalfwayAndProgressIsClamped() {
        val mid = PlayPauseShape.at(0.5f)
        for (q in 0..1) for (i in 0 until 8) {
            assertEquals((PlayPauseShape.PLAY[q][i] + PlayPauseShape.PAUSE[q][i]) / 2f, mid[q][i], 1e-4f)
        }
        assertArrayEquals(PlayPauseShape.PLAY[0], PlayPauseShape.at(-3f)[0], 0f)
        assertArrayEquals(PlayPauseShape.PAUSE[1], PlayPauseShape.at(9f)[1], 0f)
    }
}
