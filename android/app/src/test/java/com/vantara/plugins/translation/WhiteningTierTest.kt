package com.vantara.plugins.translation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WhiteningTierTest {
    private fun region(glyph: ByteMask, bubbleMask: ByteMask): Region =
        Region(
            "tier",
            Box(56, 46, 80, 72),
            0.97f,
            "speech",
            Bubble(Box(30, 25, 150, 105), 0.97f, bubbleMask),
            Box(30, 25, 150, 105),
            glyph,
            glyph.count(),
            false,
        ).also { it.status = "translated" }

    @Test
    fun `a straight gradient in a bubble comes back as it was, without the model, and only inside the mask`() {
        val w = 180
        val h = 130
        val img = RgbImage(w, h, ByteArray(w * h * 3))
        for (y in 0 until h) for (x in 0 until w) {
            val base = (150 + x / 3 + y / 5).coerceAtMost(245)
            val i = (y * w + x) * 3
            img.data[i] = base.toByte()
            img.data[i + 1] = (base - 8).toByte()
            img.data[i + 2] = (base - 14).toByte()
        }
        val bubble = ByteMask(w, h).also { it.fillRect(30, 25, 150, 105) }
        val glyph = ByteMask(w, h).also { it.fillRect(60, 50, 75, 66) }
        val clean = img.copy()
        for (y in 50 until 66) for (x in 60 until 75) {
            val i = (y * w + x) * 3
            img.data[i] = 20
            img.data[i + 1] = 20
            img.data[i + 2] = 20
        }
        val r = region(glyph, bubble)
        Cleaner.planErase(img, r, null)
        val mask = r.eraseMask!!
        val before = img.data.copyOf()

        val stats = Cleaner.applyErase(img, listOf(r), null)

        assertEquals(0, stats.inpaintRegions)
        assertTrue(stats.changedPixels > 0)
        for (y in 0 until h) for (x in 0 until w) if (mask[x, y].toInt() != 0) assertTrue("not the gradient at $x,$y: ${img.r(x, y)} for ${clean.r(x, y)}", Math.abs(img.r(x, y) - clean.r(x, y)) <= 3 && Math.abs(img.b(x, y) - clean.b(x, y)) <= 3)
        for (p in 0 until w * h) {
            val x = p % w
            val y = p / w
            if (mask[x, y].toInt() != 0) continue
            val i = p * 3
            assertEquals("red changed outside erase mask at $x,$y", before[i], img.data[i])
            assertEquals("green changed outside erase mask at $x,$y", before[i + 1], img.data[i + 1])
            assertEquals("blue changed outside erase mask at $x,$y", before[i + 2], img.data[i + 2])
        }
        assertTrue(mask[66, 57].toInt() != 0)
    }

    @Test
    fun `complex texture remains LaMa rescue instead of aggressive local reconstruction`() {
        val rnd = java.util.Random(11); val cells = IntArray(40 * 40) { 40 + rnd.nextInt(200) }
        val r = textured { x, y -> cells[y / 5 * 40 + x / 5] }.second
        assertEquals("lama", r.cleanMode)
        assertTrue(Cleaner.needsInpaint(listOf(r)))
    }

    /** نقش يتكرر لا يحتاج نموذجًا منذ [TextureFill]: يُكمل من جواره، والشرط أن يعود كما كان بكسلًا ببكسل. */
    @Test
    fun `a repeating texture comes back exactly, without the model`() {
        val (img, r) = textured { x, y -> if (((x / 7) + (y / 7)) % 2 == 0) 75 else 230 }
        val before = img.data.copyOf()
        for (y in 50 until 66) for (x in 60 until 75) for (k in 0..2) img.data[(y * img.width + x) * 3 + k] = 0
        Cleaner.planErase(img, r, null)
        assertEquals("never a flat colour or a plane", "lama", r.cleanMode)
        assertTrue(!Cleaner.needsInpaint(listOf(r)))
        Cleaner.applyErase(img, listOf(r), null)
        assertTrue(before.contentEquals(img.data))
    }

    private fun textured(value: (Int, Int) -> Int): Pair<RgbImage, Region> {
        val w = 180
        val h = 130
        val img = RgbImage(w, h, ByteArray(w * h * 3))
        for (y in 0 until h) for (x in 0 until w) {
            val v = value(x, y)
            val i = (y * w + x) * 3
            img.data[i] = v.toByte()
            img.data[i + 1] = (255 - v / 2).toByte()
            img.data[i + 2] = (80 + v / 3).toByte()
        }
        val bubble = ByteMask(w, h).also { it.fillRect(30, 25, 150, 105) }
        val glyph = ByteMask(w, h).also { it.fillRect(60, 50, 75, 66) }
        val r = region(glyph, bubble)
        Cleaner.planErase(img, r, null)
        return img to r
    }

    @Test
    fun `E0 or unknown mode never escalates implicitly to LaMa`() {
        val img = RgbImage(40, 40, ByteArray(40 * 40 * 3) { 220.toByte() })
        val glyph = ByteMask(40, 40).also { it.fillRect(10, 10, 16, 16) }
        val r = Region("e0", Box(10, 10, 16, 16), .95f, "speech", null, null, glyph, glyph.count(), false).also {
            it.status = "translated"
            it.eraseMask = glyph
            it.cleanMode = null
        }
        val before = img.data.copyOf()

        val stats = Cleaner.applyErase(img, listOf(r), null)

        assertEquals("skipped:no_erase", r.status)
        assertEquals(0, stats.inpaintRegions)
        assertTrue(before.contentEquals(img.data))
        assertTrue(!Cleaner.needsInpaint(listOf(r)))
    }
}
