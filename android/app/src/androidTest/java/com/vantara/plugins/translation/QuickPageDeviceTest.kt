package com.vantara.plugins.translation

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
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

    /** صفحة يُعرف أصلها تحت الكلام: لوحة بتنقيط شاشي فوقها كلام بحدّ أبيض، وفقاعتان ملتصقتان. [words]: يُكتب الكلام أم يبقى الأصل. */
    private fun drawn(words: Boolean): Bitmap = Bitmap.createBitmap(900, 1300, Bitmap.Config.ARGB_8888).also { b ->
        val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); c.drawColor(Color.WHITE)
        p.color = Color.rgb(120, 120, 120); for (y in 40 until 640 step 8) for (x in 40 until 860 step 8) c.drawCircle(x + 3f, y + 3f, 2f, p)
        p.color = Color.BLACK; p.style = Paint.Style.STROKE; p.strokeWidth = 5f; c.drawRect(40f, 40f, 860f, 640f, p); c.drawRect(40f, 690f, 860f, 1240f, p)
        val one = RectF(90f, 760f, 500f, 1120f); val two = RectF(430f, 800f, 820f, 1180f); c.drawOval(one, p); c.drawOval(two, p)
        p.style = Paint.Style.FILL; p.color = Color.WHITE; for (o in listOf(one, two)) c.drawOval(RectF(o).apply { inset(2f, 2f) }, p)
        if (!words) return@also
        p.typeface = Typeface.create("sans-serif", Typeface.BOLD); p.textAlign = Paint.Align.CENTER
        fun say(lines: List<String>, x: Float, y: Float, size: Float, rim: Float) { p.textSize = size; lines.forEachIndexed { i, t -> val at = y + i * size * 1.28f
            if (rim > 0) { p.style = Paint.Style.STROKE; p.strokeJoin = Paint.Join.ROUND; p.strokeWidth = rim * 2; p.color = Color.WHITE; c.drawText(t, x, at, p) }
            p.style = Paint.Style.FILL; p.color = Color.BLACK; c.drawText(t, x, at, p) } }
        say(listOf("WE HAVE TO LEAVE", "BEFORE THE SUN", "RISES TOMORROW"), 450f, 300f, 48f, 7f)
        say(listOf("DID YOU HIT", "YOUR HEAD", "JUST NOW?"), 285f, 905f, 35f, 0f); say(listOf("OF COURSE", "I DID NOT!"), 635f, 975f, 35f, 0f)
    }

    /**
     * التبييض يزيل الكلام وحده: تحته يعود ما رُسم، نقطة نقطة، والفقاعتان الملتصقتان تُمسحان معًا. كان التنقيط يصير بقعة، ومسح فقاعة يأخذ كلام جارتها
     * فترجع الاثنتان بالإنجليزية.
     */
    @Test fun wordsGoAndTheArtUnderThemComesBack() {
        val file = File(context.cacheDir, "drawn.png"); val page = drawn(true); file.outputStream().use { page.compress(Bitmap.CompressFormat.PNG, 100, it) }; val clean = drawn(false)
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val read = probe.quick(probe.open(file, Perf()), Perf()); val wanted = read.regions.filter { it.status == "pending" }
            assertTrue("three texts expected: ${wanted.map { it.source }}", wanted.size >= 3)
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }; val perf = Perf()
            val done = render.finish(file, read, wanted.associate { it.id to "علينا الرحيل" }, dir, perf, emptySet(), Lettering(), cleanOnly = true)
            assertEquals("${done.failed}", wanted.size, done.translated)
            val out = BitmapFactory.decodeFile(done.file.absolutePath)!!; File(dir, "drawn-clean.png").outputStream().use { out.compress(Bitmap.CompressFormat.PNG, 100, it) }
            fun far(a: Int, b: Int) = maxOf(Math.abs(Color.red(a) - Color.red(b)), Math.abs(Color.green(a) - Color.green(b)), Math.abs(Color.blue(a) - Color.blue(b)))
            var words = 0; var wrong = 0; var hurt = 0
            for (y in 0 until page.height) for (x in 0 until page.width) { val t = clean.getPixel(x, y); val word = far(page.getPixel(x, y), t) > 12; val off = far(out.getPixel(x, y), t) > 48
                if (word) { words++; if (off) wrong++ } else if (off) hurt++ }
            assertTrue("$wrong of $words pixels under the words are not the art", wrong < words * 0.04); assertTrue("$hurt pixels of art beside the words changed", hurt < words * 0.02)
            out.recycle()
        } finally { probe.unload(); render.unload(); page.recycle(); clean.recycle() }
    }

    /** أصابع دم على سواد، وكلام أبيض بهالة حمراء فوق أطرافها. */
    private fun splash(words: Boolean): Bitmap = Bitmap.createBitmap(900, 1300, Bitmap.Config.ARGB_8888).also { b ->
        val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG); c.drawColor(Color.BLACK); p.color = Color.rgb(150, 10, 4)
        for (k in 0 until 5) c.drawRoundRect(RectF(520f + k * 44, 470f + k * 9, 548f + k * 44, 760f), 14f, 14f, p); c.drawOval(RectF(470f, 640f, 800f, 860f), p)
        if (!words) return@also
        p.typeface = Typeface.create("sans-serif", Typeface.BOLD); p.textAlign = Paint.Align.CENTER; p.textSize = 70f
        for (light in listOf(true, false)) { p.maskFilter = if (light) BlurMaskFilter(18f, BlurMaskFilter.Blur.NORMAL) else null; p.color = if (light) Color.rgb(214, 24, 16) else Color.WHITE
            listOf("THEY WILL ALL", "PAY FOR THIS").forEachIndexed { i, t -> repeat(if (light) 2 else 1) { c.drawText(t, 450f, 450f + i * 88, p) } } }
    }

    /** كلام مضيء فوق رسم: النور يذهب مع حروفه، والأصابع تبقى أصابع. كان مكانه مربعًا مغبّشًا وسحابة حمراء (مقارنة المالك بعمل فريق محترف، 2 يناير 2027). */
    @Test fun glowingWordsOverArtLeaveTheArtAndNoCloud() {
        val file = File(context.cacheDir, "splash.png"); val page = splash(true); file.outputStream().use { page.compress(Bitmap.CompressFormat.PNG, 100, it) }; val clean = splash(false)
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val read = probe.quick(probe.open(file, Perf()), Perf()); val wanted = read.regions.filter { it.status == "pending" }; assertTrue("the words are read", wanted.isNotEmpty())
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }
            val done = render.finish(file, read, wanted.associate { it.id to "سيدفعون الثمن" }, dir, Perf(), emptySet(), Lettering(), cleanOnly = true); assertEquals("${done.failed}", wanted.size, done.translated)
            val out = BitmapFactory.decodeFile(done.file.absolutePath)!!; File(dir, "splash-clean.png").outputStream().use { out.compress(Bitmap.CompressFormat.PNG, 100, it) }
            fun far(a: Int, b: Int) = maxOf(Math.abs(Color.red(a) - Color.red(b)), Math.abs(Color.green(a) - Color.green(b)), Math.abs(Color.blue(a) - Color.blue(b)))
            var words = 0; var sum = 0L; for (y in 0 until page.height) for (x in 0 until page.width) { val t = clean.getPixel(x, y); if (far(page.getPixel(x, y), t) > 12) { words++; sum += far(out.getPixel(x, y), t) } }
            val mean = sum.toDouble() / words; assertTrue("$mean away from the art under the words", mean < 11.0)
            out.recycle()
        } finally { probe.unload(); render.unload(); page.recycle(); clean.recycle() }
    }

    /** «STOP IT!»: صرخة مائلة بلا فقاعة فوق رسم كانت تبقى إنجليزية لأن القارئ لا يلتفت إليها، فلا تُترجم ولا تُمسح (المالك، 2 يناير 2027). */
    @Test fun aTiltedShoutWithoutABubbleIsReadAndErased() {
        val page = Bitmap.createBitmap(900, 1300, Bitmap.Config.ARGB_8888); val c = Canvas(page); val p = Paint(Paint.ANTI_ALIAS_FLAG); c.drawColor(Color.rgb(96, 58, 40))
        p.strokeWidth = 5f; p.color = Color.rgb(64, 36, 24); for (y in 0 until 1300 step 34) c.drawLine(0f, y.toFloat(), 900f, y + 26f, p); p.color = Color.rgb(150, 96, 60); for (x in 30 until 900 step 120) c.drawRect(x.toFloat(), 0f, x + 14f, 1300f, p)
        p.typeface = Typeface.create("sans-serif", Typeface.BOLD); p.textAlign = Paint.Align.CENTER; p.textSize = 92f; c.save(); c.rotate(12f, 450f, 600f)
        p.style = Paint.Style.STROKE; p.strokeWidth = 12f; p.strokeJoin = Paint.Join.ROUND; p.color = Color.rgb(170, 20, 16); c.drawText("STOP IT!", 450f, 600f, p); p.style = Paint.Style.FILL; p.color = Color.WHITE; c.drawText("STOP IT!", 450f, 600f, p); c.restore()
        val file = File(context.cacheDir, "shout.png"); file.outputStream().use { page.compress(Bitmap.CompressFormat.PNG, 100, it) }
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val read = probe.quick(probe.open(file, Perf()), Perf()); val wanted = read.regions.filter { it.status == "pending" && it.box.contains(Box(330, 540, 570, 660)) > 0.5f }
            assertTrue("the shout is seen: ${read.regions.map { "${it.status} ${it.source} ${it.box}" }}", wanted.isNotEmpty())
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }
            val done = render.finish(file, read, wanted.associate { it.id to "توقف!" }, dir, Perf(), emptySet(), Lettering(), cleanOnly = true); assertEquals("${done.failed}", wanted.size, done.translated)
            val out = BitmapFactory.decodeFile(done.file.absolutePath)!!; File(dir, "shout-clean.png").outputStream().use { out.compress(Bitmap.CompressFormat.PNG, 100, it) }
            var letter = 0; var left = 0; for (y in 0 until page.height) for (x in 0 until page.width) { if (Color.blue(page.getPixel(x, y)) > 200) letter++; if (Color.blue(out.getPixel(x, y)) > 170) left++ }
            assertTrue("the page has letters: $letter", letter > 5_000); assertTrue("$left of $letter letter pixels still on the page", left < letter * 0.01)
            out.recycle()
        } finally { probe.unload(); render.unload(); page.recycle() }
    }

    /** «A GRAND MAGE.»: كلام غامق بحدّ فاتح فوق زخرفة بيضاء. كانت تبقى تحت العربي قطع من حروفه، لأن الكاشف أخذ خطوط الزخرفة معها (2 يناير 2027).
     * هذا الرسم يحرس النتيجة على الجهاز ولا يعيد خطأ الكاشف: يعيده اختبار الوحدة `letters the detector took by halves over an ornament go whole`. */
    @Test fun darkWordsOverAnOrnamentLeaveNoPieceOfALetter() {
        val page = Bitmap.createBitmap(900, 1300, Bitmap.Config.ARGB_8888); val c = Canvas(page); val p = Paint(Paint.ANTI_ALIAS_FLAG); c.drawColor(Color.rgb(168, 112, 112))
        p.style = Paint.Style.STROKE; p.strokeWidth = 9f; p.color = Color.rgb(240, 226, 226); for (k in -6 until 16) { c.drawLine(k * 90f, 0f, k * 90f + 700f, 1300f, p); c.drawLine(k * 110f + 500f, 0f, k * 110f - 200f, 1300f, p) }; for (r in 1..5) c.drawCircle(450f, 620f, r * 95f, p)
        p.typeface = Typeface.create("sans-serif", Typeface.BOLD); p.textAlign = Paint.Align.CENTER; p.textSize = 84f
        p.strokeWidth = 14f; p.strokeJoin = Paint.Join.ROUND; p.color = Color.rgb(255, 236, 236); c.drawText("A GRAND MAGE.", 450f, 650f, p); p.style = Paint.Style.FILL; p.color = Color.rgb(64, 4, 4); c.drawText("A GRAND MAGE.", 450f, 650f, p)
        val file = File(context.cacheDir, "ornament.png"); file.outputStream().use { page.compress(Bitmap.CompressFormat.PNG, 100, it) }
        val store = ModelStore(context); store.requireInstalled()
        val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val read = probe.quick(probe.open(file, Perf()), Perf()); val wanted = read.regions.filter { it.status == "pending" }; val said = wanted.filter { r -> listOf("GRAND", "MAGE").any { it in r.source.uppercase() } }; assertTrue("the words are read: ${wanted.map { it.source }}", said.isNotEmpty())
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }
            val done = render.finish(file, read, wanted.associate { it.id to "ساحر أعظم" }, dir, Perf(), emptySet(), Lettering(), cleanOnly = true); 
            // شكل من الزخرفة حُسب كلامًا يتركه المحرك كما هو («ليس كلامًا»)، أما الكلام نفسه فلا يُترك
            for (r in said) assertNull("the words were left: ${done.failed}", done.failed[r.id])
            assertTrue("${done.failed}", done.failed.values.all { it == QuickRegions.NOT_TEXT })
            val out = BitmapFactory.decodeFile(done.file.absolutePath)!!; File(dir, "ornament-clean.png").outputStream().use { out.compress(Bitmap.CompressFormat.PNG, 100, it) }
            var letter = 0; var left = 0; for (y in 0 until page.height) for (x in 0 until page.width) { if (Color.green(page.getPixel(x, y)) < 40) letter++; if (Color.green(out.getPixel(x, y)) < 60) left++ }
            assertTrue("the page has letters: $letter", letter > 5_000); assertTrue("$left of $letter letter pixels still on the page", left < letter * 0.005)
            out.recycle()
        } finally { probe.unload(); render.unload(); page.recycle() }
    }

    /**
     * عينا أرنب حسبهما الجهاز كلامًا، وجاء لهما عربي، فمُسحتا. هنا وجه حقيقي من صفحة حقيقية يُقدَّم على أنه كلام لم يُقرأ: كاشف الحروف على الجهاز لا
     * يرى فيه حرفًا، فيبقى بكسلًا بكسلًا، وجملة الصفحة تُترجم.
     */
    @Test fun aFaceTakenForWordsIsNeverErased() {
        val file = fixture("source-real-magician.jpg"); val page = BitmapFactory.decodeFile(file.absolutePath)!!
        val store = ModelStore(context); store.requireInstalled(); val probe = Pipeline(context, store, InferenceWork.CONFIRM); val render = Pipeline(context, store, InferenceWork.CONFIRM)
        try {
            val read = probe.quick(probe.open(file, Perf()), Perf()); val said = read.regions.filter { it.source.uppercase().contains("MAGICIAN") }
            assertEquals("the sentence is read: ${read.regions.map { it.source }}", 1, said.size)
            val at = Box(768, 810, 937, 947); val ink = ByteMask(at.w, at.h); for (y in 0 until at.h) for (x in 0 until at.w) if (Color.red(page.getPixel(at.x1 + x, at.y1 + y)) < 120) ink[x, y] = 1
            val face = QuickRegion("rface", at, "text_bubble", at, null, .52f, "speech", "", 0f, 0, 3, "pending", false, at, false, intArrayOf(254, 246, 247), intArrayOf(30, 30, 30), false, 50, emptyList(), 0, "share",
                MaskBlob.of(ink, at.x1, at.y1), null, null, crop = RgbImage(8, 8, ByteArray(192)))
            val both = QuickPage(read.pageHash, read.width, read.height, said + face, read.detections, read.coverageUnknown)
            val dir = File(context.filesDir, "translation-runtime-evidence").apply { mkdirs() }
            val done = render.finish(file, both, listOf(said[0].id, "rface").associateWith { "وحده ساحرنا يعرف الحقيقة." }, dir, Perf(), emptySet(), Lettering())
            assertEquals("skipped:not_text", done.failed["rface"]); assertEquals("${done.failed}", 1, done.translated)
            val out = BitmapFactory.decodeFile(done.file.absolutePath)!!; var changed = 0
            for (y in at.y1 until at.y2) for (x in at.x1 until at.x2) if (Math.abs(Color.red(out.getPixel(x, y)) - Color.red(page.getPixel(x, y))) > 24) changed++
            File(dir, "face-kept.png").outputStream().use { out.compress(Bitmap.CompressFormat.PNG, 100, it) }; out.recycle()
            assertTrue("$changed pixels of the face changed", changed < at.w * at.h / 100)
        } finally { probe.unload(); render.unload(); page.recycle() }
    }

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
