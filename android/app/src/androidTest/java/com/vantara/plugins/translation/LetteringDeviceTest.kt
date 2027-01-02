package com.vantara.plugins.translation

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** إثبات التشكيل والرسم على أندرويد نفسه؛ التصريف وحده ليس دليلًا أن هذه الاختبارات جرت. */
@RunWith(AndroidJUnit4::class)
class LetteringDeviceTest {
    private val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
    private val catalog = FontCatalog(assets)
    private fun area(cx: Float, cy: Float, w: Int, h: Int) = TextArea(cx, cy, (cy - h / 2).toInt(), 4, IntArray(h / 4) { k -> val t = Math.abs((k + 0.5) / (h / 4) * 2 - 1); (w / 2 * Math.sqrt(1 - t * t)).toInt() })
    private fun letters(mood: String?, pack: String, emphasis: List<String> = emptyList(), paper: Int = 0xffffff, fill: Int = 0x111111) =
        Letters(BubbleStyle("speech", 42f, fill, null, null, 0f, 0f, 700, paper, true, area(300f, 200f, 500, 320)), Tone(mood, emphasis), pack, 1080)

    @Test fun everyPackagedFaceOpensWithArabicGlyphs() {
        for (id in catalog.faces.keys) {
            val paint = Paint().apply { typeface = catalog.typeface(id); textSize = 40f }
            for (c in "ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأؤإئاةى،؟") assertTrue("$id missing $c", paint.hasGlyph(c.toString()))
        }
    }

    /** الحبر المرسوم فعلًا، بكل حزمة ونبرة، بنص عادي وبنص مشكول: داخل ما قاله المنضّد، وداخل ورق الفقاعة وهامش أمانها. */
    @Test fun everyMoodOfEveryPackIsDrawnInsideItsBubble() {
        val moods = listOf(null, "calm", "tender", "playful", "broken", "angry", "rage", "vow", "menace", "shout", "scream", "whisper", "inhuman", "system", "epic", "lord", "memory")
        for (text in listOf("لا يمكنني السماح لكم بالمجيء معي هذه المرة.", "أُقسِمُ أنّي سأُحطِّمُ كلَّ ما تُحبُّه يا هذا!")) for (pack in catalog.packs.keys) for (mood in moods) for (kind in listOf("speech", "thought")) for (pulled in 1..2) {
            val given = letters(mood, pack, listOf(text.split(" ")[pulled])); val l = Letters(given.style, Tone(mood, given.tone.emphasis, kind = kind), pack, given.pageWidth); val name = "$pack $mood $kind $pulled ${text.take(6)}"
            val fit = catalog.fit(l, text); assertNotNull(name, fit)
            val bmp = Bitmap.createBitmap(600, 400, Bitmap.Config.ARGB_8888); catalog.draw(Canvas(bmp), fit!!, false); val px = IntArray(600 * 400); bmp.getPixels(px, 0, 600, 0, 0, 600, 400); bmp.recycle()
            // الظل والضبابية الخفيفان داخل هامش المستدعي (نصف الحجم)، والحرف نفسه داخل عُشره
            val wide = (fit.size / 2).toInt(); val pad = (fit.size * 0.10).toInt() + 2; val a = l.style.area; var seen = 0
            for (i in px.indices) if (px[i] ushr 24 > 40) assertTrue("$name veil ${i % 600},${i / 600}", i % 600 in fit.bounds.x1 - wide..fit.bounds.x2 + wide && i / 600 in fit.bounds.y1 - wide..fit.bounds.y2 + wide)
            for (i in px.indices) if (px[i] ushr 24 > 100) { val x = i % 600; val y = i / 600; seen++
                assertTrue("$name box $x,$y ${fit.bounds}", x in fit.bounds.x1 - pad..fit.bounds.x2 + pad && y in fit.bounds.y1 - pad..fit.bounds.y2 + pad)
                val row = Math.floorDiv(y - a.top, a.step).coerceIn(0, a.half.size - 1); assertTrue("$name bubble $x,$y", y in a.top - pad..a.bottom + pad && Math.abs(x - a.cx) <= a.half[row] + pad + 2) }
            assertTrue(name, seen > 400)
        }
    }

    @Test fun theDrawnLineIsAsWideAsTheTypesetterSaid() {
        for (pack in catalog.packs.keys) {
            val fit = catalog.fit(letters("calm", pack), "لا يمكنني السماح لكم بالمجيء معي هذه المرة.")!!
            for (line in fit.plan!!.lines) { val p = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG).apply { typeface = catalog.typeface(line.face); textSize = line.size.toFloat() }
                assertEquals("$pack ${line.text}", line.width, p.measureText(line.text).toDouble(), line.width * 0.02 + 1) }
        }
    }

    /**
     * «[I HEARD ABOUT YOUR SITUATION. LET'S MEET AND TALK.]» (المالك، 2 يناير 2027): أبيض بحد سماوي على لوحة سماوية مائلة. كان يُكتب
     * رماديًا غامقًا أفقيًا بضعف حجمه. يُقاس هنا من بكسلات رسمها أندرويد، ثم يُنظر إلى العربي المرسوم نفسه: لونه وميله ومكانه.
     */
    @Test fun aTiltedBrightPanelIsLetteredInItsOwnColourAndTilt() {
        val panel = Bitmap.createBitmap(900, 620, Bitmap.Config.ARGB_8888); val c = Canvas(panel); c.drawColor(0xFFA9EEFD.toInt())
        val lines = listOf("I HEARD ABOUT", "YOUR SITUATION", "MEET AND TALK"); c.rotate(-18f, 450f, 310f)
        fun write(on: Canvas, edge: Boolean) = lines.forEachIndexed { k, t -> on.drawText(t, 450f, 230f + k * 92f, Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 76f; textAlign = Paint.Align.CENTER; typeface = android.graphics.Typeface.DEFAULT_BOLD
            color = if (edge) 0xFF1F8AA3.toInt() else -1; if (edge) { style = Paint.Style.STROKE; strokeWidth = 14f } }) }
        write(c, true); write(c, false)
        val px = IntArray(900 * 620); panel.getPixels(px, 0, 900, 0, 0, 900, 620); panel.recycle()
        val data = ByteArray(px.size * 3); val ink = ByteMask(900, 620)
        for (i in px.indices) { val r = px[i] shr 16 and 255; val g = px[i] shr 8 and 255; val b = px[i] and 255; data[i * 3] = r.toByte(); data[i * 3 + 1] = g.toByte(); data[i * 3 + 2] = b.toByte(); if (r > 215 || r < 120) ink.data[i] = 1 }
        val img = RgbImage(900, 620, data); val b = ink.bounds()!!; val box = Box(b[0], b[1], b[2], b[3])
        val style = PageLettering.styles(img, listOf(PageLettering.Item("a", "speech", "I HEARD ABOUT YOUR SITUATION MEET AND TALK", box, listOf(box), LetterStyleProbe.of(img, ink, 0, 0, listOf(box))))).values.first()
        assertEquals("tilt", -18f, style.rotate, 2.5f); assertEquals("white stays white", LetterStyleProbe.WHITE, style.fill); assertNotNull("its outline", style.stroke)
        val fit = catalog.fit(Letters(style, Tone("system"), "battle", 900), "سمعتُ بما تمرّ به. لنتقابل ونتحدث."); assertNotNull(fit)
        val out = Bitmap.createBitmap(900, 620, Bitmap.Config.ARGB_8888); // كما يرسمها Pipeline: سطوع الحبر من لون الخطة نفسها
        catalog.draw(Canvas(out), fit!!, FontCatalog.isLight(fit.plan!!.fill)); out.getPixels(px, 0, 900, 0, 0, 900, 620); out.recycle()
        val drawn = ByteMask(900, 620); var white = 0; var dark = 0
        for (i in px.indices) if (px[i] ushr 24 > 200) { if (px[i] and 0xFFFFFF == 0xFFFFFF) { white++; drawn.data[i] = 1 } else if ((px[i] shr 16 and 255) < 70 && (px[i] and 255) < 90) dark++ }
        assertTrue("white letters were drawn: $white", white > 4000); assertTrue("no grey body: $dark of $white", dark * 4 < white)
        val at = drawn.bounds()!!; assertTrue("inside the English block", at[0] >= b[0] - 20 && at[2] <= b[2] + 20 && at[1] >= b[1] - 20 && at[3] <= b[3] + 20)
        // العربي نفسه يصعد كما يصعد الأصل: يمينه أعلى من يساره بمقدار الميل
        fun middle(from: Int, to: Int): Double { var sum = 0.0; var n = 0; for (y in 0 until 620) for (x in from until to) if (drawn[x, y].toInt() != 0) { sum += y; n++ }; return sum / maxOf(1, n) }
        val third = (at[2] - at[0]) / 3; assertTrue("it climbs to the right", middle(at[0], at[0] + third) - middle(at[2] - third, at[2]) > third * 2 * 0.15)
    }
}
