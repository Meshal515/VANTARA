package com.vantara.plugins.translation

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** المرحلة السريعة ثم النهائية بفك أندرويد ورسمه ونماذجه الحقيقية. العربي بديل، وزمن المحاكي ليس زمن جوال. */
@RunWith(AndroidJUnit4::class)
class QuickPageDeviceTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext
    private fun fixture(name: String) = File(context.cacheDir, name).also { f -> instrumentation.context.assets.open(name).use { i -> f.outputStream().use { i.copyTo(it) } } }

    private fun english(page: QuickPage) = page.regions.filter { it.status == "pending" }.joinToString(" ") { it.source.uppercase() }

    private fun readsThenErases(file: File, expect: List<String>, evidence: String) {
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val perf = Perf(); val page = probe.quick(probe.open(file, perf), perf)
            for (word in expect) assertTrue("«$word» not read in: ${english(page)}", english(page).contains(word))
            assertTrue("quick path loaded a heavy model: ${perf.nanos.keys}", perf.nanos.keys.none { it in setOf("glyphs", "bubbles", "load:ctd", "load:bubbleseg", "load:lama") })
            val speech = page.regions.filter { it.flat }
            assertTrue("no bubble can take an overlay", speech.isNotEmpty())
            for (r in speech) assertTrue("overlay area does not hold the text: ${r.id} ${r.area}", r.area.contains(r.detected) > 0.8f)
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }
            val last = Perf(); val done = render.finish(file, page, speech.associate { it.id to "ساحرنا يعرف الحقيقة" }, dir, last, emptySet(), Lettering())
            assertEquals("${done.failed}", speech.size, done.translated)
            assertTrue("flat bubbles need no model: ${last.nanos.keys}", last.nanos.keys.none { it in setOf("glyphs", "load:ctd", "load:lama") })
            assertNoEnglishLeft(probe, page, done, speech.map { it.id }.toSet())
            val again = probe.quick(probe.open(done.file, Perf()), Perf())
            for (word in expect) assertFalse("«$word» still visible after erase: ${english(again)}", english(again).contains(word))
            BitmapFactory.decodeFile(done.file.absolutePath)!!.let { b -> File(dir, evidence).outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }; b.recycle() }
        } finally { probe.unload(); render.unload() }
    }

    @Test fun realPageIsReadWithoutHeavyModelsAndNoEnglishRemains() = readsThenErases(fixture("source-real-magician.jpg"), listOf("MAGICIAN", "TRUTH"), "quick-magician.png")

    /** شريط أطول من 4096: كان يُصغَّر حتى لا يُقرأ. هنا يُقرأ ويُحفظ بمقاسه. */
    @Test fun tallStripKeepsItsTextAndItsSize() {
        val one = BitmapFactory.decodeFile(fixture("source-real-magician.jpg").absolutePath)!!
        val times = 9000 / one.height + 1
        val strip = Bitmap.createBitmap(one.width, one.height * times, Bitmap.Config.ARGB_8888)
        Canvas(strip).apply { drawColor(Color.WHITE); for (i in 0 until times) drawBitmap(one, 0f, (i * one.height).toFloat(), null) }
        val file = File(context.cacheDir, "strip.jpg"); file.outputStream().use { strip.compress(Bitmap.CompressFormat.JPEG, 92, it) }
        val height = strip.height; one.recycle(); strip.recycle()
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val page = probe.quick(probe.open(file, Perf()), Perf())
            assertEquals(height, page.height)
            assertEquals("every copy of the bubble is read once", times, page.regions.count { it.source.uppercase().contains("MAGICIAN") })
        } finally { probe.unload() }
    }

    /** Keystore الحقيقي: الاختبارات على JVM تستعمل بديلًا عنه. المفتاح وهمي. */
    @Test fun deviceKeyIsSealedByTheRealKeystore() {
        val fake = "sk-test-" + "a1B2".repeat(8) + "WXYZ"
        val file = File(context.noBackupFilesDir, "translation-key-test"); val key = DeviceKey(file, KeystoreSealer)
        try {
            key.save(fake); val first = file.readText()
            assertFalse(first.contains(fake.drop(3).dropLast(4)))
            assertEquals(fake, DeviceKey(file, KeystoreSealer).reveal())
            key.save(fake); assertNotEquals("same bytes twice means a reused IV", first.substringAfter("sealed"), file.readText().substringAfter("sealed"))
            // بايت واحد تغيّر على القرص: يُرفض كله، لا مفتاح مشوّه
            val json = org.json.JSONObject(file.readText()); val raw = java.util.Base64.getDecoder().decode(json.getString("sealed")); raw[raw.size - 1] = (raw[raw.size - 1].toInt() xor 1).toByte()
            file.writeText(json.put("sealed", java.util.Base64.getEncoder().encodeToString(raw)).toString())
            assertNull(key.reveal()); assertFalse(key.status().set)
        } finally { key.remove() }
        assertFalse(file.exists())
    }
}
