package com.vantara.plugins.translation

import org.junit.Assert.assertEquals

/**
 * ما يراه القارئ: الصورة النهائية تُقرأ من جديد، ولا يبقى فيها من منطقة قلنا إنها تُرجمت كلمة ولا نصف كلمة («MAGIC» من
 * MAGICIAN). أقصر من أربعة أحرف يُقبل كلمةً كاملة فقط: قارئ لاتيني يرى في العربي حرفين أو ثلاثة أحيانًا.
 */
internal fun assertNoEnglishLeft(probe: Pipeline, page: QuickPage, done: Pipeline.Final, replies: Set<String>) {
    fun words(s: String) = s.uppercase().split(Regex("[^A-Z]+")).filter { it.length >= 3 }
    val drawn = page.regions.filter { it.id in replies && it.id !in done.failed }
    val again = probe.quick(probe.open(done.file, Perf()), Perf())
    val left = again.regions.flatMap { r ->
        val was = drawn.filter { it.box.iou(r.box) > 0 }.flatMap { words(it.source) }
        words(r.source).filter { w -> was.any { it == w || w.length >= 4 && w in it } }
    }
    assertEquals("English still visible after erase", emptyList<String>(), left)
}
