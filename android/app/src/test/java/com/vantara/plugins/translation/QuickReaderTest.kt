package com.vantara.plugins.translation

import org.junit.Assert.*
import org.junit.Test

class QuickReaderTest {
    private fun ink(bubble: ByteMask?, gh: Int = 20) = QuickInk.Result(0, 0, ByteMask(400, 300), bubble, if (bubble == null) null else intArrayOf(255, 255, 255), emptyList(), gh, 0, false)
    private fun draft(text: Box, bubble: ByteMask?, holder: Box? = null) = QuickReader.Draft(Detection(text, .9f, "text_bubble"), holder?.let { Detection(it, .9f, "bubble") }, ink(bubble))
    private fun allPaper(b: Box, m: ByteMask) = (b.y1 until b.y2).all { y -> (b.x1 until b.x2).all { x -> m[x, y].toInt() != 0 } }

    @Test fun `area drops the tail and keeps an oval body`() {
        val m = ByteMask(400, 300)
        for (y in 0 until 200) for (x in 0 until 400) { val a = (x - 200) / 150.0; val b = (y - 100) / 90.0; if (a * a + b * b <= 1) m[x, y] = 1 }
        m.fillRect(195, 185, 203, 290) // ذيل
        val (area, oval) = QuickReader.area(draft(Box(120, 70, 280, 130), m, Box(40, 5, 360, 295)), emptyList())
        assertTrue(oval)
        assertTrue("tail leaked into the text area: $area", area.y2 <= 192)
        assertTrue(area.w >= 280)
    }

    @Test fun `open paper without a holder stays beside its text`() {
        val m = ByteMask(400, 300).apply { fill(1) } // بياض لا حدود له
        val text = Box(150, 120, 250, 180)
        val (area, oval) = QuickReader.area(draft(text, m), emptyList())
        assertFalse(oval)
        assertTrue("$area", area.x1 >= 138 && area.x2 <= 262 && area.y1 >= 108 && area.y2 <= 192)
    }

    @Test fun `irregular bubble gives a rectangle made of paper only`() {
        val m = ByteMask(400, 300).apply { fillRect(100, 40, 300, 260); fillRect(300, 200, 390, 260); fillRect(20, 40, 100, 90) }
        val (area, oval) = QuickReader.area(draft(Box(130, 100, 270, 190), m, Box(10, 30, 395, 270)), emptyList())
        assertFalse(oval)
        assertTrue("$area", allPaper(area, m))
        assertEquals(1f, area.contains(Box(130, 100, 270, 190)), 0f)
    }

    @Test fun `two texts on one paper split the space between them`() {
        val m = ByteMask(400, 300).apply { fillRect(50, 20, 350, 280) }
        val top = QuickReader.area(draft(Box(120, 40, 280, 100), m, Box(50, 20, 350, 280)), listOf(Box(120, 180, 280, 260))).first
        val bottom = QuickReader.area(draft(Box(120, 180, 280, 260), m, Box(50, 20, 350, 280)), listOf(Box(120, 40, 280, 100))).first
        assertTrue(top.y2 <= bottom.y1)
    }

    private fun region(box: Box, text: String, status: String = "pending") = QuickRegion("r${box.y1}", box, "text_bubble", box, null, .9f, "speech", text, .9f, 0, 0, status, true, box, false,
        intArrayOf(255, 255, 255), intArrayOf(0, 0, 0), false, 20, emptyList(), 0, "flat", MaskBlob.of(ByteMask(4, 4), box.x1, box.y1), null, null)

    /** شريط ويبتون: فقاعة في تداخل شريحتين تُرى مقطوعة في الأولى وكاملة في الثانية. */
    @Test fun `a bubble cut by a slice edge is kept once and whole`() {
        val spans = listOf(0 to 1760, 1480 to 3240)
        val cut = region(Box(100, 1700, 300, 1759), "THIS IS"); val whole = region(Box(100, 1700, 300, 1840), "THIS IS THE END")
        val far = region(Box(100, 300, 300, 400), "HELLO THERE")
        val kept = QuickReader.seamless(listOf(0 to far, 0 to cut, 1 to whole), spans)
        assertEquals(setOf("HELLO THERE", "THIS IS THE END"), kept.map { it.source }.toSet())
        assertEquals(2, kept.size)
    }

    // وجه أرنب على ورق أبيض حُسب فقاعة وعيناه حروفًا، وجاء له عربي: مُسحت عيناه. كاشف الحروف نظر فلم يرَ كلامًا، فيبقى الوجه كما رُسم
    @Test fun `a face the letter detector sees no words in is never erased, whatever Arabic came for it`() {
        val box = Box(500, 2000, 600, 2060); val eyes = ByteMask(100, 60).apply { fillRect(10, 20, 30, 40); fillRect(70, 20, 90, 40) }; val w = Box(400, 1900, 700, 2160)
        fun q(confidence: Float, seen: Boolean, flat: Boolean = false) = QuickRegion("r", box, "text_bubble", box, null, .5f, "speech", "", confidence, 0, 3, "pending", flat, box, false,
            intArrayOf(254, 246, 247), intArrayOf(0, 0, 0), false, 20, emptyList(), 0, "share", MaskBlob.of(eyes, 500, 2000), null, null, crop = if (seen) RgbImage(4, 4, ByteArray(48)) else null)
        fun final(q: QuickRegion, art: ByteMask?) = QuickRegions.regions(QuickRegions.Window(w, listOf(q)), if (art == null) emptyMap() else mapOf("r" to art)).single()
        fun status(q: QuickRegion, art: ByteMask?) = final(q, art).status
        val none = ByteMask(w.w, w.h); val words = ByteMask(w.w, w.h).apply { fillRect(110, 120, 190, 140) }; val specks = ByteMask(w.w, w.h).apply { fillRect(145, 102, 155, 110) }
        assertTrue("the detector is asked about it, on paper or not", QuickRegions.unproven(q(0f, true)))
        assertFalse("a flat bubble holds no art, and loads no model", QuickRegions.unproven(q(0f, true, flat = true)))
        assertEquals(QuickRegions.NOT_TEXT, status(q(0f, true), none)); assertEquals(QuickRegions.NOT_TEXT, status(q(0f, true), specks))
        // كلام حقيقي لا تُقرأ حروفه على الجهاز، أو لم يُسأل عنه الكاشف: يُرسم عربيّه كما كان
        assertEquals("pending", status(q(0f, true), words)); assertEquals("pending", status(q(0f, true), null)); assertEquals("pending", status(q(.9f, false), none))
        // حرف فات الحبر السريع ورآه الكاشف («G» من «EXPECTING» بقيت وحدها) يُمسح مع جملته
        assertEquals(1, final(q(0f, true), words).glyph[150, 130].toInt()); assertEquals(1, final(q(0f, true), words).glyph[112, 122].toInt())
    }

    // بطاقات «ENHANCEMENT SUCCESSFUL» المموّهة (المالك، 2 يناير 2027): كاشف الحروف لا يرى حوافها، وLuna قرأتها كاملة، فكانت تبقى إنجليزية
    @Test fun `blurred words Luna read in full are drawn, and a face she put words on is not`() {
        val box = Box(500, 2000, 700, 2040); val w = Box(400, 1900, 800, 2140); val none = ByteMask(w.w, w.h)
        val words = ByteMask(200, 40).apply { for (k in 0 until 20) fillRect(k * 10, 0, k * 10 + 5, 16); for (k in 0 until 18) fillRect(k * 10 + 10, 22, k * 10 + 15, 38) }
        fun q(ink: ByteMask, lines: List<Box>) = QuickRegion("r", box, "text_free", box, null, .5f, "free", "", 0f, 0, 3, "pending", false, box, false,
            intArrayOf(40, 160, 200), intArrayOf(255, 255, 255), true, 16, lines.map { OcrLine(it, "", 0f) }, 0, "share", MaskBlob.of(ink, 500, 2000), null, null, crop = RgbImage(4, 4, ByteArray(48)))
        fun status(q: QuickRegion, told: String?) = QuickRegions.regions(QuickRegions.Window(w, listOf(q)), mapOf("r" to none), if (told == null) emptyMap() else mapOf("r" to told)).single().status
        val card = q(words, listOf(Box(500, 2000, 700, 2016), Box(510, 2022, 690, 2038)))
        assertEquals("pending", status(card, "ENHANCEMENT SUCCESSFUL")); assertEquals(QuickRegions.NOT_TEXT, status(card, null))
        val eyes = q(ByteMask(200, 40).apply { fillRect(10, 10, 30, 30); fillRect(70, 10, 90, 30) }, listOf(Box(510, 2010, 590, 2030)))
        assertEquals(QuickRegions.NOT_TEXT, status(eyes, "NO WAY! SHE BACKED AWAY FROM ME AGAIN")); assertEquals(QuickRegions.NOT_TEXT, status(eyes, "...!?"))
    }

    private fun page(vararg r: QuickRegion) = QuickPage("h", 800, 3000, r.toList(), emptyList(), 0)

    @Test fun `only regions with arabic open a final window`() {
        val a = region(Box(100, 100, 300, 200), "HELLO"); val sfx = region(Box(100, 900, 300, 1000), "STEP")
        val w = QuickRegions.windows(page(a, sfx), setOf(a.id))
        assertEquals(listOf(listOf(a.id)), w.map { g -> g.regions.map { it.id } })
        assertTrue("window is not the page", w.single().window.h < 300)
    }

    @Test fun `an untranslated neighbour on the same paper comes along so its bubble is not half erased`() {
        val a = region(Box(100, 100, 300, 200), "HELLO"); val b = region(Box(250, 180, 420, 260), "THERE")
        assertEquals(2, QuickRegions.windows(page(a, b), setOf(a.id)).single().regions.size)
    }

    @Test fun `region pixels land on the same page pixels inside its window`() {
        val m = ByteMask(30, 10).apply { fill(1) }
        val q = QuickRegion("r", Box(500, 2000, 530, 2010), "text_free", Box(500, 2000, 530, 2010), null, .9f, "free", "HI", .9f, 0, 0, "pending", false, Box(500, 2000, 530, 2010), false,
            null, intArrayOf(0, 0, 0), false, 10, emptyList(), 0, "share", MaskBlob.of(m, 500, 2000), null, null)
        val w = QuickRegions.windows(page(q), setOf("r")).single().window
        val r = QuickRegions.regions(QuickRegions.Window(w, listOf(q)), emptyMap()).single()
        val b = r.glyph.bounds()!!
        assertEquals(500, b[0] + w.x1); assertEquals(2000, b[1] + w.y1); assertEquals(300, r.glyphPixels)
    }

    /** الطبقة تغطي الأسطر وحدها: حبر خارجها يبقى إنجليزيًا ظاهرًا تحت العربي. */
    @Test fun `contract lines are page pixels and cover every letter of the region`() {
        val data = ByteArray(400 * 300 * 3) { -1 }
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int) { for (y in y0 until y1) for (x in x0 until x1) for (k in 0..2) data[(y * 400 + x) * 3 + k] = 0 }
        for (l in 0..1) { for (i in 0 until 9) rect(140 + i * 13, 105 + l * 33, 148 + i * 13, 125 + l * 33); rect(258, 121 + l * 33, 262, 125 + l * 33) }
        val img = RgbImage(400, 300, data); val det = Detection(Box(136, 100, 266, 162), .9f, "text_bubble")
        val ink = QuickInk.of(img, det.box, Box(60, 60, 340, 240), emptyList())
        val read = QuickReader.Read(ink.lines.map { OcrLine(it, "HELLO", .9f) }, .9f, 0, 0)
        val r = QuickReader.regions(img, "h", 400, 3000, listOf(QuickReader.Draft(det, null, ink)), listOf(read), 1000).single()
        val a = r.json(400).getJSONArray("lines"); val lines = (0 until a.length()).map { i -> a.getJSONArray(i).let { Box(it.getInt(0), it.getInt(1), it.getInt(2), it.getInt(3)) } }
        assertEquals(2, lines.size)
        assertEquals(1105, lines[0].y1)
        val m = r.ink.unpack(); var left = 0
        for (y in 0 until m.height) for (x in 0 until m.width) if (m[x, y].toInt() != 0 && lines.none { r.ink.x0 + x in it.x1 until it.x2 && r.ink.y0 + y in it.y1 until it.y2 }) left++
        assertEquals(0, left)
    }

    // ── من سلوك التحليل القديم المحذوف: صار على المسار الوحيد ──

    /** ورق بيضاوي على خلفية رمادية، وأسطر حروف 8×20 بينها 5. */
    private class Scene(val w: Int, val h: Int) {
        val data = ByteArray(w * h * 3) { 90 }
        fun rect(x0: Int, y0: Int, x1: Int, y1: Int, v: Int) { for (y in maxOf(0, y0) until minOf(h, y1)) for (x in maxOf(0, x0) until minOf(w, x1)) for (k in 0..2) data[(y * w + x) * 3 + k] = v.toByte() }
        fun oval(b: Box) { val cx = (b.x1 + b.x2) / 2.0; val cy = (b.y1 + b.y2) / 2.0; for (y in b.y1 until b.y2) for (x in b.x1 until b.x2) { val p = (x - cx) / (b.w / 2.0); val q = (y - cy) / (b.h / 2.0); if (p * p + q * q <= 1) rect(x, y, x + 1, y + 1, 255) } }
        fun line(x: Int, y: Int, n: Int) { for (i in 0 until n) rect(x + i * 13, y, x + i * 13 + 8, y + 20, 0) }
        val img get() = RgbImage(w, h, data)
    }
    private fun text(b: Box, label: String = "text_bubble") = Detection(b, .9f, label)
    private fun bubble(b: Box) = Detection(b, .95f, "bubble")
    private fun QuickInk.Result.has(x: Int, y: Int) = ink[x - x0, y - y0].toInt() != 0

    @Test fun `a sentence split in two boxes with a missed line between them is one region with all its ink`() {
        val b = Box(20, 20, 380, 280); val s = Scene(400, 300).apply { oval(b); line(140, 90, 9); line(140, 122, 9); line(140, 154, 9) }
        val d = QuickReader.drafts(s.img, listOf(bubble(b), text(Box(136, 86, 262, 114)), text(Box(136, 118, 262, 146))))
        assertEquals(1, d.size)
        assertEquals(3, d.single().ink.lines.size)
        assertTrue(d.single().ink.has(141, 160))
    }

    private fun Scene.ring(b: Box, t: Int, skip: (Int, Int) -> Boolean = { _, _ -> false }) { val cx = (b.x1 + b.x2) / 2.0; val cy = (b.y1 + b.y2) / 2.0
        for (y in b.y1 until b.y2) for (x in b.x1 until b.x2) { fun q(k: Int): Double { val p = (x - cx) / (b.w / 2.0 - k); val v = (y - cy) / (b.h / 2.0 - k); return p * p + v * v }; if (q(0) <= 1 && q(t) > 1 && !skip(x, y)) rect(x, y, x + 1, y + 1, 0) } }

    /** p08: إطار مفتوح على صفحة بيضاء. الإطار ثقب في الورق كالحروف، وكان يُحسب منها فلا تُقرأ الفقاعة. */
    @Test fun `an open outline on a white page is not lettering`() {
        val b = Box(60, 60, 340, 240); val s = Scene(400, 300).apply { rect(0, 0, 400, 300, 255); ring(b, 3) { x, y -> x < 130 && y in 150..190 }; line(170, 140, 5) }
        val d = QuickReader.drafts(s.img, listOf(bubble(Box(50, 50, 350, 250)), text(Box(166, 136, 236, 164)))).single()
        assertEquals(listOf(Box(170, 140, 230, 160)), d.ink.lines); assertEquals(20, d.ink.glyphHeight)
        assertFalse("the outline would be erased", d.ink.has(200, 61))
    }

    /** p06: حرف لامس الإطار بقي بجانب العربي وسقط من القراءة. */
    @Test fun `a letter touching the outline is read and erased with its line, the outline is not`() {
        val b = Box(40, 40, 360, 260); val s = Scene(400, 300).apply { oval(b); ring(b, 3); line(56, 140, 16) }
        assertTrue("the first letter must touch the outline", 56 < 40 + 3 + 14)
        s.rect(42, 146, 58, 152, 0)
        val d = QuickReader.drafts(s.img, listOf(bubble(b), text(Box(50, 136, 266, 164)))).single()
        assertNotNull(d.ink.paper)
        assertTrue("${d.ink.lines}", d.ink.lines.single().x1 <= 57); assertTrue(d.ink.has(60, 150))
        assertFalse(d.ink.has(40, 150)); assertFalse(d.ink.has(200, 41))
    }

    /** فقاعة من فصّين: الرسم خلفها يدخل من خصرها عند سطر. ليس حرفًا، ومسحه يثقب الرسم. */
    @Test fun `art reaching into the waist of a two-lobed bubble is not a letter`() {
        val s = Scene(400, 300).apply { rect(60, 30, 340, 270, 255); for (i in 0 until 16) { rect(60, 134 + i, 60 + 2 * i, 135 + i, 30); rect(60, 166 - i, 60 + 2 * i, 167 - i, 30) }; line(110, 140, 13) }
        val d = QuickReader.drafts(s.img, listOf(bubble(Box(55, 25, 345, 275)), text(Box(80, 130, 290, 170)))).single()
        assertNotNull(d.ink.paper); assertEquals(110, d.ink.lines.single().x1); assertFalse(d.ink.has(64, 150))
    }

    /** فاصلة عليا في نص صغير صارت سطرًا وحدها لا يُقرأ، فسقطت الفقاعة كلها. */
    @Test fun `an apostrophe is part of its line, not a line of its own`() {
        val c = (0 until 9).map { QuickInk.Comp(it + 1, 10 + it * 9, 20, 17 + it * 9, 30, 50) } + QuickInk.Comp(20, 60, 12, 63, 19, 18)
        assertEquals(listOf(Box(10, 12, 89, 30)), QuickInk.lines(c, 10, Box(0, 0, 200, 60)))
        val two = QuickInk.lines(c + (0 until 5).map { QuickInk.Comp(30 + it, 10 + it * 9, 45, 17 + it * 9, 55, 50) }, 10, Box(0, 0, 200, 60))
        assertEquals(2, two.size)
    }

    /** p02 وp09: زاوية صندوق النص تخرج عن البيضاوي، فالتقط CTD قطعة من الإطار وامتد إليها السطر وقطعته التغطية. */
    @Test fun `the second read keeps its lines inside the bubble`() {
        val b = Box(10, 10, 390, 290); val s = Scene(400, 300).apply { rect(0, 0, 400, 300, 255); oval(b); ring(b, 3); line(120, 70, 12); line(120, 200, 12) }
        val page = deepPage(s, bubble(b), text(Box(50, 60, 350, 240))).let { p -> QuickPage(p.pageHash, p.width, p.height, p.regions.map { it.copyFailed(1) }, p.detections, 0) }
        val r = QuickReader.deepen(pixels(s), page, emptyMap(), says("HELLO THERE", "MY OLD FRIEND"), black, Perf()).regions.single()
        assertEquals("HELLO THERE MY OLD FRIEND", r.source)
        for (l in r.lines) assertTrue("$l reaches the outline", l.x1 >= 118 && l.x2 <= 275)
    }
    private fun QuickRegion.copyFailed(n: Int) = QuickRegion(id, detected, label, box, holder, score, kind, source, confidence, n, retriedLines, status, flat, area, ellipse, paper, inkColor, inkLight, glyphHeight, lineReads, unclaimed, note, ink, bubble, style)

    /** p01: فقاعة نصف شفافة، رمادي ثم أبيض، ولحروفها حدّ أبيض. لا لون واحد لورقها فكانت تبقى بالإنجليزية حتى الصورة النهائية. */
    private fun glass(): Scene = Scene(400, 300).apply {
        for (y in 0 until 300) for (x in 0 until 400) for (k in 0..2) data[(y * 400 + x) * 3 + k] = (if (y < 150) 120 + x / 8 else 250).toByte()
        for (y in intArrayOf(90, 122, 154, 186)) { for (i in 0 until 9) rect(140 + i * 13 - 2, y - 2, 140 + i * 13 + 10, y + 22, 255); line(140, y, 9) }
    }

    @Test fun `a see-through bubble gets its overlay from the pixels between its letters`() {
        val s = glass(); val page = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(130, 80, 268, 216))); val r = page.regions.single()
        assertTrue(r.note, r.flat); assertNull(r.paper); assertNotNull(r.cover); assertEquals(4, r.lines.size)
        val v = Veil(r.cover!!, r.coverBox!!)
        // تحت الحرف: رمادي في نصفها العلوي، وأبيض في السفلي، ولا أثر لحبر
        assertTrue("${v.at(180, 100, 0)}", v.at(180, 100, 0) in 125..190); assertTrue("${v.at(180, 196, 0)}", v.at(180, 196, 0) >= 240)
        val j = page.json { byteArrayOf(1) }.getJSONArray("regions").getJSONObject(0)
        assertTrue(j.getJSONObject("cover").getString("image").startsWith("data:image/jpeg;base64,"))
    }

    /** p01: حد الرسم والبياض يمر في وسط الحروف. لون ما فوقه كان ينزل تحته لطخة رمادية. */
    @Test fun `a hard edge behind the letters stays an edge`() {
        // حروف كبيرة متلاصقة: لا خلفية معلومة بينها، كما في p01
        val s = Scene(700, 500).apply { rect(0, 0, 700, 250, 120); rect(0, 250, 700, 500, 252)
            for (y in intArrayOf(120, 220, 320)) { for (i in 0 until 9) rect(180 + i * 38 - 4, y - 4, 180 + i * 38 + 32, y + 84, 255); for (i in 0 until 9) rect(180 + i * 38, y, 180 + i * 38 + 28, y + 80, 0) } }
        val r = deepPage(s, bubble(Box(20, 20, 680, 480)), text(Box(165, 105, 530, 415))).regions.single()
        assertTrue(r.note, r.flat); val v = Veil(r.cover!!, r.coverBox!!)
        for (x in 185 until 500 step 9) { assertTrue("above the edge at $x: ${v.at(x, 240, 0)}", v.at(x, 240, 0) <= 150); assertTrue("below the edge at $x: ${v.at(x, 262, 0)}", v.at(x, 262, 0) >= 235) }
    }

    @Test fun `the final page erases a see-through bubble exactly as the overlay showed it, with no model`() {
        val s = glass(); val page = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(130, 80, 268, 216)))
        val g = QuickRegions.windows(page, setOf(page.regions[0].id)).single(); val r = QuickRegions.regions(g, emptyMap()).single(); r.status = "translated"
        val img = s.img.crop(g.window.x1, g.window.y1, g.window.x2, g.window.y2)
        Cleaner.planErase(img, r, null); assertEquals("veil", r.cleanMode); assertFalse(Cleaner.needsInpaint(listOf(r)))
        Cleaner.applyErase(img, listOf(r), null); assertEquals("translated", r.status)
        for (y in 0 until img.height) for (x in 0 until img.width) assertTrue("ink left at $x,$y", img.r(x, y) > 60)
    }

    private fun cleaned(s: Scene, page: QuickPage): RgbImage {
        val g = QuickRegions.windows(page, setOf(page.regions[0].id)).single(); val r = QuickRegions.regions(g, emptyMap()).single(); r.status = "translated"
        val img = s.img.crop(g.window.x1, g.window.y1, g.window.x2, g.window.y2); Cleaner.planErase(img, r, null)
        assertFalse("no model is needed", Cleaner.needsInpaint(listOf(r))); Cleaner.applyErase(img, listOf(r), null)
        return s.img.also { for (y in 0 until img.height) for (x in 0 until img.width) for (k in 0..2) it.data[((g.window.y1 + y) * it.width + g.window.x1 + x) * 3 + k] = img.data[(y * img.width + x) * 3 + k] }
    }

    /** لقطة المالك: فقاعة بيضاء شفافة يبان الرسم خلفها. متوسطها لون واحد، فكانت تُمسح بمستطيل أبيض يقطع الرسم. */
    @Test fun `faint art seen through a white bubble survives the erase`() {
        val s = Scene(400, 300).apply { rect(0, 0, 400, 300, 40); oval(Box(20, 20, 380, 280))
            for (y in 20 until 280) for (x in 250 until 380) { val i = (y * 400 + x) * 3; if ((data[i].toInt() and 255) == 255) for (k in 0..2) data[i + k] = 236.toByte() }
            line(130, 110, 9); line(130, 140, 9) }
        val page = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(125, 105, 258, 168))); val r = page.regions.single()
        assertNotNull("still known as a bubble", r.paper); assertNotNull(r.note, r.cover)
        val out = cleaned(s, page)
        for (y in 100 until 175) for (x in 110 until 245) assertTrue("ink at $x,$y", out.r(x, y) > 225)
        for (y in 100 until 175) assertTrue("the art keeps its edge at $y: ${out.r(290, y)}", out.r(290, y) in 230..242)
    }

    @Test fun `a plain white bubble keeps its one colour`() {
        val s = Scene(400, 300).apply { rect(0, 0, 400, 300, 40); oval(Box(20, 20, 380, 280)); line(130, 110, 9); line(130, 140, 9) }
        val r = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(125, 105, 258, 168))).regions.single(); assertNotNull(r.paper); assertNull(r.cover)
    }

    /** كرة «INFERNAL ARSENAL.»: حروف غامقة بحدّ أبيض على تدرّج غامق. كان محرك الترميم يمسح الكرة كلها بإطارها. */
    @Test fun `dark letters inside a white outline over a dark gradient leave the gradient behind`() {
        val s = Scene(500, 400).apply { for (y in 0 until 400) rect(0, y, 500, y + 1, 30 + y / 5)
            for (y in intArrayOf(130, 200)) for (i in 0 until 7) { val x = 130 + i * 34; rect(x - 3, y - 3, x + 25, y + 49, 250); rect(x, y, x + 22, y + 46, 34 + y / 9) } }
        val page = deepPage(s, bubble(Box(30, 30, 470, 370)), text(Box(122, 122, 365, 255))); val r = page.regions.single()
        assertTrue(r.note, r.flat); assertNotNull(r.cover); val out = cleaned(s, page)
        for (y in 125 until 255 step 3) for (x in 125 until 360 step 3) { val want = 30 + y / 5; assertTrue("$x,$y: ${out.r(x, y)} for $want", Math.abs(out.r(x, y) - want) <= 14) }
    }

    /** «WASTED?»: التدرّج يغمقّ تحت آخر سطر عن لون الورق، فكان آخر السطر يُملأ أبيض ويبقى حدّ حروفه خيطًا. */
    @Test fun `a bubble that darkens downwards is cleaned to its last line`() {
        val s = Scene(400, 300).apply { rect(0, 0, 400, 300, 20); for (y in 20 until 280) for (x in 20 until 380) { val dx = (x - 200) / 180f; val dy = (y - 150) / 130f
                if (dx * dx + dy * dy <= 1) for (k in 0..2) data[(y * 400 + x) * 3 + k] = (if (y < 150) 255 else 255 - (y - 150) / 2).toByte() }
            for (y in intArrayOf(110, 140, 170, 200)) { for (i in 0 until 9) rect(130 + i * 13 - 2, y - 2, 130 + i * 13 + 10, y + 22, 255); line(130, y, 9) } }
        val page = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(126, 106, 258, 224))); val out = cleaned(s, page)
        for (y in 105 until 228) for (x in 122 until 262) { val want = if (y < 150) 255 else 255 - (y - 150) / 2; assertTrue("$x,$y: ${out.r(x, y)} for $want", Math.abs(out.r(x, y) - want) <= 7) }
    }

    /** «한 / 청장님.»: سطر من مقطع واحد فوق فقاعة متدرّجة. */
    @Test fun `a one-letter line over a gradient is covered with the rest`() {
        val s = Scene(400, 300).apply { for (y in 0 until 300) rect(0, y, 400, y + 1, 120 + y / 4); line(190, 90, 1); line(150, 122, 7) }
        val r = deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(146, 84, 244, 146))).regions.single()
        assertTrue(r.note, r.flat); assertEquals(2, r.lines.size); assertTrue(r.ink.unpack()[194 - r.ink.x0, 100 - r.ink.y0].toInt() != 0)
    }

    /** نقش بلون الحبر بين الحروف: لا نعرف أين النص، فلا نغطي. */
    @Test fun `busy art between the letters still waits for the final page`() {
        val r = java.util.Random(4); val s = Scene(400, 300).apply { for (y in 0 until 300 step 4) for (x in 0 until 400 step 4) rect(x, y, x + 4, y + 4, r.nextInt(255)); line(140, 122, 9) }
        assertFalse(deepPage(s, bubble(Box(20, 20, 380, 280)), text(Box(136, 118, 262, 146))).regions.single().flat)
    }

    @Test fun `two boxes over the same line are one text, two stacked texts are not`() {
        val a = text(Box(500, 107, 765, 214)); val b = text(Box(714, 118, 907, 175))
        assertEquals(listOf(Box(500, 107, 907, 214)), QuickReader.halves(listOf(a, b)).map { it.box })
        assertEquals(2, QuickReader.halves(listOf(text(Box(100, 100, 300, 200)), text(Box(110, 190, 290, 300)))).size)
        assertEquals(2, QuickReader.halves(listOf(text(Box(100, 100, 300, 200)), text(Box(310, 100, 500, 200)))).size)
    }

    @Test fun `evidence split between the two text classes is one text`() {
        val b = Box(301, 974, 864, 1167); fun d(l: String, s: Float, x: Box = b) = Detection(x, s, l)
        assertEquals(listOf("text_free"), Detector.agree(listOf(d("text_free", .25f), d("text_bubble", .20f), d("bubble", .2f)), .3f).map { it.label })
        assertTrue("one weak guess is still a guess", Detector.agree(listOf(d("text_free", .28f), d("text_bubble", .2f, Box(10, 10, 90, 60))), .3f).isEmpty())
        assertEquals("a known text is not doubled", 1, Detector.agree(listOf(d("text_free", .9f), d("text_free", .2f), d("text_bubble", .2f)), .3f).size)
    }

    /** رسم هادئ: تدرّج بطيء، ونص أبيض بحدّ أسود بلا فقاعة. */
    private fun sky(noise: Int = 0): Scene = Scene(600, 400).apply { val rnd = java.util.Random(2)
        for (y in 0 until 400) for (x in 0 until 600) for (k in 0..2) data[(y * 600 + x) * 3 + k] = (70 + y / 5 + x / 12).toByte()
        if (noise > 0) for (y in 0 until 400 step 6) for (x in 0 until 600 step 6) rect(x, y, x + 6, y + 6, 60 + rnd.nextInt(noise)) }
    private fun Scene.outlined(x: Int, y: Int, n: Int) { for (i in 0 until n) rect(x + i * 30 - 5, y - 5, x + i * 30 + 19, y + 45, 10); for (i in 0 until n) rect(x + i * 30, y, x + i * 30 + 14, y + 40, 255) }

    @Test fun `speech without a bubble over calm art is covered at once, outline and all`() {
        val s = sky().apply { outlined(150, 150, 12); outlined(170, 215, 10) }
        val r = deepPage(s, text(Box(140, 140, 504, 265), "text_free")).regions.single()
        assertTrue(r.note, r.flat); val v = Veil(r.cover!!, r.coverBox!!)
        for (l in r.lines) for (y in l.y1 until l.y2 step 5) for (x in l.x1 until l.x2 step 5) assertTrue("outline left at $x,$y: ${v.at(x, y, 0)}", v.at(x, y, 0) in 85..220)
    }

    @Test fun `speech over busy art waits for the final page and is never dropped`() {
        val s = sky(noise = 140).apply { outlined(150, 150, 12) }
        val r = deepPage(s, text(Box(140, 140, 504, 200), "text_free")).regions.single()
        assertFalse(r.note, r.flat); assertEquals("pending", r.status)
    }

    /** «SO / WHAT / NOW?»: الكاشف رأى «WHAT» وحدها، وقُرئت بثقة 1.0. */
    @Test fun `a caption seen by one of its lines is taken whole`() {
        val s = sky().apply { outlined(200, 90, 4); outlined(170, 150, 7); outlined(180, 210, 6) }
        val d = QuickReader.drafts(s.img, listOf(text(Box(164, 144, 370, 196), "text_free"))).single()
        assertEquals(3, d.ink.lines.size); assertTrue("${d.det.box}", d.det.box.y1 <= 90 && d.det.box.y2 >= 250)
        val alone = sky().apply { outlined(170, 150, 7); outlined(180, 330, 6) }
        assertEquals("a far caption is another text", 1, QuickReader.drafts(alone.img, listOf(text(Box(164, 144, 370, 196), "text_free"))).single().ink.lines.size)
    }

    /** ضغطة على نص لم يره الكاشف: منطقة واحدة مهما كان موضع الإصبع منه، وبلا نموذج. */
    @Test fun `a press on unseen text makes one region with one id`() {
        val b = Box(20, 20, 580, 380); val s = Scene(600, 400).apply { oval(b); line(200, 150, 14); line(220, 182, 11) }
        val empty = QuickPage("h", 600, 400, emptyList(), emptyList(), 0)
        val (page, asked) = QuickReader.eyes(pixels(s), empty, emptySet(), 230 to 160); val r = asked.single()
        assertEquals(2, r.lines.size); assertEquals(Box(200, 150, 377, 202), r.box); assertTrue(r.flat); assertNotNull(r.crop); assertNotNull(r.style); assertEquals(listOf(r.id), page.regions.map { it.id })
        assertEquals(r.id, QuickReader.eyes(pixels(s), empty, emptySet(), 340 to 192).second.single().id)
        assertEquals("pressing it again adds nothing", 1, QuickReader.eyes(pixels(s), page, emptySet(), 230 to 160).first.regions.size)
        assertTrue("nothing written there", QuickReader.eyes(pixels(s), empty, emptySet(), 300 to 320).second.isEmpty())
    }

    @Test fun `any known region can be shown to luna and drawn, whatever the phone thought of it`() {
        val b = Box(20, 20, 380, 280); val s = Scene(400, 300).apply { oval(b); line(140, 122, 9) }
        val page = deepPage(s, bubble(b), text(Box(136, 118, 262, 146))); val r = page.regions.single()
        val was = QuickPage("h", 400, 300, listOf(QuickRegion(r.id, r.detected, r.label, r.box, r.holder, r.score, r.kind, "50%", .99f, 0, 0, "skipped:no_text", false, r.area, r.ellipse, r.paper, r.inkColor, r.inkLight, r.glyphHeight, r.lineReads, 0, r.note, r.ink, r.bubble, r.style)), emptyList(), 0)
        for (asked in listOf(QuickReader.eyes(pixels(s), was, setOf(r.id), null), QuickReader.eyes(pixels(s), was, emptySet(), 200 to 60))) {
            val e = asked.second.single(); assertEquals(r.id, e.id); assertTrue(e.needsEyes && e.flat); assertEquals("pending", e.status); assertEquals("", e.source); assertEquals(1, QuickEyes.sheet(asked.second)!!.numbers[r.id])
        }
    }

    @Test fun `far texts on one paper stay two regions, each with its own ink`() {
        val b = Box(10, 10, 390, 590); val s = Scene(400, 600).apply { oval(b); line(140, 120, 9); line(140, 460, 9) }
        val d = QuickReader.drafts(s.img, listOf(bubble(b), text(Box(136, 116, 262, 144)), text(Box(136, 456, 262, 484))))
        assertEquals(2, d.size)
        assertTrue(d.all { it.ink.lines.size == 1 })
    }

    @Test fun `text over art does not cost its flat neighbour the overlay`() {
        val b = Box(20, 20, 260, 180); val s = Scene(600, 400).apply { oval(b); line(90, 90, 7)
            val r = java.util.Random(3); for (y in 200 until 400 step 3) for (x in 300 until 600 step 3) rect(x, y, x + 3, y + 3, 30 + r.nextInt(150)); line(380, 290, 8) }
        val d = QuickReader.drafts(s.img, listOf(bubble(b), text(Box(86, 86, 180, 114)), text(Box(374, 284, 490, 316), "text_free")))
        assertNotNull(d.single { it.det.label == "text_bubble" }.ink.paper)
        assertNull(d.single { it.det.label == "text_free" }.ink.paper)
    }

    private fun deepPage(s: Scene, vararg dets: Detection): QuickPage {
        val d = QuickReader.drafts(s.img, dets.toList())
        val reads = d.map { x -> QuickReader.Read(x.ink.lines.map { OcrLine(it, "HELLO", .97f) }, .97f, 0, 0) }
        val r = QuickReader.regions(s.img, "h", s.w, s.h, d, reads)
        return QuickPage("h", s.w, s.h, r, dets.toList(), r.sumOf { it.unclaimed })
    }
    private fun pixels(s: Scene) = object : PagePixels { override val width = s.w; override val height = s.h; override fun window(b: Box) = s.img.crop(b.x1, b.y1, b.x2, b.y2) }
    /** CTD مثالي للاختبار: كل بكسل أسود. */
    private val black = { img: RgbImage, boxes: List<Detection> -> boxes.map { (b) -> ByteMask(img.width, img.height).also { m -> for (y in b.y1 until b.y2) for (x in b.x1 until b.x2) if (img.r(x, y) < 40) m[x, y] = 1 } } }
    private fun says(vararg t: String) = { _: RgbImage, lines: List<Box> -> OcrResult(lines.indices.joinToString(" ") { t.getOrElse(it) { "?" } }, .9f, lines.mapIndexed { i, b -> OcrLine(b, t.getOrElse(i) { "?" }, .9f) }) }

    /** سطر بعيد في فقاعة كبيرة لم يره الكاشف: لا طبقة فوق نصف جملة، والقراءة الثانية تضمه وتطلب ترجمة الجملة كاملة. */
    @Test fun `a far missed line blocks the overlay, then the second read owns it under a new id`() {
        val b = Box(10, 10, 390, 590); val s = Scene(400, 600).apply { oval(b); line(140, 120, 9); line(140, 460, 9) }
        val page = deepPage(s, bubble(b), text(Box(136, 116, 262, 144)))
        val first = page.regions.single()
        assertFalse(first.flat); assertTrue(page.coverageUnknown > 0)
        val deep = QuickReader.deepen(pixels(s), page, emptyMap(), says("HELLO", "DO NOT GO"), black, Perf())
        val r = deep.regions.single()
        assertEquals("HELLO DO NOT GO", r.source); assertEquals("pending", r.status)
        assertNotEquals("the old arabic is half the sentence", first.id, r.id)
        assertEquals(0, deep.coverageUnknown); assertTrue(r.box.y2 >= 480)
        val m = r.ink.unpack(); assertTrue("the missed line would survive the erase", m[141 - r.ink.x0, 470 - r.ink.y0].toInt() != 0)
    }

    @Test fun `what the second read cannot read stays reported, not declared clean`() {
        val b = Box(10, 10, 390, 590); val s = Scene(400, 600).apply { oval(b); line(140, 120, 9); line(140, 460, 9) }
        val page = deepPage(s, bubble(b), text(Box(136, 116, 262, 144)))
        val deep = QuickReader.deepen(pixels(s), page, emptyMap(), { _, l -> OcrResult("", 0f, emptyList(), l.size) }, black, Perf())
        assertTrue(deep.coverageUnknown > 0); assertFalse(deep.regions.single().flat)
    }

    @Test fun `a region whose erase left a trace is retried on its own with the same id`() {
        val b = Box(20, 20, 380, 280); val s = Scene(400, 300).apply { oval(b); line(140, 122, 9) }
        val page = deepPage(s, bubble(b), text(Box(136, 118, 262, 146))); val r = page.regions.single()
        assertSame("nothing is wrong: nothing changes", r, QuickReader.deepen(pixels(s), page, emptyMap(), says("HELLO"), black, Perf()).regions.single())
        val again = QuickReader.deepen(pixels(s), page, mapOf(r.id to "skipped:residual"), says("HELLO"), black, Perf()).regions.single()
        assertEquals(r.id, again.id); assertEquals("pending", again.status); assertEquals("HELLO", again.source)
        assertNull("the paper fill already failed", again.paper)
        assertSame("no room for the arabic is not a reading problem", r, QuickReader.deepen(pixels(s), page, mapOf(r.id to "skipped:no_fit"), says("HELLO"), black, Perf()).regions.single())
    }

    @Test fun `a reading slip keeps the id and a longer sentence does not`() {
        assertTrue(QuickReader.alike("THE MIRIM WOULD LET YOU OFF?", "THE MURIM WOULD LET YOU OFF?"))
        assertFalse(QuickReader.alike("LEAVES YOU BEHIND", "NOW IF HE GOES OFF AND LEAVES YOU BEHIND"))
    }

    /** الفقاعة كلها أو لا شيء، ولا يُمسح نص الجار: منطقتان في فقاعة واحدة تعرفان أنهما كذلك. */
    @Test fun `two texts in one bubble are siblings, and erasing one leaves the other's letters`() {
        val b = Box(10, 10, 390, 590); val s = Scene(400, 600).apply { oval(b); line(140, 160, 9); line(140, 330, 9) }
        val page = deepPage(s, bubble(b), text(Box(136, 156, 262, 184)), text(Box(136, 326, 262, 354)))
        assertEquals(2, page.regions.size)
        val g = QuickRegions.windows(page, setOf(page.regions[0].id)).single(); val rs = QuickRegions.regions(g, emptyMap())
        assertSame(rs[0].bubble, rs[1].bubble)
        val sibs = Regions.siblings(rs); assertEquals(1, sibs.getValue(rs[0].id).size)
        val top = rs.minByOrNull { it.box.y1 }!!; val low = rs.first { it !== top }
        Cleaner.planErase(s.img.crop(g.window.x1, g.window.y1, g.window.x2, g.window.y2), top, sibs[top.id])
        for (i in low.glyph.data.indices) if (low.glyph.data[i].toInt() != 0) assertEquals(0, top.eraseMask!!.data[i].toInt())
        val drawn = top.also { it.status = "translated" }; low.status = "skipped:untranslated"
        RenderSafety.keepWholeBubbles(rs, sibs, emptySet(), Perf()); assertEquals("skipped:sibling", drawn.status)
    }
}
