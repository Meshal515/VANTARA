package com.vantara.plugins.translation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.hypot

/** أسلوب الأصل يُقاس من بكسلاته: لون وحدّ وتوهج وميل، ومساحة الورق حول النص. الصفحات هنا مرسومة بالكود. */
class LetterStyleTest {
    private class Page(val w: Int, val h: Int, paper: Int) {
        val data = ByteArray(w * h * 3); val ink = ByteMask(w, h)
        init { for (y in 0 until h) for (x in 0 until w) put(x, y, paper) }
        fun put(x: Int, y: Int, c: Int) { if (x !in 0 until w || y !in 0 until h) return; val i = (y * w + x) * 3; data[i] = (c shr 16).toByte(); data[i + 1] = (c shr 8).toByte(); data[i + 2] = c.toByte() }
        /** سطر حروف: أعمدة سميكة بميل، ومعها حدّ أو توهج. */
        fun letters(x1: Int, y1: Int, count: Int, cap: Int, bar: Int, color: Int, lean: Double = 0.0, edge: Int = 0, edgeColor: Int = 0, glow: Int = 0): Box {
            val cells = ArrayList<IntArray>()
            for (k in 0 until count) for (y in 0 until cap) for (x in 0 until bar) cells.add(intArrayOf(x1 + k * bar * 3 + x + ((cap - y) * lean).toInt(), y1 + y))
            val far = maxOf(edge, glow)
            if (far > 0) for ((x, y) in cells.filter { (it[0] + it[1]) % 2 == 0 }) for (dy in -far..far) for (dx in -far..far) { val d = hypot(dx.toDouble(), dy.toDouble()); if (d > far || x + dx !in 0 until w || y + dy !in 0 until h) continue
                if (edge > 0) put(x + dx, y + dy, edgeColor) else { val i = ((y + dy) * w + x + dx) * 3; val v = (255 * (1 - d / far)).toInt(); if (v > (data[i].toInt() and 255)) put(x + dx, y + dy, LetterStyleProbe.rgb(v, v, v)) } }
            for ((x, y) in cells) { put(x, y, color); ink[x, y] = 1 }
            return Box(cells.minOf { it[0] }, y1, cells.maxOf { it[0] } + 1, y1 + cap)
        }
        val img get() = RgbImage(w, h, data)
        fun probe(vararg lines: Box) = LetterStyleProbe.of(img, ink, 0, 0, lines.toList())
    }
    private fun near(a: Int, b: Int) = LetterStyleProbe.diff(a, b) <= 12

    @Test fun `plain black lettering on white paper stays plain black`() {
        val p = Page(500, 160, 0xffffff); val s = p.probe(p.letters(40, 50, 14, 40, 8, 0x0a0a0a))
        assertEquals(LetterStyleProbe.BLACK, s.fill); assertNull(s.stroke); assertNull(s.glow); assertTrue(s.flat); assertEquals(0f, s.slant); assertEquals(0f, s.rotate)
    }
    @Test fun `threatening red keeps its own red`() {
        val p = Page(500, 160, 0xffffff); assertTrue(near(0xc01020, p.probe(p.letters(40, 50, 14, 40, 8, 0xc01020)).fill))
    }
    // «ONE THOUSAND CAVALRYMEN!» (المالك، 31 ديسمبر 2026): أحمر داكن ينزل ذهبيًا، وكان يصل أسود
    @Test fun `a colour that fades down the lettering is kept, top and bottom`() {
        val p = Page(500, 220, 0xffffff); val a = p.letters(40, 30, 14, 60, 8, 0x000000); val b = p.letters(40, 120, 14, 60, 8, 0x000000)
        for (l in listOf(a, b)) for (y in l.y1 until l.y2) for (x in l.x1 until l.x2) if (p.ink[x, y].toInt() != 0) { val t = (y - 30) / 150f; p.put(x, y, LetterStyleProbe.rgb((40 + 60 * t).toInt(), (5 + 70 * t).toInt(), (5 + 15 * t).toInt())) }
        val f = p.probe(a, b).fade!!
        assertTrue(LetterStyleProbe.diff(f.first, 0x280505) <= 16); assertTrue(LetterStyleProbe.diff(f.second, 0x644b14) <= 16)
    }
    // خطوط الذروة تأتي حين يكون حرف الأصل نفسه ممزّقًا: رذاذ حوله وخيوط منه. أحدهما وحده في خط نظيف (نقط، ذيل حرف)
    @Test fun `torn lettering is known by its specks and its threads together`() {
        fun page(specks: Boolean, threads: Boolean): Boolean {
            val p = Page(700, 220, 0xffffff); val l = p.letters(40, 60, 9, 80, 16, 0x101010)
            fun dot(x: Int, y: Int, w: Int, h: Int) { for (yy in y until y + h) for (xx in x until x + w) { p.put(xx, yy, 0x101010); p.ink[xx, yy] = 1 } }
            for (k in 0 until 9) { val x = 40 + k * 48; if (specks) { dot(x + 22, 70 + k * 5, 4, 5); dot(x + 26, 110 - k * 3, 5, 4) }; if (threads) { dot(x + 3, 140, 2, 30); dot(x + 10, 34, 2, 26) } }
            return p.probe(Box(l.x1, 34, l.x2, 170)).torn
        }
        assertTrue(page(specks = true, threads = true)); assertFalse(page(specks = true, threads = false)); assertFalse(page(specks = false, threads = true)); assertFalse(page(specks = false, threads = false))
    }
    @Test fun `plain lettering, and one coloured word, are not a fade`() {
        val p = Page(500, 220, 0xffffff); assertNull(p.probe(p.letters(40, 30, 14, 60, 8, 0x101010), p.letters(40, 120, 14, 60, 8, 0x141212)).fade)
        val q = Page(500, 220, 0xffffff); assertNull(q.probe(q.letters(40, 30, 14, 60, 8, 0xc01020), q.letters(40, 120, 14, 60, 8, 0xc01020)).fade)
    }
    @Test fun `white letters with a black outline over art keep both`() {
        val p = Page(500, 160, 0x6f8fb0); for (y in 0 until 160) for (x in 0 until 500) if ((x / 23 + y / 17) % 2 == 0) p.put(x, y, 0xb0a070)
        val s = p.probe(p.letters(40, 50, 14, 44, 8, 0xffffff, edge = 4, edgeColor = 0x000000))
        assertEquals(LetterStyleProbe.WHITE, s.fill); assertNotNull(s.stroke); assertEquals(LetterStyleProbe.BLACK, s.stroke!!.color); assertEquals(4.0 / 44, s.stroke!!.width.toDouble(), 0.05); assertNull(s.glow)
    }
    @Test fun `black letters inside a white glow keep the glow and not an outline`() {
        val p = Page(500, 200, 0x101418); val s = p.probe(p.letters(60, 70, 12, 50, 9, 0x000000, glow = 24))
        assertEquals(LetterStyleProbe.BLACK, s.fill); assertNotNull(s.glow); assertNull(s.stroke); assertTrue(LetterStyleProbe.luminance(s.glow!!.color) > 0.3)
    }
    @Test fun `a fat detector mask does not turn black ink grey`() {
        val p = Page(500, 160, 0xffffff); val line = p.letters(40, 50, 14, 16, 3, 0x000000); val fat = p.ink.dilate(3)
        val s = LetterStyleProbe.of(p.img, fat, 0, 0, listOf(Box(line.x1 - 3, line.y1 - 3, line.x2 + 3, line.y2 + 3)))
        assertEquals(LetterStyleProbe.BLACK, s.fill)
    }
    @Test fun `slanted lettering is measured`() {
        val p = Page(600, 160, 0xffffff); val s = p.probe(p.letters(40, 50, 14, 44, 8, 0x000000, lean = 0.27)); assertEquals(15f, s.slant, 4f)
    }
    @Test fun `ink is never unreadable on its paper`() {
        for (paper in listOf(0xffffff, 0x111111, 0x1b74d8, 0x808080, 0xffe060)) for (ink in listOf(0xffffff, 0x111111, 0xc01020, 0x1b74d8, 0x808080, 0xffe060)) assertTrue(LetterStyleProbe.contrast(LetterStyleProbe.readable(ink, paper), paper) >= 4.4)
        assertEquals(0xc01020, LetterStyleProbe.readable(0xc01020, 0xffffff))
    }

    private fun bubble(p: Page, cx: Int, cy: Int, rx: Int, ry: Int) { for (y in 0 until p.h) for (x in 0 until p.w) { val d = hypot((x - cx).toDouble() / rx, (y - cy).toDouble() / ry); if (d < 1) p.put(x, y, 0xffffff) } }
    private fun item(p: Page, id: String, source: String, vararg lines: Box) = PageLettering.Item(id, "speech", source, lines.reduce(Box::union), lines.toList(), p.probe(*lines))

    @Test fun `room is the bubble paper around the text and a letter top does not cut it`() {
        val p = Page(600, 500, 0x203040); bubble(p, 300, 250, 220, 160)
        val a = p.letters(220, 205, 8, 30, 6, 0x000000); val b = p.letters(200, 255, 10, 30, 6, 0x000000)
        // رأس حرف مموّه فوق السطر عند المحور: كان يقصّ الفقاعة عنده
        for (x in 280..320) for (y in 202..204) p.put(x, y, 0x707070)
        val area = PageLettering.styles(p.img, listOf(item(p, "a", "SOME WORDS HERE", a, b)))["a"]!!.area
        assertTrue("height ${area.half.size * area.step}", area.half.size * area.step > 200)
        assertTrue("width ${area.half.max()}", area.half.max() in 150..220)
        for (k in area.half.indices) { val y = area.top + (k + 0.5) * area.step; val limit = 220 * Math.sqrt(maxOf(0.0, 1 - ((y - 250) / 160.0).let { it * it })); assertTrue(area.half[k] + abs(area.cx - 300) <= limit) }
    }
    @Test fun `joined bubbles do not write over each other`() {
        val p = Page(900, 700, 0x203040); bubble(p, 330, 220, 250, 160); bubble(p, 560, 430, 250, 170)
        val a = p.letters(240, 190, 10, 30, 6, 0x000000); val b = p.letters(480, 330, 9, 30, 6, 0x000000); val c = p.letters(470, 400, 10, 30, 6, 0x000000)
        val s = PageLettering.styles(p.img, listOf(item(p, "a", "UPPER WORDS", a), item(p, "b", "LOWER WORDS THERE", b, c)))
        val up = s["a"]!!.area; val down = s["b"]!!.area
        fun covers(t: TextArea, x: Int, y: Int): Boolean { val k = Math.floorDiv(y - t.top, t.step); return k in t.half.indices && abs(x - t.cx) <= t.half[k] }
        var both = 0; for (y in 0 until 700 step 3) for (x in 0 until 900 step 3) if (covers(up, x, y) && covers(down, x, y)) both++
        assertEquals(0, both)
    }
    private fun inside(t: TextArea, cx: Int, cy: Int, rx: Double, ry: Double) { for (k in t.half.indices) { val y = t.top + (k + 0.5) * t.step; val limit = rx * Math.sqrt(maxOf(0.0, 1 - ((y - cy) / ry).let { it * it })); assertTrue("row $y ${t.half[k]} > $limit", t.half[k] == 0 || t.half[k] + abs(t.cx - cx) <= limit + 1) } }
    // p06 «لكن يا أبي»: نص أصل صغير في فقاعة واسعة كان يأخذ مساحة على قدر نصه لا على قدرها
    @Test fun `a few small words still own their whole bubble`() {
        val p = Page(1080, 900, 0x203040); bubble(p, 540, 430, 260, 220); val a = p.letters(500, 420, 5, 16, 5, 0x000000)
        val area = PageLettering.styles(p.img, listOf(item(p, "a", "BUT DAD", a)))["a"]!!.area
        assertTrue("height ${area.half.size * area.step}", area.half.size * area.step > 340); assertTrue("width ${area.half.max()}", area.half.max() > 215); inside(area, 540, 430, 260.0, 220.0)
    }
    // p08: فقاعة مفتوحة من فوق على هامش الصفحة الأبيض: النص لا يصعد إلى الهامش ولا ينجرّ إليه
    @Test fun `a bubble open to the page margin keeps its text inside itself`() {
        val p = Page(1080, 1000, 0xffffff); for (y in 300 until 1000) for (x in 0 until 1080) p.put(x, y, 0x203040); bubble(p, 540, 480, 210, 230)
        val a = p.letters(480, 440, 8, 20, 5, 0x000000); val b = p.letters(470, 480, 9, 20, 5, 0x000000)
        val area = PageLettering.styles(p.img, listOf(item(p, "a", "BIRTHDAY PHONE", a, b)))["a"]!!.area
        assertTrue("top ${area.top}", area.top >= 270); assertTrue("height", area.bottom > 640); inside(area, 540, 480, 212.0, 232.0)
    }
    @Test fun `bubbles joined side by side each keep a full lobe`() {
        val p = Page(1080, 700, 0x203040); bubble(p, 340, 320, 190, 170); bubble(p, 660, 350, 190, 170)
        val a = p.letters(290, 300, 7, 20, 5, 0x000000); val b = p.letters(620, 340, 7, 20, 5, 0x000000)
        val s = PageLettering.styles(p.img, listOf(item(p, "a", "LEFT WORDS", a), item(p, "b", "RIGHT WORDS", b)))
        for (id in listOf("a", "b")) { val t = s[id]!!.area; assertTrue("$id ${t.half.max()}", t.half.max() > 120); assertTrue("$id rows", t.half.count { it > 80 } * t.step > 180) }
        fun covers(t: TextArea, x: Int, y: Int): Boolean { val k = Math.floorDiv(y - t.top, t.step); return k in t.half.indices && abs(x - t.cx) < t.half[k] }
        assertEquals(0, (0 until 700 step 3).sumOf { y -> (0 until 1080 step 3).count { x -> covers(s["a"]!!.area, x, y) && covers(s["b"]!!.area, x, y) } })
    }
    // Pepper&Carrot ح6 ص9: ثوب أصفر داخل قناع الحبر وخارج الأسطر صبغ نصًا أسود بالأصفر
    @Test fun `coloured art inside the mask but outside the lines does not dye the letters`() {
        val p = Page(700, 400, 0xffffff); val a = p.letters(100, 150, 8, 24, 3, 0x000000); val b = p.letters(100, 190, 8, 24, 3, 0x000000); val end = maxOf(a.x2, b.x2)
        for (y in 120 until 240) for (x in end + 7 until end + 90) { p.put(x, y, 0xe0b000); p.ink[x, y] = 1 }
        assertTrue(near(p.probe(a, b).fill, 0x111111))
    }
    // Pepper&Carrot ح6 ص6: فقاعة بيضاء يلامس صندوق نصها الرسم ليست «فوق رسم»، ونصها لا يعبر حدها
    @Test fun `a white bubble whose text box touches the art is still measured as a bubble`() {
        val p = Page(1080, 800, 0x707070); for (y in 0 until 800) for (x in 0 until 1080) if ((x / 7 + y / 5) % 2 == 0) p.put(x, y, 0xb04030); bubble(p, 540, 400, 134, 22)
        val a = p.letters(424, 390, 16, 20, 5, 0x000000); assertFalse(p.probe(a).flat); val area = PageLettering.styles(p.img, listOf(item(p, "a", "IT IS TOO DANGEROUS", a)))["a"]!!.area
        inside(area, 540, 400, 136.0, 24.0); assertTrue("${area.half.max()}", area.half.max() > 80)
    }
    // p06: علامة تعجب وحافة متموجة ليستا وزنًا، وإلا كذّبتا نبرة المترجم الهادئة وتغيّر خط الشخص
    @Test fun `an exclamation mark alone does not make letters heavy`() {
        val p = Page(1080, 900, 0xffffff); val a = p.letters(100, 100, 12, 24, 6, 0); val b = p.letters(100, 300, 9, 24, 6, 0)
        val s = PageLettering.styles(p.img, listOf(item(p, "a", "WORDS ONE", a), item(p, "b", "FOR GOOD THIS TIME!!", b)))
        assertEquals("shout", s["b"]!!.role); assertEquals(700, s["b"]!!.weight); assertTrue(s["a"]!!.size >= 1080 * 0.0379f)
    }
    @Test fun `one page one body size and only deliberate lettering departs from it`() {
        val p = Page(1000, 900, 0xffffff); val a = p.letters(100, 100, 12, 30, 6, 0); val b = p.letters(100, 300, 9, 31, 6, 0); val c = p.letters(100, 500, 7, 60, 14, 0)
        val s = PageLettering.styles(p.img, listOf(item(p, "a", "WORDS ONE", a), item(p, "b", "WORDS TWO", b), item(p, "c", "STOP!", c)))
        assertEquals(s["a"]!!.size, s["b"]!!.size, 0f); assertTrue(s["c"]!!.size > s["a"]!!.size * 1.4f); assertEquals("shout", s["c"]!!.role); assertEquals("speech", s["a"]!!.role)
    }

    // صفحة المالك (1 يناير 2027): مؤثر بعرض نصف الصفحة قُرئ حرفين فصار «متن الصفحة» 468 بكسل، فصغر كلام فقاعتها إلى 9
    @Test fun `a huge sound effect read as a word does not set the size of the page's speech`() {
        val p = Page(870, 1400, 0xffffff); val fx = p.letters(20, 40, 2, 560, 110, 0); val a = p.letters(300, 900, 9, 30, 6, 0)
        val s = PageLettering.styles(p.img, listOf(item(p, "fx", "CRACK", fx), item(p, "a", "IS THIS SORCERY?!", a)))
        assertTrue("${s["a"]!!.size}", s["a"]!!.size < 870 * 0.09f)
        assertTrue("the effect keeps its own size", s["fx"]!!.size > s["a"]!!.size)
        val alone = Page(870, 1400, 0xffffff); val only = alone.letters(20, 40, 2, 560, 110, 0)
        assertTrue(PageLettering.styles(alone.img, listOf(item(alone, "fx", "CRACK", only)))["fx"]!!.size > 0)
    }
}
