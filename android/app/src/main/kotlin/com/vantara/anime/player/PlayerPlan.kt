package com.vantara.anime.player

/** حساب تصميم المشغّل (docs/brand/player) بلا أندرويد ليُختبر على JVM. */
internal object TimelineParts {
    /**
     * قطع شريط الوقت: ينقسم عند بداية المقدمة والنهاية وآخرهما (مرجع المالك، 4 ديسمبر).
     * حدّ أقرب من ثانيتين إلى حدّ قبله أو إلى طرفي الحلقة لا يقسم شيئًا.
     */
    fun of(durationMs: Long, marks: List<Long>): List<Pair<Long, Long>> {
        if (durationMs <= 0) return listOf(0L to 0L)
        val cuts = mutableListOf(0L)
        for (m in marks.sorted()) if (m - cuts.last() >= 2_000L && durationMs - m >= 2_000L) cuts += m
        cuts += durationMs
        return cuts.zipWithNext()
    }
}

/** تبويب «اختيار الترجمة»: عمود اللغات بعددها، العربية أولًا ثم الأكثر. */
internal object SubtitleLanguages {
    private val long = mapOf(
        "ara" to "ar", "eng" to "en", "spa" to "es", "fre" to "fr", "fra" to "fr", "jpn" to "ja", "ger" to "de", "deu" to "de",
        "por" to "pt", "ita" to "it", "rus" to "ru", "tur" to "tr", "ind" to "id", "chi" to "zh", "zho" to "zh", "kor" to "ko",
    )

    fun key(code: String?): String {
        val base = code.orEmpty().lowercase().substringBefore('-').substringBefore('_')
        return long[base] ?: base.ifBlank { "und" }
    }

    fun ordered(codes: List<String?>): List<Pair<String, Int>> {
        val counts = LinkedHashMap<String, Int>()
        for (c in codes) key(c).let { counts[it] = (counts[it] ?: 0) + 1 }
        return counts.entries.map { it.key to it.value }
            .sortedWith(compareBy<Pair<String, Int>> { it.first != "ar" }.thenBy { it.first == "und" }.thenByDescending { it.second })
    }
}

/** عجلة السرعة بلا نهاية: بعد 2 يرجع 0.5. الإزاحة بوحدة «عنصر». */
internal object SpeedSteps {
    val values = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)

    fun index(offset: Float): Int = Math.floorMod(Math.round(offset), values.size)

    fun nearest(speed: Float): Int = values.indices.minByOrNull { kotlin.math.abs(values[it] - speed) } ?: 2

    fun label(speed: Float): String = "$speed".removeSuffix(".0")
}
