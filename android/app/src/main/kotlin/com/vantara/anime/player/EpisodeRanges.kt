package com.vantara.anime.player

/** دفعات قائمة الحلقات في المشغّل: عمل قصير دفعة واحدة، والطويل مئة مئة (لا آلاف الصفوف معًا). */
object EpisodeRanges {
    private const val SIZE = 100
    private const val WHOLE = 120

    fun of(total: Int): List<IntRange> =
        if (total <= WHOLE) listOf(1..total.coerceAtLeast(1))
        else (1..total step SIZE).map { it..minOf(it + SIZE - 1, total) }

    fun indexOf(parts: List<IntRange>, episode: Int): Int =
        parts.indexOfFirst { episode in it }.takeIf { it >= 0 } ?: if (episode > parts.last().last) parts.lastIndex else 0
}
