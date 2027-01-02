package com.vantara.plugins.translation

import org.junit.Assert.*
import org.junit.Test

/** شريط واحد مقطوع صورتين في وسط فقاعة. الشريط 400×600 والحد عند 300: الصورة العليا آخرها، والسفلى أولها. */
class QuickSeamTest {
    private val cut = 300
    private fun region(id: String, box: Box, text: String, lines: List<Box> = listOf(box), status: String = "pending", holder: Box? = null, area: Box = box, eyes: Boolean = false): QuickRegion {
        val ink = ByteMask(box.w, box.h).apply { for (l in lines) fillRect(l.x1 - box.x1, l.y1 - box.y1, l.x2 - box.x1, l.y2 - box.y1) }
        val rows = TextArea((area.x1 + area.x2) / 2f, (area.y1 + area.y2) / 2f, area.y1, 10, IntArray(area.h / 10) { area.w / 2 })
        return QuickRegion(id, box, "text_bubble", box, holder, .9f, "speech", text, .95f, 0, 0, status, true, area, false, intArrayOf(255, 255, 255), intArrayOf(0, 0, 0), false, 20,
            lines.map { OcrLine(it, "x", .95f) }, 0, "flat", MaskBlob.of(ink, box.x1, box.y1), null, BubbleStyle("speech", 30f, 0, null, null, 0f, 0f, 700, 0xffffff, true, rows),
            crop = if (eyes) RgbImage(4, 4, ByteArray(48)) else null)
    }
    private fun page(hash: String, h: Int, vararg r: QuickRegion) = QuickPage(hash, 400, h, r.toList(), r.map { Detection(it.box, .9f, "text_bubble") }, 0)

    /** «ONLY OUR» يقطعها الحد في نصف حروفها، وتحتها سطران. */
    private val whole = region("strip", Box(100, 290, 300, 380), "ONLY OUR MAGICIAN KNOWS", listOf(Box(100, 290, 300, 310), Box(110, 325, 290, 345), Box(120, 360, 280, 380)), area = Box(60, 240, 340, 440))
    private val above = page("a", 1000, region("far", Box(100, 100, 300, 140), "HELLO"), region("half", Box(100, 988, 300, 1000), "", status = "skipped:unreadable"))
    private val below = page("b", 900, region("rest", Box(110, 25, 290, 80), "MAGICIAN KNOWS"), region("next", Box(100, 500, 300, 540), "LATER"))

    @Test fun `the crossing sentence replaces both halves under one id and one text`() {
        val j = QuickSeam.join(above, below, listOf(whole), cut)!!
        assertEquals(1, j.shared.size)
        assertEquals(listOf("HELLO", "ONLY OUR MAGICIAN KNOWS"), j.above.regions.map { it.source })
        assertEquals(listOf("ONLY OUR MAGICIAN KNOWS", "LATER"), j.below.regions.map { it.source })
        assertEquals(j.above.regions.last().id, j.below.regions.first().id)
        assertEquals("the same cut read again keeps its arabic", j.shared, QuickSeam.join(above, below, listOf(whole), cut)!!.shared)
    }

    @Test fun `each copy erases its own pixels only and both lay the arabic in the same place`() {
        val j = QuickSeam.join(above, below, listOf(whole), cut)!!
        val up = j.above.regions.last(); val down = j.below.regions.first()
        assertEquals(listOf(Box(100, 990, 300, 1000)), up.lines)
        assertEquals(listOf(Box(100, 0, 300, 10), Box(110, 25, 290, 45), Box(120, 60, 280, 80)), down.lines)
        assertEquals(whole.ink.unpack().count(), up.ink.unpack().count() + down.ink.unpack().count())
        // الحد عند 1000 في العليا وعند 0 في السفلى: المكان نفسه بإزاحة ألف
        assertEquals(Box(60, 940, 340, 1140), up.area); assertEquals(Box(60, -60, 340, 140), down.area)
        assertEquals(up.style!!.area.cy - 1000, down.style!!.area.cy, 0.01f)
        assertEquals(up.style!!.size, down.style!!.size, 0f)
    }

    @Test fun `pages shown apart keep the whole arabic inside the larger half`() {
        val j = QuickSeam.join(above, below, listOf(whole), cut, apart = true)!!
        val up = j.above.regions.last(); val down = j.below.regions.first()
        assertTrue("${down.area}", down.area.y1 >= 0 && down.area.y2 <= 900)
        assertTrue(down.style!!.area.top >= 0)
        assertTrue("nothing of it may show in the smaller half", up.area.y1 >= 1000 && up.style!!.area.top >= 1000)
        assertEquals("its letters are still erased there", 1, up.lines.size)
    }

    @Test fun `text that ends before the edge changes nothing`() {
        assertNull(QuickSeam.join(above, below, listOf(region("s", Box(100, 200, 300, 290), "DONE")), cut))
        assertNull("an unreadable strip never replaces what was read", QuickSeam.join(above, below, listOf(region("s", Box(100, 290, 300, 380), "", status = "skipped:unreadable")), cut))
    }

    @Test fun `only text or a bubble on the edge asks for a seam`() {
        assertTrue(QuickSeam.edges(above).bottom); assertFalse(QuickSeam.edges(above).top)
        assertEquals("bottom", QuickSeam.edgeOf(above.regions[1], 1000)); assertNull(QuickSeam.edgeOf(above.regions[0], 1000))
        val calm = page("c", 1000, region("m", Box(100, 100, 300, 140), "HELLO", holder = Box(60, 60, 340, 180)))
        assertFalse(QuickSeam.edges(calm).top || QuickSeam.edges(calm).bottom)
        // فقاعة على الطرف بلا نص مقروء: نصف السطر المقصوص لا يراه الكاشف نصًا
        assertTrue(QuickSeam.edges(QuickPage("d", 400, 1000, emptyList(), listOf(Detection(Box(60, 940, 340, 1000), .6f, "bubble")), 0)).bottom)
    }

    @Test fun `a cut strip continues across its edge and two pages do not`() {
        val rnd = java.util.Random(9); val w = 400
        // رسم يتغير ببطء: كل صف كسابقه مع تشويش
        val row = IntArray(w) { (128 + 100 * Math.sin(it / 9.0)).toInt() }; val data = ByteArray(w * 200 * 3)
        for (y in 0 until 200) for (x in 0 until w) { val v = (row[x] + y / 4 + rnd.nextInt(7)).coerceIn(0, 255); for (k in 0..2) data[(y * w + x) * 3 + k] = v.toByte() }
        val img = RgbImage(w, 200, data)
        assertTrue(QuickSeam.continues(img.crop(0, 0, w, 90), img.crop(0, 90, w, 200)))
        val other = RgbImage(w, 50, ByteArray(w * 50 * 3) { 255.toByte() })
        assertFalse(QuickSeam.continues(img, other))
        assertFalse(QuickSeam.continues(img, img.crop(0, 0, 300, 90)))
        // نقط شبكية: كل صف يخالف سابقه، والشريط واحد
        val dots = ByteArray(w * 100 * 3); for (y in 0 until 100) for (x in 0 until w) { val v = if ((x / 2 + y) % 3 == 0) 0 else 255; for (k in 0..2) dots[(y * w + x) * 3 + k] = v.toByte() }
        val tone = RgbImage(w, 100, dots)
        assertTrue(QuickSeam.continues(tone.crop(0, 0, w, 50), tone.crop(0, 50, w, 100)))
    }

    // صفحة المالك: آخر سطر الفقاعة قُصّ فقُرئ في السفلى «OVEK IN PAVOR OP SOMEONE ELSE.» بصندوق يبلغ أسفلها، وبقي يُترجم فوق الجملة كاملة
    @Test fun `a garbled leftover of the joined bubble goes, its neighbour stays`() {
        val long = region("strip", Box(100, 200, 300, 325), "I CAN HARDLY PASS HER OVER IN FAVOR OF SOMEONE ELSE", area = Box(60, 140, 340, 460))
        val up = page("a", 1000, region("half", Box(100, 900, 300, 1000), "I CAN HARDLY PASS HER"))
        val rest = region("rest", Box(110, 0, 290, 140), "OVEK IN PAVOR OP SOMEONE ELSE"); val other = region("other", Box(110, 170, 290, 200), "WHAT?")
        val j = QuickSeam.join(up, page("b", 900, rest, other), listOf(long), cut)!!
        assertEquals(listOf("WHAT?", long.source).sorted(), j.below.regions.map { it.source }.sorted())
        // نص ثانٍ حقيقي في الفقاعة نفسها يراه الشريط وحده: ليس بقية
        val second = region("second", Box(110, 18, 290, 140), "AND THAT IS FINAL")
        val kept = QuickSeam.join(up, page("b", 900, second), listOf(long), cut, seen = QuickSeam.Seen(emptyList(), listOf(Box(110, 318, 290, 440))))!!
        assertEquals(listOf("AND THAT IS FINAL", long.source), kept.below.regions.map { it.source }.sorted())
    }

    @Test fun `an empty half of a bubble asks nobody once the strip saw the whole bubble`() {
        val up = page("a", 1000, region("line", Box(100, 940, 300, 980), "A DARK MAGE.")); val ghost = region("ghost", Box(60, 0, 340, 120), "", eyes = true)
        val bubble = QuickSeam.Seen(listOf(Box(40, 180, 360, 430)), listOf(Box(100, 240, 300, 280)))
        val j = QuickSeam.join(up, page("b", 900, ghost), emptyList(), cut, seen = bubble)!!
        assertEquals(emptyList<String>(), j.shared); assertEquals(emptyList<String>(), j.below.regions.map { it.id }); assertEquals(listOf("A DARK MAGE."), j.above.regions.map { it.source })
        // كلام رآه الشريط في هذا النصف، أو لا فقاعة تعبر الحد: يبقى السؤال
        assertNull(QuickSeam.join(up, page("b", 900, ghost), emptyList(), cut, seen = QuickSeam.Seen(bubble.bubbles, listOf(Box(100, 340, 300, 400)))))
        assertNull(QuickSeam.join(up, page("b", 900, ghost), emptyList(), cut, seen = QuickSeam.Seen(listOf(Box(40, 100, 360, 290)), emptyList())))
        assertNull("what was read is never dropped", QuickSeam.join(up, page("b", 900, region("read", Box(60, 0, 340, 120), "HELLO")), emptyList(), cut, seen = bubble))
        // «—?!» يقطعها الحد: علامات وحدها، فلا يُسأل عن نصفيها
        val marks = region("m", Box(120, 285, 280, 320), "—?!", status = "skipped:no_text")
        assertEquals(0, QuickSeam.join(page("a", 1000, region("g1", Box(130, 985, 270, 1000), "", eyes = true)), page("b", 900, region("g2", Box(120, 0, 280, 20), "", eyes = true)), listOf(marks), cut)!!.let { it.above.regions.size + it.below.regions.size })
    }

    /** الحد على إطار لوحة أسود: صفّاه مختلفان تمامًا، والفقاعة فوقه واحدة. */
    @Test fun `a bubble across a panel border proves the strip is one`() {
        val w = 400; fun img(paint: (Int, Int) -> Int) = RgbImage(w, 60, ByteArray(w * 60 * 3).also { d -> for (y in 0 until 60) for (x in 0 until w) { val c = paint(x, y); for (k in 0..2) d[(y * w + x) * 3 + k] = (c shr (16 - 8 * k)).toByte() } })
        val up = img { x, y -> if (x in 100 until 300) 0xffffff else if (y > 55) 0x000000 else 0xe0c0a0 }; val down = img { x, _ -> if (x in 102 until 302) 0xffffff else if (x / 5 % 2 == 0) 0x6040c0 else 0xd0d0ff }
        val cutUp = listOf(Box(90, 10, 310, 60)); val cutDown = listOf(Box(92, 0, 312, 50))
        assertFalse(QuickSeam.continues(up, down)); assertTrue(QuickSeam.sameBubble(up, down, cutUp, cutDown))
        val far = img { x, _ -> if (x in 180 until 380) 0xffffff else if (x / 5 % 2 == 0) 0x6040c0 else 0xd0d0ff }
        assertFalse("another bubble", QuickSeam.sameBubble(up, far, cutUp, listOf(Box(170, 0, 390, 50))))
        assertFalse("no bubble on this side", QuickSeam.sameBubble(up, down, cutUp, emptyList()))
        val blank = img { _, _ -> 0xffffff }; assertFalse("two white page margins", QuickSeam.sameBubble(blank, blank, cutUp, cutDown))
    }
}
