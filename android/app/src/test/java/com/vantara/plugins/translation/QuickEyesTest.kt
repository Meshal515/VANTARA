package com.vantara.plugins.translation

import com.vantara.plugins.translation.QuickEyes.Verdict.*
import org.junit.Assert.*
import org.junit.Test

/** ما لا يُوثق بقراءته على الجهاز يذهب مقصوصةً إلى Luna: لا يُسقط، ولا يُترجم تخمين. */
class QuickEyesTest {
    private fun judge(vararg t: Pair<String, Float>, bubble: Boolean = true) = QuickEyes.judge(t.map { OcrLine(Box(0, 0, it.first.length * 7, 10), it.first, it.second) }, false, bubble)

    @Test fun `clear english stays on the phone`() {
        for (t in listOf("SO WHAT NOW?", "YUTA.", "I'M 12 YEARS OLD", "GAHHH!!", "SHHH...", "THE 1ST ROUND OF THE MURIM", "Mr. McCoy came by.", "NO!", "I...")) assertEquals(t, ENGLISH, judge(t to .98f))
    }

    /** قراءات القارئ اللاتيني الفعلية لنص كوري (Pepper&Carrot والمصفوفة) وثقتها. */
    @Test fun `korean read as latin noise is never taken for english`() {
        for ((t, c) in listOf("H?" to .99f, "22H,H!" to .93f, "21 TT:" to .9f, "ZEU!" to .89f, "0171 0k?!! FOF?!!" to .81f, "07013 T..." to .82f, "H2 IHOH?" to .81f, "15 2 O" to .99f, "01" to .99f)) assertEquals(t, EYES, judge(t to c))
    }

    /** «当心!» قرأها اللاتيني «!» بثقة 0.999 لأنه يسكت عما لا يعرفه، فسقطت 40 فقاعة صينية من 152. */
    @Test fun `ink wider than what was read means something was not read`() {
        fun wide(t: String, w: Int) = QuickEyes.judge(listOf(OcrLine(Box(0, 0, w, 20), t, .999f)), false, true)
        assertEquals(EYES, wide("!", 70)); assertEquals(NOTHING, wide("!", 9)); assertEquals(NOTHING, wide("!!!", 40)); assertEquals(EYES, wide("…!", 140))
        assertEquals(EYES, wide("OK", 160)); assertEquals(ENGLISH, wide("OK", 34)); assertEquals(ENGLISH, wide("RUN!", 90))
    }

    @Test fun `doubtful english goes to luna, whole`() {
        assertEquals(EYES, judge("I TOLD YOU" to .95f, "NQT TQ" to .55f))
        assertEquals("a line nobody could read is not dropped", EYES, judge("I TOLD YOU" to .95f, "" to 0f))
        assertEquals(EYES, QuickEyes.judge(emptyList(), false, true))
    }

    @Test fun `lines that do not fill the text box are half a sentence`() {
        val box = Box(100, 100, 500, 200)
        assertTrue(QuickEyes.partial(listOf(Box(220, 110, 350, 190)), box)); assertTrue(QuickEyes.partial(listOf(Box(104, 104, 496, 140)), box)); assertTrue(QuickEyes.partial(emptyList(), box))
        assertFalse(QuickEyes.partial(listOf(Box(110, 108, 480, 145), Box(140, 155, 470, 192)), box))
    }

    @Test fun `punctuation and page numbers ask nobody`() {
        assertEquals(NOTHING, judge("!!!" to .9f)); assertEquals(NOTHING, judge("95" to .99f, bubble = false))
        assertEquals("a number inside a bubble is speech", EYES, judge("50%" to .99f))
        assertEquals(NOTHING, QuickEyes.judge(listOf(OcrLine(Box(0, 0, 9, 9), "000", .9f)), true, true))
    }

    /** مقاطع كورية: كل مقطع جزءان بينهما فراغ، ولبعضها ضلع بطول المقطع. */
    private fun block(m: ByteMask, x: Int, y: Int) { m.fillRect(x, y, x + 14, y + 9); m.fillRect(x, y + 12, x + 14, y + 24); if (x / 26 % 2 == 1 || y / 28 % 2 == 1) m.fillRect(x + 17, y, x + 20, y + 24) else m.fillRect(x + 14, y, x + 20, y + 9) }

    @Test fun `lines cover every letter part and never split a syllable`() {
        val m = ByteMask(300, 120); for (i in 0 until 6) { block(m, 20 + i * 26, 20); if (i < 4) block(m, 40 + i * 26, 62) }
        val l = QuickEyes.layout(m, 100, 200)!!
        assertFalse(l.vertical); assertEquals(24, l.glyph)
        assertEquals(listOf(Box(120, 220, 270, 244), Box(140, 262, 238, 286)), l.lines)
    }

    /** سطور مائلة 14 درجة: «YOU HAVEN'T GIVEN UP…» قُرئت «YOU HAVEN GIVENAVENT UP…» بثقة 0.95. */
    @Test fun `slanted lines that run into each other are not trusted`() {
        fun l(t: String, y: Int) = OcrLine(Box(0, y, t.length * 22, y + 50), t, .96f)
        assertEquals(EYES, QuickEyes.judge(listOf(l("YOU HAVEN", 0), l("GIVENAVENT", 28), l("UP FOR", 78)), false, true))
        assertEquals(ENGLISH, QuickEyes.judge(listOf(l("YOU HAVE", 0), l("GIVEN UP", 45), l("FOR GOOD", 100)), false, true))
    }

    @Test fun `slanted ink keeps its letter size so its crop stays readable`() {
        val m = ByteMask(300, 200); for (k in 0 until 3) for (i in 0 until 12) m.fillRect(20 + i * 20, 20 + k * 30 + i * 5, 32 + i * 20, 40 + k * 30 + i * 5)
        assertTrue(QuickEyes.layout(m, 0, 0, 20)!!.glyph <= 44)
    }

    /** سطر حروف كثيف بعرض [w]، وخطوط رفيعة تسيل منه إلى السطر الذي تحته. */
    private fun torn(m: ByteMask, y: Int, w: Int, drips: Int) { for (x in 20 until 20 + w step 26) m.fillRect(x, y, x + 18, y + 40); for (d in 0 until drips) m.fillRect(40 + d * 90, y + 40, 43 + d * 90, y + 60) }
    // «ONE THOUSAND CAVALRYMEN!» (المالك، 31 ديسمبر 2026): سطران يصلهما خيط، فكان الحرف يُحسب بضعف ارتفاعه وتصل صورته إلى Luna بـ12 بكسل
    @Test fun `two torn lines joined by a drip are two lines, and their picture keeps readable letters`() {
        val m = ByteMask(320, 140); torn(m, 10, 260, 2); torn(m, 70, 230, 1)
        val l = QuickEyes.layout(m, 0, 0, 120)!!
        assertEquals(2, l.lines.size); assertEquals(40, l.glyph)
        assertEquals(m.count(), l.lines.sumOf { b -> m.clipped(b.x1, b.y1, b.x2, b.y2).count() }) // لا حبر خارج سطره
        assertEquals(listOf(40, 40), l.rows(listOf(Box(20, 10, 280, 130))).map { it.h })
    }

    @Test fun `one line of tall thin letters is never cut in two`() {
        val m = ByteMask(420, 120) // EEEE: ثلاثة أضلاع وساق نحيلة بينها
        for (i in 0 until 6) { val x = 20 + i * 60; m.fillRect(x, 10, x + 7, 100); for (y in listOf(10, 51, 92)) m.fillRect(x, y, x + 44, y + 8) }
        assertEquals(1, QuickEyes.layout(m, 0, 0)!!.lines.size)
    }

    @Test fun `vertical text is columns, right to left`() {
        val m = ByteMask(120, 300); for (i in 0 until 7) { block(m, 70, 20 + i * 28); if (i < 5) block(m, 30, 20 + i * 28) }
        val l = QuickEyes.layout(m, 0, 0)!!
        assertTrue(l.vertical); assertEquals(20, l.glyph)
        assertEquals(listOf(70, 30), l.lines.map { it.x1 })
        // ارتفاع الحرف للخطّاط من الخانة لا من طول العمود، وإلا لم يدخل العربي الفقاعة أبدًا
        assertTrue(l.rows(emptyList()).all { it.h in 16..32 })
    }

    private fun region(id: String, w: Int, h: Int, crop: Boolean = true) = QuickRegion(id, Box(0, 0, w, h), "text_bubble", Box(0, 0, w, h), null, .9f, "speech", "", 0f, 0, 0, "pending", true, Box(0, 0, w, h), false,
        intArrayOf(255, 255, 255), intArrayOf(0, 0, 0), false, 24, listOf(OcrLine(Box(0, 0, w, h), "", 0f)), 0, "flat", MaskBlob.of(ByteMask(w, h).apply { fillRect(2, 2, w / 2, h - 2) }, 0, 0), null, null,
        crop = if (crop) RgbImage(w, h, ByteArray(w * h * 3) { 40 }) else null)

    @Test fun `one numbered sheet holds every crop once, apart, inside its size`() {
        val rs = (1..9).map { region("r$it", 180 + it * 30, 30 + it * 12) } + region("read", 50, 20, crop = false)
        val s = QuickEyes.sheet(rs)!!
        assertEquals((1..9).associateBy { "r$it" }, s.numbers)
        assertTrue(s.image.width <= 1024)
        assertEquals("a crop was cut or covered", rs.filter { it.crop != null }.sumOf { it.crop!!.width * it.crop!!.height }, (0 until s.image.width * s.image.height).count { s.image.data[it * 3].toInt() == 40 })
        assertNull(QuickEyes.sheet(listOf(region("read", 50, 20, crop = false))))
    }

    @Test fun `a credits page is capped at the largest crops`() {
        val s = QuickEyes.sheet((1..40).map { region("r$it", 60 + it, 20) })!!
        assertEquals(24, s.numbers.size); assertTrue("r40" in s.numbers); assertFalse("r1" in s.numbers)
    }

    @Test fun `json names the crop and carries no guessed text`() {
        val p = QuickPage("h", 500, 500, listOf(region("a", 100, 40), region("b", 100, 40, crop = false)), emptyList(), 0).json { byteArrayOf(1, 2, 3) }
        val a = p.getJSONArray("regions").getJSONObject(0)
        assertTrue(a.getBoolean("needsEyes")); assertEquals(1, a.getInt("crop")); assertEquals("", a.getString("source")); assertEquals("pending", a.getString("status")); assertEquals(36, a.getString("print").length)
        assertFalse(p.getJSONArray("regions").getJSONObject(1).has("needsEyes")); assertEquals("AQID", p.getJSONObject("sheet").getString("data")); assertFalse(p.getBoolean("textless"))
    }

    @Test fun `the print follows the shape, not the place or the size`() {
        fun ink(s: Int, dx: Int) = ByteMask(400, 200).apply { fillRect(dx, 10, dx + 10 * s, 10 + 4 * s); fillRect(dx + 14 * s, 10, dx + 18 * s, 10 + 12 * s); fillRect(dx, 10 + 8 * s, dx + 6 * s, 10 + 12 * s) }
        fun far(a: String, b: String) = a.indices.sumOf { Integer.bitCount(a[it].digitToInt(16) xor b[it].digitToInt(16)) }
        assertTrue(far(QuickEyes.print(ink(4, 5)), QuickEyes.print(ink(7, 90))) <= 6)
        assertTrue(far(QuickEyes.print(ink(4, 5)), QuickEyes.print(ByteMask(400, 200).apply { fillRect(5, 60, 90, 70); fillRect(40, 10, 50, 70) })) > 30)
    }

    private class Art(val w: Int, val h: Int) {
        val data = ByteArray(w * h * 3); fun put(x: Int, y: Int, c: Int) { if (x in 0 until w && y in 0 until h) for (k in 0..2) data[(y * w + x) * 3 + k] = (c shr (16 - 8 * k)).toByte() }
        fun fill(inside: (Int, Int) -> Boolean, c: Int) { for (y in 0 until h) for (x in 0 until w) if (inside(x, y)) put(x, y, c) }
        val img get() = RgbImage(w, h, data)
    }
    /** رسم داكن تقطعه فقاعة بيضاء عند آخر الصورة (أو أولها). [jag]: أسنان حدّها. */
    private fun half(top: Boolean, jag: Int = 0) = Art(600, 400).apply {
        fill({ x, y -> (x / 9 + y / 7) % 2 == 0 }, 0x304860)
        fill({ x, y -> val dx = (x - 300) / 200.0; val dy = (if (top) y + 30 else 430 - y) / 150.0; dx * dx + dy * dy < 1 - (if (jag > 0) (x / jag % 2) * 0.35 else 0.0) }, 0xffffff)
    }

    // صفحات المالك: قُصّت الفقاعة وكلامها كله في الصورة الأخرى، فكان نصفها الفارغ يُرسل إلى Luna فتكتب له جملة جارتها
    @Test fun `half a bubble with no ink inside is not text`() {
        val low = Box(110, 285, 490, 400); val high = Box(110, 0, 490, 115)
        assertTrue(QuickEyes.hollow(half(false).img, low, false)); assertTrue(QuickEyes.hollow(half(true).img, high, true))
        assertTrue("a spiky shout", QuickEyes.hollow(half(false, 24).img, Box(100, 250, 500, 400), false))
    }
    @Test fun `half a bubble holding any letter stays text`() {
        val a = half(false); a.fill({ x, y -> y in 350 until 380 && x in 240 until 360 && x / 8 % 3 == 0 }, 0x101010)
        assertFalse("a line inside", QuickEyes.hollow(a.img, Box(110, 285, 490, 400), false))
        val cut = half(false); cut.fill({ x, y -> y >= 385 && x in 240 until 360 && x / 8 % 3 == 0 }, 0x101010)
        assertFalse("letter tops on the very edge", QuickEyes.hollow(cut.img, Box(110, 285, 490, 400), false))
        val low = half(true); low.fill({ x, y -> y < 12 && x in 240 until 360 && x / 8 % 3 == 0 }, 0x101010)
        assertFalse("letter feet on the very edge", QuickEyes.hollow(low.img, Box(110, 0, 490, 115), true))
    }
    @Test fun `a page margin and a drawn effect are not half a bubble`() {
        val page = Art(600, 400).apply { fill({ _, _ -> true }, 0xffffff) }
        assertFalse(QuickEyes.hollow(page.img, Box(110, 300, 490, 400), false))
        val fx = Art(600, 400).apply { fill({ x, y -> (x / 9 + y / 7) % 2 == 0 }, 0x304860); fill({ x, y -> y > 250 && (x in 150 until 200 || x in 300 until 350 || x in 430 until 470) }, 0xffffff) }
        assertFalse(QuickEyes.hollow(fx.img, Box(150, 250, 470, 400), false))
    }
}
