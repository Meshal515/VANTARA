package com.vantara.plugins.translation

import org.junit.Assert.*
import org.junit.Test

/** عزل الحبر والأسطر بلا نموذج: ما يراه القارئ من فقاعة، لا ما فعله الكود. */
class QuickInkTest {
    private class Page(val w: Int, val h: Int, bg: Int) {
        val data = ByteArray(w * h * 3) { bg.toByte() }
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, v: Int) = rect(x0, y0, x1, y1, intArrayOf(v, v, v))
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, c: IntArray) { for (y in y0 until y1) for (x in x0 until x1) for (k in 0..2) data[(y * w + x) * 3 + k] = c[k].toByte() }
        fun oval(cx: Int, cy: Int, rx: Int, ry: Int, v: Int) { for (y in cy - ry..cy + ry) for (x in cx - rx..cx + rx) { val a = (x - cx).toDouble() / rx; val b = (y - cy).toDouble() / ry; if (a * a + b * b <= 1) rect(x, y, x + 1, y + 1, v) } }
        /** سطر حروف: مستطيلات 8×20 بينها 5. */
        fun line(x: Int, y: Int, n: Int, v: Int = 0) { for (i in 0 until n) rect(x + i * 13, y, x + i * 13 + 8, y + 20, v) }
        fun img() = RgbImage(w, h, data)
    }

    private fun bubble() = Page(400, 300, 90).apply { oval(200, 150, 160, 110, 0); oval(200, 150, 156, 106, 255); line(140, 105, 9); line(130, 138, 10); line(150, 171, 7) }

    @Test fun `bubble outline is never ink and every line is found`() {
        val r = QuickInk.of(bubble().img(), Box(126, 100, 262, 196), Box(40, 40, 360, 260), emptyList())
        assertArrayEquals(intArrayOf(255, 255, 255), r.paper)
        assertEquals(listOf(105, 138, 171), r.lines.map { it.y1 })
        assertEquals(20, r.glyphHeight)
        assertEquals(0, r.unclaimed)
        assertEquals((9 + 10 + 7) * 8 * 20, r.ink.count())
    }

    @Test fun `a line the detector missed joins the sentence instead of staying English`() {
        val r = QuickInk.of(bubble().img(), Box(126, 134, 262, 196), Box(40, 40, 360, 260), emptyList())
        assertEquals(listOf(105, 138, 171), r.lines.map { it.y1 })
    }

    @Test fun `text of a neighbouring region is left to its owner`() {
        val r = QuickInk.of(bubble().img(), Box(126, 134, 262, 196), Box(40, 40, 360, 260), listOf(Box(136, 100, 260, 128)))
        assertEquals(listOf(138, 171), r.lines.map { it.y1 })
    }

    @Test fun `fill is the real paper, not the halo around the letters`() {
        val p = Page(400, 300, 90).apply { oval(200, 150, 156, 106, 255)
            for (l in 0..2) for (i in 0 until 9) rect(134 + i * 13, 99 + l * 33, 154 + i * 13, 131 + l * 33, 246) // هالة JPEG
            for (l in 0..2) line(140, 105 + l * 33, 9) }
        val r = QuickInk.of(p.img(), Box(134, 99, 262, 197), Box(40, 40, 360, 260), emptyList())
        assertArrayEquals(intArrayOf(255, 255, 255), r.paper)
    }

    @Test fun `text over art is read but never called flat`() {
        val p = Page(400, 300, 40)
        val rnd = java.util.Random(4)
        for (y in 0 until 300 step 3) for (x in 0 until 400 step 3) p.rect(x, y, minOf(400, x + 3), y + 3, 20 + rnd.nextInt(130))
        p.line(120, 120, 12, 255); p.line(120, 153, 12, 255)
        val r = QuickInk.of(p.img(), Box(112, 112, 284, 182), Box(60, 60, 340, 240), emptyList())
        assertNull(r.paper); assertNull(r.bubble)
        assertTrue(r.inkLight)
        assertEquals(2, r.lines.size)
    }

    @Test fun `two lines joined by a touching letter stay two lines`() {
        val p = bubble().apply { rect(179, 125, 187, 138, 0) } // حرف في السطر الأول يلمس الثاني
        val r = QuickInk.of(p.img(), Box(126, 100, 262, 196), Box(40, 40, 360, 260), emptyList())
        assertEquals(3, r.lines.size)
    }

    @Test fun `a row of dots is not words`() {
        val dots = ByteMask(60, 20); for (k in 0..2) dots.fillRect(10 + k * 14, 8, 16 + k * 14, 14)
        assertTrue(QuickInk.onlyDots(dots))
        val letters = ByteMask(60, 30); for (k in 0..2) letters.fillRect(10 + k * 14, 4, 16 + k * 14, 26)
        assertFalse(QuickInk.onlyDots(letters))
    }

    @Test fun `packed mask returns the same pixels at the same place`() {
        val m = ByteMask(37, 23); val rnd = java.util.Random(7); for (i in m.data.indices) m.data[i] = if (rnd.nextInt(3) == 0) 1 else 0
        val blob = MaskBlob.of(m, 100, 200)
        assertArrayEquals(m.data, blob.unpack().data)
        val page = blob.into(ByteMask(80, 60), 90, 190)
        for (y in 0 until 23) for (x in 0 until 37) assertEquals(m[x, y], page[x + 10, y + 10])
        assertEquals(m.count(), page.count())
    }
}
