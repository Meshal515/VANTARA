package com.vantara.anime.player

import kotlin.math.abs

/**
 * حساب معاينة شريط التقدم بلا أندرويد ليُختبر على JVM.
 * طلب المالك (13 ديسمبر): السحب للأمام كان يُظهر مربعًا أسود. السبب إطار كل دقيقتين، ومربع فارغ إن لم يقرب منه.
 */
internal object PreviewPlan {
    data class Slot(val atMs: Long, val pass: Int)

    /** خطوة لوحة القصة. التورنت كما كان (كل قفزة تنزّل قطعًا)؛ غيره ~24 إطارًا للحلقة. */
    fun step(durationMs: Long, torrent: Boolean): Long =
        if (durationMs <= 0) 120_000L
        else if (torrent) minOf(120_000L, durationMs / 10).coerceAtLeast(20_000L)
        else minOf(60_000L, durationMs / 24).coerceAtLeast(10_000L)

    /**
     * مواضع اللوحة من الخشن إلى الدقيق: تغطية متباعدة للحلقة كلها أولًا، ثم ما بينها.
     * التورنت مرور واحد بالترتيب كما كان.
     */
    fun slots(durationMs: Long, torrent: Boolean): List<Slot> {
        if (durationMs <= 0) return emptyList()
        val step = step(durationMs, torrent)
        val count = (durationMs / step).toInt().coerceAtLeast(1)
        return (0 until count).map { i ->
            val pass = if (torrent) 0 else if (i % 4 == 0) 0 else if (i % 2 == 0) 1 else 2
            Slot(step / 2 + i * step, pass)
        }.filter { it.atMs < durationMs }
    }

    /** التالي: أخشن مرور باقٍ، وفيه الأقرب قدّامك، ثم الأبعد خلفك. */
    fun next(remaining: Collection<Slot>, positionMs: Long): Slot? {
        val pass = remaining.minOfOrNull { it.pass } ?: return null
        val level = remaining.filter { it.pass == pass }
        return level.filter { it.atMs >= positionMs }.minByOrNull { it.atMs } ?: level.maxByOrNull { it.atMs }
    }

    /** أبعد مسافة يُعدّ فيها الإطار «إطار هذا الموضع»؛ أبعد منها يُعرض باهتًا مع دوّارة حتى يصل الأقرب. */
    fun tolerance(durationMs: Long, torrent: Boolean): Long = maxOf(15_000L, step(durationMs, torrent) / 2 + 5_000L)

    /** قفزة معلّقة والإصبع ابتعد: تُترك ويُطلب الموضع الجديد بدل انتظارها. التورنت ينتظر كما كان. */
    fun redirect(inFlightMs: Long, seekingTo: Long, wanted: Long, torrent: Boolean): Boolean =
        !torrent && seekingTo >= 0 && wanted >= 0 && inFlightMs >= REDIRECT_AFTER_MS && abs(wanted - seekingTo) > 20_000L

    const val REDIRECT_AFTER_MS = 1_200L
}
