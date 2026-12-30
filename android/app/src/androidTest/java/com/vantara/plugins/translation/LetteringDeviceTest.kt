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
}
