package com.vantara.plugins.translation

import java.io.File

/**
 * يختار عدد خيوط الكاشف على الجوال نفسه، من زمن الصفحات الحقيقية لا من ظن: كل مرشّح يعمل على بضع صفحات من عمل
 * القارئ الفعلي (لا اختبار منفصل)، ثم يثبت الأسرع. الناتج واحد مهما كان عدد الخيوط (المنفّذ نفسه)، فلا تتأثر القراءة.
 * الحالي هو المرجع، ولا يُترك إلا لتوفير واضح ([MARGIN])، فضجيج القياس لا يبدّله. الاختيار يُحفظ بجانب النموذج ويُحذف معه.
 */
internal class EngineTuner(private val file: File?, private val candidates: List<Int>) {
    private val times = LinkedHashMap<Int, ArrayList<Long>>().apply { candidates.forEach { put(it, ArrayList()) } }
    private var chosen: Int? = if (candidates.size == 1) candidates[0] else file?.takeIf { it.isFile }?.let { f -> runCatching { f.readText().trim().removePrefix("$VERSION ").toInt() }.getOrNull() }?.takeIf { it in candidates }

    val settled get() = chosen != null

    /** ما يعمل به النداء القادم. */
    fun next(): Int = chosen ?: times.entries.firstOrNull { it.value.size < SAMPLES + WARMUP }?.key ?: candidates[0]

    fun record(threads: Int, nanos: Long) {
        if (chosen != null) return
        times[threads]?.add(nanos)
        if (times.values.any { it.size < SAMPLES + WARMUP }) return
        // أول نداء بعد فتح الجلسة يدفع التسخين: لا يُحسب
        val typical = times.mapValues { (_, v) -> v.drop(WARMUP).sorted()[SAMPLES / 2] }
        val best = typical.minByOrNull { it.value }!!
        val pick = if (best.value < typical.getValue(candidates[0]) * (1 - MARGIN)) best.key else candidates[0]
        chosen = pick
        runCatching { file?.writeText("$VERSION $pick") }
    }

    companion object {
        const val SAMPLES = 5
        const val WARMUP = 1
        const val MARGIN = 0.10
        private const val VERSION = "ort1.20-a"

        /** جهاز بأقل من ستة أنوية لا يُجرَّب عليه أكثر من الحالي. */
        fun detector(model: File) = EngineTuner(File(model.parentFile, "engine-detect"), if (Runtime.getRuntime().availableProcessors() >= 6) listOf(2, 3, 4) else listOf(2))
    }
}
