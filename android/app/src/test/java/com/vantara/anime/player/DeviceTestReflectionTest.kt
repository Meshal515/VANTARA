package com.vantara.anime.player

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * اختبارات الجهاز تصل داخل المشغّل بالاسم (getDeclaredMethod وgetDeclaredField). تغيّر `start` بمعامل رابع فسقطت خمسة اختبارات
 * تشغيل على المحاكي بعد النشر، لا قبله (31 ديسمبر 2026). هنا يُفحص كل اسم وعدد معاملاته في ثانية، بلا جهاز.
 */
class DeviceTestReflectionTest {
    private val owners = mapOf(
        "PlayerActivity" to "com.vantara.anime.player.PlayerActivity",
        "AnimeEngine" to "com.vantara.anime.bridge.AnimeEngine",
        "SeekPreview" to "com.vantara.anime.player.SeekPreview",
        "VSheet" to "com.vantara.anime.player.VSheet",
    )
    private fun type(simple: String): Class<*> {
        val known = owners.getValue(simple)
        return runCatching { Class.forName(known, false, javaClass.classLoader) }.getOrElse {
            val file = File("src/main").walkTopDown().first { f -> f.extension == "kt" && Regex("""\bclass $simple\b""").containsMatchIn(f.readText()) }
            val pkg = Regex("""^package ([\w.]+)""", RegexOption.MULTILINE).find(file.readText())!!.groupValues[1]
            Class.forName("$pkg.$simple", false, javaClass.classLoader)
        }
    }
    /** نص المعاملات بين قوسي النداء. */
    private fun arguments(source: String, open: Int): String {
        var depth = 1
        var i = open + 1
        while (i < source.length && depth > 0) { when (source[i]) { '(' -> depth++; ')' -> depth-- }; i++ }
        return source.substring(open + 1, i - 1)
    }

    @Test fun everyNameADeviceTestReachesStillExists() {
        val lost = mutableListOf<String>()
        var seen = 0
        for (file in File("src/androidTest").walkTopDown().filter { it.extension == "kt" }) {
            val source = file.readText()
            for (m in Regex("""(\w+)::class\.java\s*\.getDeclared(Method|Field)\(""").findAll(source)) {
                val (owner, kind) = m.destructured
                if (owner !in owners) continue
                val parts = arguments(source, m.range.last).split(',').map { it.trim() }
                val name = Regex("^\"(\\w+)\"$").find(parts.first())?.groupValues?.get(1) ?: continue // الاسم متغيّر: تمرّره دالة مساعدة
                seen++
                val there = if (kind == "Field") type(owner).declaredFields.any { it.name == name }
                else type(owner).declaredMethods.any { it.name == name && it.parameterCount == parts.size - 1 }
                if (!there) lost += "${file.name}: $owner.$name${if (kind == "Method") "/${parts.size - 1}" else ""}"
            }
        }
        assertTrue("لم يُقرأ شيء من اختبارات الجهاز", seen > 10)
        assertEquals(emptyList<String>(), lost)
    }
}
