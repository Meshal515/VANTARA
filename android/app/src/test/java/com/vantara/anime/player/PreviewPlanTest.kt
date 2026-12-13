package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

/** طلب المالك (13 ديسمبر): السحب للأمام كان يُظهر مربعًا أسود؛ الإطارات كانت كل دقيقتين وببطء. */
class PreviewPlanTest {
    private val episode = 24 * 60_000L

    @Test fun storyboardIsDenseForDirectStreams() {
        val slots = PreviewPlan.slots(episode, torrent = false)
        assertEquals(24, slots.size)
        // أي موضع في الحلقة له إطار مخطط خلال نصف دقيقة
        for (at in 0 until episode step 5_000L) assertTrue("$at", slots.any { abs(it.atMs - at) <= 30_000L })
    }

    @Test fun torrentKeepsItsOldPlan() {
        val slots = PreviewPlan.slots(episode, torrent = true)
        assertEquals(12, slots.size)
        assertTrue(slots.all { it.pass == 0 })
        assertEquals(60_000L, slots.first().atMs)
    }

    @Test fun coarsePassCoversTheWholeEpisodeFirst() {
        val left = PreviewPlan.slots(episode, torrent = false).toMutableList()
        val first = buildList {
            repeat(6) { PreviewPlan.next(left, 0L)!!.also { add(it.atMs); left.remove(it) } }
        }
        // ستة إطارات أولى متباعدة: آخرها في الربع الأخير، لا كلها في أول دقيقتين
        assertTrue("$first", first.max() > episode * 3 / 4)
    }

    @Test fun nextPrefersWhatIsAhead() {
        val left = PreviewPlan.slots(episode, torrent = false)
        assertTrue(PreviewPlan.next(left, episode / 2)!!.atMs >= episode / 2)
    }

    @Test fun staleSeekIsAbandonedOnlyForDirectStreams() {
        assertTrue(PreviewPlan.redirect(1_500L, 60_000L, 600_000L, torrent = false))
        assertFalse("للتو أُرسلت", PreviewPlan.redirect(200L, 60_000L, 600_000L, torrent = false))
        assertFalse("الإصبع قريب", PreviewPlan.redirect(1_500L, 60_000L, 65_000L, torrent = false))
        assertFalse("التورنت ينتظر كما كان", PreviewPlan.redirect(5_000L, 60_000L, 600_000L, torrent = true))
    }
}
