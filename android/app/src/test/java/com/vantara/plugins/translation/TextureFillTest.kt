package com.vantara.plugins.translation

import org.junit.Assert.*
import org.junit.Test

/** التبييض يزيل الكلام وحده: ما تحته يكمل كما رُسم. الصور مرسومة بالكود، وكل حالة من صفحة حقيقية فشلت. */
class TextureFillTest {
    private class Art(val w: Int, val h: Int, paint: (Int, Int) -> Int) {
        val data = ByteArray(w * h * 3).also { d -> for (y in 0 until h) for (x in 0 until w) { val c = paint(x, y); for (k in 0..2) d[(y * w + x) * 3 + k] = (c shr (16 - 8 * k)).toByte() } }
        val ink = ByteMask(w, h)
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, c: Int, letter: Boolean = false) { for (y in maxOf(0, y0) until minOf(h, y1)) for (x in maxOf(0, x0) until minOf(w, x1)) { for (k in 0..2) data[(y * w + x) * 3 + k] = (c shr (16 - 8 * k)).toByte(); if (letter) ink[x, y] = 1 } }
        /** سطر حروف بحدّ حولها. */
        fun line(x: Int, y: Int, n: Int, cap: Int, color: Int, rim: Int = 0, edge: Int = 0) { for (i in 0 until n) { val a = x + i * cap * 2 / 3; rect(a - rim, y - rim, a + cap / 3 + rim, y + cap + rim, edge) }; for (i in 0 until n) { val a = x + i * cap * 2 / 3; rect(a, y, a + cap / 3, y + cap, color, true) } }
        val img get() = RgbImage(w, h, data.copyOf())
    }
    private fun region(a: Art, box: Box, bubble: Bubble? = null, id: String = "r", ink: ByteMask = a.ink) = Region(id, box, .9f, "free", bubble, null, ink, ink.count(), false).apply { source = "HELLO THERE"; status = "translated" }
    private fun gray(img: RgbImage, x: Int, y: Int) = img.r(x, y)
    private val dots = { x: Int, y: Int -> if ((x % 6 - 3) * (x % 6 - 3) + (y % 6 - 3) * (y % 6 - 3) <= 2) 0x707070 else 0xffffff }

    // «A FEINT--!!»: تنقيط شاشي، والحروف بحدّ أبيض. كانت تبقى مكانها بقعة بيضاء
    @Test fun `screentone continues dot for dot where the words were`() {
        val clean = Art(420, 300, dots).img; val a = Art(420, 300, dots); a.line(110, 110, 9, 30, 0x000000, 5, 0xffffff); a.line(130, 160, 7, 30, 0x000000, 5, 0xffffff)
        val img = a.img; val r = region(a, Box(105, 105, 300, 195)); Cleaner.planErase(img, r, null)
        assertFalse("no model is needed for a pattern", Cleaner.needsInpaint(listOf(r))); Cleaner.applyErase(img, listOf(r), null)
        var wrong = 0; for (y in 90 until 210) for (x in 90 until 320) if (Math.abs(gray(img, x, y) - gray(clean, x, y)) > 40) wrong++
        assertTrue("$wrong pixels differ from the art", wrong < 230 * 120 * 0.01)
    }

    // «THEY'LL PAY FOR THIS.»: كلام بهالة فوق دم على سواد. التدرّج كان يغبّش حوافه والنسخ يلصق مربعات، والترميم أكمله (المالك، 2 يناير 2027)
    private val splash = { x: Int, y: Int -> val d = kotlin.math.hypot(x - 150.0, (y - 130.0) * 1.4) + 9 * kotlin.math.sin(x / 7.0) * kotlin.math.cos(y / 5.0); if (d < 62) 0x8a0800 else if (d < 70) 0x480400 else 0x000000 }
    private fun glowing(paint: (Int, Int) -> Int, missing: Int = -1): Pair<Art, ByteMask> {
        val a = Art(520, 260, paint); val seen = ByteMask(520, 260)
        for (k in 0 until 13) { val x0 = 60 + k * 30; for (y in -12 until 62) for (x in -12 until 22) { val d = kotlin.math.hypot(maxOf(-x, x - 9, 0).toDouble(), maxOf(-y, y - 49, 0).toDouble()); val px = x0 + x; val py = 100 + y; if (px !in 0 until 520) continue; val i = (py * 520 + px) * 3
            if (d == 0.0) { for (q in 0..2) a.data[i + q] = -1; if (k != missing) seen[px, py] = 1 } else if (d < 12) { val v = (a.data[i].toInt() and 255); a.data[i] = maxOf(v, v + (0x58 * (1 - d / 12) * (255 - v) / 255).toInt()).coerceAtMost(255).toByte() } } }
        return a to seen
    }
    @Test fun `glowing words over a splash on black go to the repair model, and a smooth ground does not`() {
        val (a, seen) = glowing(splash); val r = region(a, Box(55, 95, 440, 155), ink = seen); Cleaner.planErase(a.img, r, null); assertEquals("lama", r.cleanMode); assertTrue(Cleaner.needsInpaint(listOf(r)))
        val (b, ink) = glowing({ _, y -> (0x30 + y / 6) shl 16 }); val plain = region(b, Box(55, 95, 440, 155), ink = ink); Cleaner.planErase(b.img, plain, null); assertFalse("a gradient needs no model", Cleaner.needsInpaint(listOf(plain)))
    }
    @Test fun `the whole halo goes with its letters and no cloud stays where they were`() {
        val (a, seen) = glowing(splash); val r = region(a, Box(55, 95, 440, 155), ink = seen); Cleaner.planErase(a.img, r, null)
        for (x in 300 until 430) for (y in listOf(91, 92, 158, 159)) { val lit = a.img.r(x, y) > 20; if (lit) assertTrue("light left at $x,$y: ${a.img.r(x, y)}", r.eraseMask!![x, y].toInt() != 0) }
        for (x in 300 until 430) for (y in listOf(40, 215)) assertEquals("the art away from the words is not touched", 0, r.eraseMask!![x, y].toInt())
    }
    // «THE NINTH CIRCLE: DEMIGOD»: «THE» سقطت من قناع الكاشف فبقيت إنجليزية تحت العربي
    @Test fun `a letter the detector missed inside the line is erased with it`() {
        val (a, seen) = glowing(splash, missing = 1); val r = region(a, Box(55, 95, 440, 155), ink = seen); Cleaner.planErase(a.img, r, null)
        for (y in 100 until 150) for (x in 90 until 100) assertTrue("still English at $x,$y", r.eraseMask!![x, y].toInt() != 0)
    }

    // «A GRAND MAGE.»: كلام غامق فوق زخرفة بيضاء. الكاشف أخذ خطوط الزخرفة وترك أسفل الحروف، فبقيت قطعها تحت العربي
    private fun ornament(words: Boolean) = Art(560, 260) { x, y -> if ((x + y) % 70 < 7 || (x - y + 560) % 90 < 7) 0xf0e0e0 else 0xa06060 }.also { a -> if (words) for (k in 0 until 9) { a.rect(60 + k * 46 - 5, 95, 60 + k * 46 + 33, 161, 0xffe8e8); a.rect(60 + k * 46, 100, 60 + k * 46 + 28, 156, 0x300000); a.rect(60 + k * 46 + 9, 112, 60 + k * 46 + 19, 144, 0xa06060) } }
    @Test fun `letters the detector took by halves over an ornament go whole`() {
        val a = ornament(true); val seen = ByteMask(560, 260)
        for (y in 90 until 168) for (x in 50 until 480) { val c = a.img.r(x, y); val g = a.img.g(x, y); if (g > 200 || c < 0x60 && y < 128) seen[x, y] = 1 }
        val img = a.img; val r = region(a, Box(52, 90, 472, 166), ink = seen); Cleaner.planErase(img, r, null); assertEquals("lama", r.cleanMode)
        var left = 0; for (y in 0 until 260) for (x in 0 until 560) if (img.r(x, y) < 0x60 && r.eraseMask!![x, y].toInt() == 0) left++
        assertEquals("letter pixels still on the page", 0, left)
    }
    // «STOP IT!»: كلام مائل، وعلامته الأخيرة فاتت الكاشف فبقيت «!» وحدها على الرسم
    @Test fun `the last mark of a tilted shout goes with its word`() {
        val a = ornament(false); val seen = ByteMask(560, 260); fun top(k: Int) = 60 + k * 8
        for (k in 0 until 8) { val x = 60 + k * 46; a.rect(x - 4, top(k) - 4, x + 26, top(k) + 54, 0x901010); a.rect(x, top(k), x + 22, top(k) + 50, 0xffffff); if (k < 7) for (y in top(k) until top(k) + 50) for (i in x until x + 22) seen[i, y] = 1 }
        val img = a.img; val r = region(a, Box(50, 50, 420, 180), ink = seen); Cleaner.planErase(img, r, null)
        for (y in top(7) until top(7) + 50) for (x in 382 until 404) assertTrue("the mark stays at $x,$y", r.eraseMask!![x, y].toInt() != 0)
    }
    // «BAM» فوق تنقيط: نقاط الشاشة على سطر الحروف حُسبت نقاطًا وفواصل، فمُسح الرسم حولها
    @Test fun `screentone on the row of the letters is not their punctuation`() {
        val a = Art(420, 220) { x, y -> if (x % 9 < 4 && y % 9 < 4) 0x101010 else 0xffffff }; val seen = ByteMask(420, 220)
        for (k in 0 until 5) { val x = 60 + k * 34; a.rect(x - 6, 84, x + 28, 146, 0xffffff); a.rect(x, 90, x + 22, 140, 0x000000); if (k < 4) for (y in 90 until 140) for (i in x until x + 22) seen[i, y] = 1 }
        val img = a.img; val r = region(a, Box(50, 80, 400, 150), ink = seen); Cleaner.planErase(img, r, null); var dots = 0
        for (y in 90 until 140) for (x in 270 until 395) if (img.r(x, y) < 60 && r.eraseMask!![x, y].toInt() != 0) dots++
        assertEquals("the drawing beside the words is erased", 0, dots)
    }
    @Test fun `a drawing with dark strokes of every size is not taken for letters`() {
        val a = ornament(false); val bars = intArrayOf(20, 46, 31, 70, 25, 58); for (k in bars.indices) a.rect(300 + k * 30, 170 - bars[k], 312 + k * 30, 170 + bars[k] / 3, 0x200000)
        val seen = ByteMask(560, 260); for (k in 0 until 5) { a.rect(60 + k * 40, 100, 60 + k * 40 + 22, 150, 0x300000); for (y in 100 until 150) for (x in 60 + k * 40 until 82 + k * 40) seen[x, y] = 1 }
        val img = a.img; val r = region(a, Box(52, 90, 500, 200), ink = seen); Cleaner.planErase(img, r, null)
        var taken = 0; for (k in bars.indices) for (y in 170 - bars[k] until 170 + bars[k] / 3) for (x in 300 + k * 30 until 312 + k * 30) if (r.eraseMask!![x, y].toInt() != 0) taken++
        assertEquals("the drawing beside the words is erased", 0, taken)
    }

    // «BY USING HIS LEFT LEG»: حدّ أبيض عريض حول حروف سوداء على سواد. كان يبقى منه نقاط بيضاء
    @Test fun `a wide white outline over black goes with its letters`() {
        val a = Art(420, 260) { _, _ -> 0x000000 }; for (k in 0..2) a.line(100, 70 + k * 34, 11, 21, 0x000000, 8, 0xffffff)
        val img = a.img; val r = region(a, Box(95, 65, 275, 165)); Cleaner.planErase(img, r, null); Cleaner.applyErase(img, listOf(r), null)
        for (y in 0 until 260) for (x in 0 until 420) assertTrue("white left at $x,$y: ${gray(img, x, y)}", gray(img, x, y) < 24)
    }

    // «I GUESS IT'S TIME»: بياض اللوحة بين الكلام وإطارها ليس حدًّا للحروف. كان القناع يأخذه كله فيُملأ خيالًا
    @Test fun `the white of the page beside the words is not their outline`() {
        val a = Art(420, 260) { x, _ -> if (x in 300 until 304) 0x000000 else 0xffffff }; a.line(60, 90, 7, 42, 0x101010)
        val mask = LetterMask.of(a.img, a.ink, 42); var far = 0
        for (y in 0 until 260) for (x in 0 until 420) if (mask[x, y].toInt() != 0) { assertTrue("the panel border is safe", x < 299); if (y < 76 || y > 146) far++ }
        assertEquals(0, far)
    }

    // «IS A MAGNIFICENT LIAR»: حرف بطول لوحة. القياس بنسبة من طوله كان يمسح نصف الصفحة
    @Test fun `a giant title is erased as tightly as a small one`() {
        val a = Art(900, 500) { x, y -> if ((x / 11 + y / 13) % 2 == 0) 0x505050 else 0xb0b0b0 }; a.line(80, 120, 5, 210, 0x000000)
        val b = LetterMask.of(a.img, a.ink, 210).bounds()!!; val i = a.ink.bounds()!!
        assertTrue("${b.toList()} around ${i.toList()}", b[0] >= i[0] - 26 && b[1] >= i[1] - 26 && b[2] <= i[2] + 26 && b[3] <= i[3] + 26)
    }

    // «I AM NOW LIVING AS…»: الكلام يعبر شبكة نافذة، و«فقاعته» مربع واحد منها. كان يُمسح نصفه ويبقى نصفه
    @Test fun `words crossing a grid are erased whole though their paper is one square of it`() {
        val grid = { x: Int, y: Int -> if (x % 120 < 3 || y % 110 < 3) 0x202020 else 0xffffff }; val a = Art(480, 360, grid); a.line(70, 90, 16, 30, 0x000000); a.line(90, 140, 13, 30, 0x000000)
        val one = ByteMask(480, 360).apply { fillRect(123, 113, 240, 220) }; val img = a.img; val r = region(a, Box(65, 85, 400, 175), Bubble(Box(123, 113, 240, 220), .9f, one))
        Cleaner.planErase(img, r, null); val m = r.eraseMask!!
        for (i in a.ink.data.indices) if (a.ink.data[i].toInt() != 0) assertTrue("letter pixel kept at ${i % 480},${i / 480}", m.data[i].toInt() != 0)
    }

    // «OF COURSE.» و«DID YOU HIT YOUR HEAD»: فقاعتان ملتصقتان ورقهما واحد. مسح الأولى أخذ كلام الثانية فرجعت إنجليزية
    @Test fun `erasing one of two joined bubbles leaves the other's words alone`() {
        val a = Art(420, 220) { _, _ -> 0xffffff }; val left = Art(420, 220) { _, _ -> 0xffffff }; val right = Art(420, 220) { _, _ -> 0xffffff }
        for (p in listOf(a, left)) { p.line(40, 80, 9, 24, 0); p.line(40, 112, 9, 24, 0) }; for (p in listOf(a, right)) p.line(212, 95, 8, 24, 0)
        val paper = ByteMask(420, 220).apply { fillRect(2, 2, 418, 218) }; fun bubble() = Bubble(Box(2, 2, 418, 218), .9f, paper.copy())
        val one = region(a, Box(36, 76, 184, 140), bubble(), "a", left.ink); val two = region(a, Box(208, 91, 342, 123), bubble(), "b", right.ink); val img = a.img
        Cleaner.planErase(img, two, listOf(one)); for (i in left.ink.data.indices) if (left.ink.data[i].toInt() != 0) assertEquals("its neighbour's letter", 0, two.eraseMask!!.data[i].toInt())
        Cleaner.planErase(img, one, listOf(two)); val stats = Cleaner.applyErase(img, listOf(two, one), null)
        assertEquals(0, stats.noOpRegions); assertEquals(listOf("translated", "translated"), listOf(one.status, two.status)); for (i in img.data.indices) assertEquals(255, img.data[i].toInt() and 255)
    }

    // حرف يلامس إطار فقاعته: كان آخر السطر يبقى («*block»)
    @Test fun `a letter on the very border of its bubble goes too`() {
        val a = Art(300, 160) { _, y -> if (y in 100..102) 0x202020 else 0xffffff }; a.line(60, 72, 10, 27, 0)
        val paper = ByteMask(300, 160).apply { fillRect(4, 4, 296, 99) }; val img = a.img; val r = region(a, Box(56, 68, 250, 99), Bubble(Box(4, 4, 296, 99), .9f, paper)); Cleaner.planErase(img, r, null); Cleaner.applyErase(img, listOf(r), null)
        for (y in 60 until 99) for (x in 50 until 260) assertTrue("ink left at $x,$y", gray(img, x, y) > 230); for (x in 0 until 300) assertTrue("the border stays at $x", gray(img, x, 101) < 60)
    }

    /** شعر أو وجه لا مثيل له قربه: لا يُملأ سهله وحده، فيبقى كله للترميم. */
    @Test fun `art with nothing like it nearby is left whole to the model`() {
        val rnd = java.util.Random(7); val noise = IntArray(420 * 260) { val v = rnd.nextInt(256); (v shl 16) or (v shl 8) or v }; val a = Art(420, 260) { x, y -> if (x < 200) 0xffffff else noise[y / 3 * 420 + x / 3] }; a.line(120, 110, 9, 30, 0)
        val img = a.img; val r = region(a, Box(115, 105, 300, 145)); Cleaner.planErase(img, r, null); assertEquals("lama", r.cleanMode); assertTrue(Cleaner.needsInpaint(listOf(r)))
    }

    // «SO THIS IS THE POWER»: حروف بيضاء حدّها أسود التحم بجسم رجل أسود. صار الجسم هو «الحبر» فانمسح
    @Test fun `light letters swallowed by a dark figure are found inside it, and the figure stays`() {
        val a = Art(460, 420) { x, y -> if (x in 150 until 300 && y in 20 until 400) 0x101010 else 0xf4f4f4 }
        val white = ByteMask(460, 420); for (k in 0..2) for (i in 0 until 12) { val x = 90 + i * 24; val y = 130 + k * 54; a.rect(x - 6, y - 6, x + 20, y + 40, 0x080808); a.ink.fillRect(x - 6, y - 6, x + 20, y + 40); white.fillRect(x, y, x + 13, y + 34) }
        for (k in 0..2) for (i in 0 until 12) { val x = 90 + i * 24; val y = 130 + k * 54; a.rect(x, y, x + 13, y + 34, 0xffffff) }
        a.ink.fillRect(150, 20, 300, 400); for (i in white.data.indices) if (white.data[i].toInt() != 0) a.ink.data[i] = 0
        val found = LetterMask.only(a.ink, 60); assertEquals(34, found.height); assertArrayEquals(white.data, found.mask.data)
        val mask = LetterMask.of(a.img, found.mask, found.height); assertEquals("his body", 0, mask[220, 60].toInt()); assertEquals(0, mask[220, 370].toInt()); assertEquals("the outline goes", 1, mask[86, 140].toInt())
    }

    // «IT'S TOO LATE»: مساحة بيضاء سادة داخل لوحة التحمت بالحروف البيضاء
    @Test fun `a solid block stuck to the letters is not one of them`() {
        val a = Art(420, 260) { _, _ -> 0x808080 }; a.line(40, 60, 9, 36, 0xffffff); val letters = a.ink.copy(); a.ink.fillRect(200, 100, 290, 180); a.ink.fillRect(210, 90, 216, 102)
        val out = LetterMask.only(a.ink, 36).mask; for (i in letters.data.indices) if (letters.data[i].toInt() != 0) assertEquals("letter ${i % 420},${i / 420}", 1, out.data[i].toInt()); assertEquals(0, out[245, 140].toInt())
        val bold = Art(420, 260) { _, _ -> 0xffffff }; bold.line(40, 60, 9, 36, 0); assertSame("plain words are left as they are", bold.ink, LetterMask.only(bold.ink, 36).mask)
    }

    // «DOING HERE?!»: إطار لوحة يمر تحت السطر. كان يذوب تدرّجًا فينقطع الإطار
    @Test fun `a panel border under the words runs on through them`() {
        val art = { _: Int, y: Int -> if (y in 120 until 124) 0x000000 else if (y < 120) 0xffffff else 0xd8ecec }; val clean = Art(460, 260, art).img; val a = Art(460, 260, art); a.line(120, 104, 9, 30, 0x101010)
        val img = a.img; val r = region(a, Box(115, 100, 300, 138)); Cleaner.planErase(img, r, null); assertFalse(Cleaner.needsInpaint(listOf(r))); Cleaner.applyErase(img, listOf(r), null)
        for (y in 90 until 150) for (x in 100 until 320) assertTrue("$x,$y: ${gray(img, x, y)} for ${gray(clean, x, y)}", Math.abs(gray(img, x, y) - gray(clean, x, y)) <= 12)
    }

    // نقاط التنقيط بين الحروف عُدّت حروفًا: «طول الحرف» خمسة بكسلات، والقناع أضيق من الحدّ الأبيض، فبقي الحدّ وفسد ما تحته
    @Test fun `screentone dots between the letters are not letters`() {
        val a = Art(460, 300, dots); a.line(90, 90, 11, 40, 0x000000, 7, 0xffffff); a.line(110, 160, 10, 40, 0x000000, 7, 0xffffff); val letters = a.ink.copy(); val clean = Art(460, 300, dots).img
        for (y in 92 until 200 step 6) for (x in 84 until 400 step 6) if (gray(a.img, x + 3, y + 1) < 200 && a.ink[x + 3, y + 1].toInt() == 0) a.ink.fillRect(x + 2, y, x + 5, y + 3)
        val found = LetterMask.only(a.ink, 5); assertEquals(40, found.height); assertArrayEquals(letters.data, found.mask.data)
        val img = a.img; val r = region(a, Box(84, 84, 400, 206)); Cleaner.planErase(img, r, null); assertFalse(Cleaner.needsInpaint(listOf(r))); Cleaner.applyErase(img, listOf(r), null)
        var wrong = 0; for (y in 70 until 220) for (x in 70 until 410) if (Math.abs(gray(img, x, y) - gray(clean, x, y)) > 40) wrong++; assertTrue("$wrong", wrong < 340 * 150 * 0.01)
    }

    // «上门维修»: لصقة مائلة على جدار. ورقها لون ما يلاصق الحروف، فحُسب حدًّا لها ومُسحت كلها مع كلامها
    @Test fun `a tilted label keeps its paper and its edges when its words go`() {
        // بُعد النقطة عن حافة اللصقة: موجب داخلها
        fun inside(x: Int, y: Int): Float { val c = Math.cos(.35).toFloat(); val s = Math.sin(.35).toFloat(); val u = (x - 210) * c - (y - 150) * s; val v = (x - 210) * s + (y - 150) * c; return minOf(115 - Math.abs(u), 52 - Math.abs(v)) }
        val wall = { x: Int, y: Int -> val n = 0x50 + (x * 7 + y * 13) % 23; (n shl 16) or ((n + 12) shl 8) or (n + 30) }
        val a = Art(420, 300) { x, y -> val d = inside(x, y); if (d > 2) 0xc8c0a8 else if (d > 0) 0x38342c else wall(x, y) }; val clean = a.img
        for (k in -4..4) { val x = 205 + k * 18; val y = 148 - k * 7; a.rect(x, y - 9, x + 5, y + 9, 0x2a2622, true); a.rect(x - 4, y - 2, x + 9, y + 2, 0x2a2622, true) }
        val img = a.img; val r = region(a, Box(125, 105, 300, 195)); Cleaner.planErase(img, r, null); val m = r.eraseMask!!
        for (y in 0 until 300) for (x in 0 until 420) if (inside(x, y) < 3) assertEquals("the label's edge at $x,$y", 0, m[x, y].toInt())
        Cleaner.applyErase(img, listOf(r), null)
        var wrong = 0; for (y in 0 until 300) for (x in 0 until 420) if (Math.abs(gray(img, x, y) - gray(clean, x, y)) > 24) wrong++
        assertTrue("$wrong pixels of the label differ", wrong < 60)
    }

    // «IS A RARELY SEEN GENIUS!»: توهّج يذوب حول الحروف يذهب معها، فلا تبقى هالة ترسم مكان السطر
    @Test fun `a glow that fades around the words goes with them`() {
        val a = Art(460, 220) { _, _ -> 0x404040 }; a.line(90, 90, 12, 28, 0x202020); val near = Array(13) { a.ink.dilate(maxOf(1, it)) }
        for (y in 0 until 220) for (x in 0 until 460) if (a.ink[x, y].toInt() == 0) { val d = (1..12).firstOrNull { near[it][x, y].toInt() != 0 } ?: continue; val v = 0x40 + (13 - d) * 13; a.rect(x, y, x + 1, y + 1, v * 0x10101) }
        val img = a.img; val r = region(a, Box(85, 85, 320, 125)); Cleaner.planErase(img, r, null); Cleaner.applyErase(img, listOf(r), null)
        var left = 0; for (y in 0 until 220) for (x in 0 until 460) if (Math.abs(gray(img, x, y) - 0x40) > 24) left++
        assertTrue("$left pixels of the glow are left", left < 40)
    }

    // «I GUESS IT'S TIME TO DELIVER GIFTS»: نصف السطر فوق شعر ونصفه فوق بياض الصفحة، وحدّه أبيض. كان الحدّ يبقى بقعًا بيضاء على الشعر
    @Test fun `a white outline over hair goes even when most of the line lies on the white page`() {
        for (edge in listOf(90, 110, 130)) for (rim in listOf(5, 6)) for (gh in listOf(30, 60)) {
            val a = Art(420, 260) { x, y -> if (x < edge) { if ((x * 3 + y) % 17 < 9) 0xa03070 else 0x702050 } else 0xffffff }; for (k in 0..2) a.line(60, 70 + k * 44, 15, 30, 0x101010, rim, 0xffffff); val img = a.img
            val mask = LetterMask.of(img, a.ink, gh); var left = 0; var page = 0
            for (y in 0 until 260) for (x in 0 until edge - 4) if (gray(img, x, y) > 240 && mask[x, y].toInt() == 0) left++
            for (y in 0 until 260) for (x in edge + 20 until 420) if (mask[x, y].toInt() != 0 && (y < 54 || y > 204)) page++
            assertEquals("outline left on the hair: hair to $edge, outline $rim wide, height read as $gh", 0, left); assertEquals("the white page is not an outline", 0, page)
        }
    }

    // «THERE WAS ONCE A FROG IN THE DEPTH OF THE WELL»: توهّج بين الحروف أعطى الغطاء لونه، فرُسمت لطخة صفراء مكان الكلام
    @Test fun `a cover coloured by the glow between the letters is not trusted`() {
        val a = Art(460, 220) { x, y -> if ((x + y) % 40 < 2) 0x202226 else 0x303438 }; a.line(90, 90, 14, 20, 0x181818); val near = Array(8) { a.ink.dilate(maxOf(1, it)) }
        for (y in 0 until 220) for (x in 0 until 460) if (a.ink[x, y].toInt() == 0 && near[7][x, y].toInt() != 0) a.rect(x, y, x + 1, y + 1, 0xb8ba99)
        val r = region(a, Box(85, 85, 290, 115)); r.veil = Veil(RgbImage(2, 2, ByteArray(12) { intArrayOf(0xb8, 0xba, 0x99)[it % 3].toByte() }), Box(85, 85, 290, 115)); r.veilRim = 3
        val img = a.img; Cleaner.planErase(img, r, null); assertNotEquals("veil", r.cleanMode)
        var outside = 0; for (y in 0 until 220) for (x in 0 until 460) if (gray(img, x, y) > 0x90 && r.eraseMask!![x, y].toInt() == 0) outside++
        assertEquals("the whole glow is erased", 0, outside)
    }
}
