package com.vantara.plugins.translation

/** من نتيجة المرحلة السريعة إلى مناطق التبييض، كلٌّ في نافذته: الأقنعة بحجم الفقاعة لا الصفحة. */
internal object QuickRegions {
    class Window(val window: Box, val regions: List<QuickRegion>)

    /** حيّز المنطقة الذي قد يُمسح أو يُكتب فيه. */
    private fun reach(r: QuickRegion): Box = listOfNotNull(r.bubble?.let { Box(it.x0, it.y0, it.x0 + it.w, it.y0 + it.h) }, r.holder.takeIf { r.paper != null }).fold(r.box) { a, b -> a.union(b) }

    /**
     * نافذة لكل مجموعة تشترك في الورق. منطقة بلا عربي تُضم إن شاركت فقاعة منطقة مترجمة (قاعدة «الفقاعة كلها أو
     * لا شيء» وحماية ما بقي بلا ترجمة)، ولا تُفتح لها نافذة وحدها.
     */
    fun windows(page: QuickPage, wanted: Set<String>): List<Window> {
        val left = page.regions.toMutableList()
        val out = ArrayList<Window>()
        while (true) {
            val seed = left.firstOrNull { it.id in wanted } ?: break
            left.remove(seed)
            val group = arrayListOf(seed); var bounds = reach(seed)
            var grew = true
            while (grew) {
                grew = false
                val next = left.iterator()
                while (next.hasNext()) {
                    val r = next.next()
                    if (!meets(bounds, reach(r))) continue
                    group.add(r); bounds = bounds.union(reach(r)); next.remove(); grew = true
                }
            }
            val gh = group.maxOf { it.glyphHeight }
            // سياق لـLaMa وللتعبئة الناعمة حول نص فوق رسم؛ فوق الورق يكفي هامش قليل
            val pad = if (group.all { it.paper != null }) maxOf(24, gh) else maxOf(128, gh * 3)
            out.add(Window(Box(maxOf(0, bounds.x1 - pad), maxOf(0, bounds.y1 - pad), minOf(page.width, bounds.x2 + pad), minOf(page.height, bounds.y2 + pad)), group))
        }
        return out
    }

    private fun meets(a: Box, b: Box) = minOf(a.x2, b.x2) > maxOf(a.x1, b.x1) && minOf(a.y2, b.y2) > maxOf(a.y1, b.y1)

    /** مناطق النافذة بإحداثياتها. من يتشاركون الورق يتشاركون الفقاعة: لا يُمسح حبر أحدهم للآخر، ولا تُترجم نصف فقاعة. */
    fun regions(group: Window, art: Map<String, ByteMask>): List<Region> {
        val w = group.window
        val papers = ArrayList<Pair<QuickRegion, Bubble>>()
        return group.regions.map { q ->
            val bubble = q.bubble?.let { blob ->
                val mask = blob.into(ByteMask(w.w, w.h), w.x1, w.y1)
                val i = papers.indexOfFirst { (o, b) -> if (o.holder != null && q.holder != null) o.holder == q.holder else covers(b.mask, local(q.box, w)) || covers(mask, local(o.box, w)) }
                if (i >= 0) {
                    // المكوّن نفسه مقطوعًا بنافذتين: يُكمل أحدهما الآخر في مكانه
                    val known = papers[i].second.mask; for (k in known.data.indices) if (mask.data[k].toInt() != 0) known.data[k] = 1
                    papers[i].second
                } else mask.bounds()?.let { b -> Bubble(Box(b[0], b[1], b[2], b[3]), q.score, mask) }?.also { papers.add(q to it) }
            }
            region(q, w, bubble, art[q.id])
        }
    }

    private fun covers(m: ByteMask, b: Box): Boolean {
        val x = (b.x1 + b.x2) / 2; val y = (b.y1 + b.y2) / 2
        return x in 0 until m.width && y in 0 until m.height && m[x, y].toInt() != 0
    }

    fun local(b: Box, w: Box) = Box(b.x1 - w.x1, b.y1 - w.y1, b.x2 - w.x1, b.y2 - w.y1)

    /** كلام فوق رسم: حبره من كاشف الحروف. */
    fun onArt(q: QuickRegion) = q.paper == null && !q.veiled
    /**
     * لم يُقرأ منه حرف واحد: وجه على ورق أبيض يشبه الفقاعة (عينا أرنب مُسحتا). كاشف الحروف يشهد قبل أن يُمسح. والفقاعة السادة حولها إطارها وداخلها
     * لون واحد: لا رسم فيها يُخاف عليه، فلا يُحمَّل لها نموذج.
     */
    fun unproven(q: QuickRegion) = q.needsEyes && q.confidence <= 0f && (!q.flat || q.kind == "free")

    /** كاشف الحروف لم يرَ كلامًا حيث حسبنا حبرًا: لا شيء، أو نقاط قليلة في غير مكانه. الكلام الحقيقي يتفقان على نصف حبره أو أكثر. */
    private fun wordless(art: ByteMask, quick: ByteMask, q: QuickRegion): Boolean {
        val n = art.count(); if (n >= WORD || n >= Regions.MIN_GLYPH_PIXELS && q.confidence > 0f) return false
        for (i in quick.data.indices) if (quick.data[i].toInt() != 0 && art.data[i].toInt() != 0) return false
        return true
    }
    const val NOT_TEXT = "skipped:not_text"
    private const val WORD = 150

    private fun region(q: QuickRegion, w: Box, bubble: Bubble?, art: ByteMask?): Region {
        // قناع CTD إن وُجد ولم يخرج فارغًا؛ وإلا الحبر المعزول في المرحلة السريعة
        val quick = q.ink.into(ByteMask(w.w, w.h), w.x1, w.y1)
        // ما قُرئ كلامًا من حبره حبره كلام: القناع الأدق يفوته آخر جملة عبرت إطار لوحة («HERE?!»)، فيُجمع الاثنان
        // لم يُقرأ منه حرف، وكاشف الحروف نظر في المكان نفسه ولم يرَ كلامًا: وجه أو شعر أو زخرفة. يبقى كما رُسم ولو جاء له عربي
        val drawing = q.needsEyes && art != null && wordless(art, quick, q)
        val glyph = art?.takeIf { onArt(q) && it.count() >= Regions.MIN_GLYPH_PIXELS }?.let { if (q.source.isNotEmpty() && !q.needsEyes) it.or(quick) else it }
            // على ورق ولم يُقرأ: يُضم ما رآه كاشف الحروف وفات المرحلة السريعة (آخر حرف من «EXPECTING» بقي وحده)
            ?: art?.takeIf { !onArt(q) && !drawing }?.or(quick) ?: quick
        // فحص البقايا يشمل صندوق الفقاعة كله كما رآه الكاشف، لا الورق المعزول وحده
        val holder = if (bubble == null) null else (q.holder?.let { local(it, w) } ?: bubble.box).let { Box(maxOf(0, it.x1), maxOf(0, it.y1), minOf(w.w, it.x2), minOf(w.h, it.y2)) }
        val r = Region(q.id, local(q.box, w), q.score, q.kind, bubble, holder, glyph, glyph.count(), q.inkLight)
        r.source = q.source
        r.ocr = OcrResult(q.source, q.confidence, q.lineReads, q.failedLines, q.retriedLines)
        r.status = if (drawing) NOT_TEXT else q.status
        r.shared = q.shared
        if (q.veiled) { r.veil = Veil(q.cover!!, local(q.coverBox!!, w)); r.veilRim = q.coverRim }
        return r
    }
}
