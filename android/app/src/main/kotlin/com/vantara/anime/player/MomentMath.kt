package com.vantara.anime.player

/** حدود «اللحظة»: نفس أرقام الواجهة (apps/web/lib/moment.js، CLIP). مفصولة لتُختبر على JVM. */
object MomentMath {
    const val MAX_MS = 20_000L
    const val MIN_MS = 2_000L
    private const val BEFORE_MS = 9_000L
    private const val AFTER_MS = 3_000L
    /** نافذة الشريط حول اللحظة: ما يكفي لتحريك مقطع كامل قبلها أو بعدها. */
    private const val WINDOW_BEFORE_MS = 28_000L
    private const val WINDOW_AFTER_MS = 16_000L

    fun initial(momentMs: Long, durationMs: Long): ClipRange {
        val start = (momentMs - BEFORE_MS).coerceAtLeast(0)
        val end = maxOf(start + MIN_MS, momentMs + AFTER_MS).coerceAtMost(if (durationMs > 0) durationMs else Long.MAX_VALUE)
        return ClipRange(start.coerceAtMost((end - MIN_MS).coerceAtLeast(0)), end, momentMs)
    }

    fun window(momentMs: Long, durationMs: Long): Pair<Long, Long> {
        val lo = (momentMs - WINDOW_BEFORE_MS).coerceAtLeast(0)
        val hi = (momentMs + WINDOW_AFTER_MS).coerceAtMost(durationMs)
        return lo to maxOf(hi, lo + MIN_MS)
    }

    /** طرف يُسحب: لا يتعدى الآخر، ولا يطول المقطع عن 20 ثانية (الطرف الثاني يتبعه). */
    fun moveEdge(r: ClipRange, start: Boolean, toMs: Long, durationMs: Long): ClipRange = if (start) {
        val s = toMs.coerceIn(0, (durationMs - MIN_MS).coerceAtLeast(0))
        r.copy(startMs = s, endMs = r.endMs.coerceIn(s + MIN_MS, s + MAX_MS).coerceAtMost(durationMs))
    } else {
        val e = toMs.coerceIn(minOf(MIN_MS, durationMs), durationMs)
        r.copy(startMs = r.startMs.coerceIn((e - MAX_MS).coerceAtLeast(0), (e - MIN_MS).coerceAtLeast(0)), endMs = e)
    }

    /** المدى كله ينزاح بطوله، داخل النافذة. */
    fun shift(r: ClipRange, startMs: Long, lo: Long, hi: Long): ClipRange {
        val length = r.durationMs
        val s = startMs.coerceIn(lo, (hi - length).coerceAtLeast(lo))
        return r.copy(startMs = s, endMs = s + length)
    }
}
