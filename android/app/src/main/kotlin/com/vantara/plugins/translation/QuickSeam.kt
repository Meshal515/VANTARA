package com.vantara.plugins.translation

/**
 * فقاعة قطعها المصدر بين صورتين: الويبتون شريط واحد يُنشر صورًا بطول ثابت، والحد يمر أحيانًا في وسط جملة. كل صورة
 * وحدها تُقرأ نصف جملة، ونصف السطر المقصوص لا يُقرأ أصلًا فتبقى حروفه تحت العربي.
 *
 * هنا يُقرأ شريط من آخر العليا وأول السفلى، والمنطقة العابرة تحل محل نصفيها في الصفحتين **بمعرّف واحد ونص واحد**، وكل
 * نسخة بإحداثيات صفحتها: ما يُمسح مقصوص على الصورة، ومكان العربي وأسلوبه كاملان يخرجان عنها، فيُحسب التخطيط نفسه في
 * الاثنتين ويلتقي نصفاه على الحد. لا يعمل إلا حين يلامس نص أو فقاعة طرف الصورة والصورتان متصلتان فعلًا.
 */
internal object QuickSeam {
    /** نص أو فقاعة يقطعها الطرف؟ سطر على بعد سطر من الطرف قد تكمل جملته في الصورة التالية. */
    fun edgeOf(r: QuickRegion, height: Int): String? {
        val near = maxOf(4, r.glyphHeight)
        val b = r.holder?.takeIf { r.paper != null }
        return when {
            r.box.y1 <= near || (b != null && b.y1 <= 3) -> "top"
            r.box.y2 >= height - near || (b != null && b.y2 >= height - 3) -> "bottom"
            else -> null
        }
    }

    class Edges(val top: Boolean, val bottom: Boolean)

    /** يشمل فقاعة على الطرف لم يُقرأ فيها شيء (نصف سطر مقصوص). */
    fun edges(page: QuickPage): Edges {
        val cut = page.detections.filter { it.label == "bubble" || it.score >= Regions.MIN_SCORE }
        return Edges(
            page.regions.any { edgeOf(it, page.height) == "top" } || cut.any { it.box.y1 <= 3 },
            page.regions.any { edgeOf(it, page.height) == "bottom" } || cut.any { it.box.y2 >= page.height - 3 },
        )
    }

    /**
     * الصف الأخير من العليا يكمل في الصف الأول من السفلى: شريط واحد مقطوع، لا صفحتان مستقلتان. المقياس هو الصورة نفسها:
     * فرق الصفين عبر الحد كفرق أي صفين متجاورين قربه (شعر ونقط شبكية تتغير كثيرًا من صف إلى صف، وورق أبيض لا يتغير).
     */
    fun continues(above: RgbImage, below: RgbImage): Boolean {
        if (above.width != below.width || above.height < 3 || below.height < 3) return false
        val h = above.height
        val natural = (step(above, h - 3, above, h - 2) + step(above, h - 2, above, h - 1) + step(below, 0, below, 1) + step(below, 1, below, 2)) / 4
        return step(above, h - 1, below, 0) <= 7f + natural * 1.6f
    }

    /**
     * فقاعة يقطعها الحد تثبت الاتصال ولو وقع على إطار لوحة (صف أسود كامل يجعل الصفين مختلفين): وترها على آخر صف من العليا هو نفسه على أول
     * صف من السفلى، بطرفيه ولون ورقه. [cutAbove] و[cutBelow]: كشوف تلامس الحد من كل جهة.
     */
    fun sameBubble(above: RgbImage, below: RgbImage, cutAbove: List<Box>, cutBelow: List<Box>): Boolean {
        if (above.width != below.width || cutAbove.isEmpty() || cutBelow.isEmpty()) return false
        val w = above.width; val off = maxOf(6, w / 80)
        val up = chords(above, above.height - 1).filter { c -> cutAbove.any { it.x1 - off <= c.a && it.x2 + off >= c.z } }
        val down = chords(below, 0).filter { c -> cutBelow.any { it.x1 - off <= c.a && it.x2 + off >= c.z } }
        return up.any { a -> down.any { b -> Math.abs(a.a - b.a) <= off && Math.abs(a.z - b.z) <= off && (0..2).all { Math.abs(a.paper[it] - b.paper[it]) <= 16 } } }
    }

    private class Chord(val a: Int, val z: Int, val paper: IntArray)

    /** قطع من صف بلون واحد، محدودة من جانبيها. حرف قطعه الحد فجوة ضيقة داخل الوتر لا طرف له. */
    private fun chords(img: RgbImage, y: Int): List<Chord> {
        val out = ArrayList<Chord>(); val w = img.width; var x = 0
        while (x < w) {
            val p = intArrayOf(img.r(x, y), img.g(x, y), img.b(x, y)); var z = x; var k = x + 1; var miss = 0
            while (k < w && miss <= w / 12) { if (maxOf(Math.abs(img.r(k, y) - p[0]), Math.abs(img.g(k, y) - p[1]), Math.abs(img.b(k, y) - p[2])) <= 14) { z = k; miss = 0 } else miss++; k++ }
            if (z - x >= w * 0.12f && x > 2 && z < w - 3) out.add(Chord(x, z, p))
            x = maxOf(z, x) + 1
        }
        return out
    }

    /** متوسط فرق صفين، كل بكسل عن أقرب جاراته الثلاث: خط مائل ينزاح بكسلًا بين صف وصف. */
    private fun step(a: RgbImage, ya: Int, b: RgbImage, yb: Int): Float {
        var sum = 0L
        for (x in 0 until a.width) {
            var best = 255
            for (z in maxOf(0, x - 1)..minOf(a.width - 1, x + 1))
                best = minOf(best, maxOf(Math.abs(a.r(x, ya) - b.r(z, yb)), Math.abs(a.g(x, ya) - b.g(z, yb)), Math.abs(a.b(x, ya) - b.b(z, yb))))
            sum += best
        }
        return sum.toFloat() / a.width
    }

    /** ارتفاع ما يُؤخذ من كل صورة: فقاعة كاملة، ونسبة الشريط تبقى ضمن ما يراه الكاشف في لوحة واحدة. */
    fun reach(width: Int, height: Int) = minOf(height, (width * 1.05f).toInt())

    fun strip(above: RgbImage, below: RgbImage): RgbImage {
        val data = ByteArray(above.data.size + below.data.size)
        System.arraycopy(above.data, 0, data, 0, above.data.size)
        System.arraycopy(below.data, 0, data, above.data.size, below.data.size)
        return RgbImage(above.width, above.height + below.height, data)
    }

    class Joined(val above: QuickPage, val below: QuickPage, val shared: List<String>)

    /** ما رآه الكاشف في الشريط: فقاعاته، ونصوصه التي لا تعبر الحد. */
    class Seen(val bubbles: List<Box>, val texts: List<Box>)

    /**
     * [strip]: مناطق الشريط بإحداثياته، و[cut] موضع الحد فيه. null = لا منطقة تعبر الحد ولا نصف فارغ يُسقط. [apart]: الصورتان تُعرضان
     * منفصلتين، فالعربي كله في الجزء الأوسع، والآخر يُبيَّض بلا نص فيه.
     */
    fun join(above: QuickPage, below: QuickPage, strip: List<QuickRegion>, cut: Int, apart: Boolean = false, seen: Seen = Seen(emptyList(), emptyList())): Joined? {
        val crossing = strip.filter { r -> r.status == "pending" && r.box.y1 < cut - 2 && r.box.y2 > cut + 2 }
        val lift = above.height - cut
        val shared = ArrayList<String>()
        var top = above.regions.filterNot { empty(it, above.height, "bottom", -lift, strip, cut, seen) }
        var low = below.regions.filterNot { empty(it, below.height, "top", cut, strip, cut, seen) }
        if (crossing.isEmpty() && top.size == above.regions.size && low.size == below.regions.size) return null
        for (c in crossing) {
            // المعرّف من موضعها في الصورتين: نفسه كلما قُرئ الحد من جديد
            val id = Regions.stableId(above.pageHash + "+" + below.pageHash, c.detected, above.width, cut * 2)
            val room = if (apart) half(c, cut) else c.area to c.style
            val up = place(c, id, room, lift, above.height)
            val down = place(c, id, room, -cut, below.height)
            top = top.filterNot { same(it, up) || remnant(it, up, above.height, "bottom", strip, -lift, seen) } + up
            low = low.filterNot { same(it, down) || remnant(it, down, below.height, "top", strip, cut, seen) } + down
            shared.add(id)
        }
        return Joined(page(above, top), page(below, low), shared)
    }

    /** مكان العربي حين لا تُرى الصورتان معًا: الجهة الأوسع من الحد وحدها. */
    private fun half(r: QuickRegion, cut: Int): Pair<Box, BubbleStyle?> {
        val a = r.area; val gap = maxOf(4, r.glyphHeight / 3)
        val room = if (cut - a.y1 >= a.y2 - cut) Box(a.x1, a.y1, a.x2, maxOf(a.y1 + 1, cut - gap)) else Box(a.x1, minOf(a.y2 - 1, cut + gap), a.x2, a.y2)
        val style = r.style ?: return room to null
        val t = style.area
        val rows = t.half.indices.filter { t.top + it * t.step >= room.y1 && t.top + (it + 1) * t.step <= room.y2 }
        if (rows.isEmpty()) return room to null
        val first = rows.first(); val last = rows.last()
        val part = TextArea(t.cx, t.top + (first + last + 1) / 2f * t.step, t.top + first * t.step, t.step, t.half.copyOfRange(first, last + 1), t.jag)
        return room to BubbleStyle(style.role, style.size, style.fill, style.stroke, style.glow, style.slant, style.rotate, style.weight, style.paper, style.flat, part, style.fade, style.torn)
    }

    /** نصف سابق للمنطقة نفسها: معظمه داخلها. */
    private fun same(old: QuickRegion, r: QuickRegion) = old.id == r.id || r.box.contains(old.box) >= 0.5f || old.box.contains(r.box) >= 0.8f

    /**
     * بقية الفقاعة كما قُرئت وحدها: تلامس الحد، وكلها داخل مساحة الموصولة، ولا نص مستقل لها في الشريط. سطر مقصوص يُقرأ خربشة («OVEK IN PAVOR
     * OP») بصندوق يمتد إلى أسفل الفقاعة، فكان يبقى ويُترجم فوق الجملة كاملة.
     */
    private fun remnant(old: QuickRegion, r: QuickRegion, height: Int, side: String, strip: List<QuickRegion>, dy: Int, seen: Seen): Boolean {
        if (old.id == r.id || edgeOf(old, height) != side || r.area.contains(old.box) < 0.6f) return false
        val here = Box(old.box.x1, old.box.y1 + dy, old.box.x2, old.box.y2 + dy)
        fun on(b: Box) = b.contains(here) >= 0.5f || here.contains(b) >= 0.5f
        return seen.texts.none(::on) && strip.none { s -> s.status == "pending" && s.source.isNotEmpty() && s.source != r.source && on(s.box) }
    }

    /**
     * منطقة لم تُقرأ على الحد ظنها الكاشف نصًا لأنه رأى نصف فقاعة: الشريط يرى الفقاعة كاملة، ولا كلام له في هذا النصف (كله في الصورة
     * الأخرى)، أو ما يعبر الحد علامات وحدها. لا تُسأل عنها Luna ولا يُرسم عليها. ما قُرئ لا يُسقط هنا.
     */
    private fun empty(old: QuickRegion, height: Int, side: String, dy: Int, strip: List<QuickRegion>, cut: Int, seen: Seen): Boolean {
        if (!old.needsEyes || old.source.isNotEmpty() || edgeOf(old, height) != side) return false
        val here = Box(old.box.x1, old.box.y1 + dy, old.box.x2, old.box.y2 + dy)
        fun on(b: Box) = b.contains(here) >= 0.3f || here.contains(b) >= 0.5f
        if (seen.texts.any(::on) || strip.any { it.status != "skipped:no_text" && on(it.box) }) return false
        return strip.any { on(it.box) } || seen.bubbles.any { it.y1 < cut - 2 && it.y2 > cut + 2 && it.contains(here) >= 0.5f }
    }

    private fun page(p: QuickPage, regions: List<QuickRegion>) =
        QuickPage(p.pageHash, p.width, p.height, regions.sortedWith(compareBy({ it.box.y1 / 60 }, { -it.box.x1 })), p.detections, regions.sumOf { it.unclaimed })

    private fun place(r: QuickRegion, id: String, room: Pair<Box, BubbleStyle?>, dy: Int, height: Int): QuickRegion {
        fun Box.moved() = Box(x1, y1 + dy, x2, y2 + dy)
        fun Box.cut() = moved().let { Box(it.x1, it.y1.coerceIn(0, height), it.x2, it.y2.coerceIn(0, height)) }
        fun MaskBlob.cut(): MaskBlob {
            // ما خارج الصورة ليس حبرًا فيها
            val from = (y0 + dy).coerceIn(0, height - 1); val to = (y0 + dy + h).coerceIn(from + 1, height)
            return MaskBlob.of(MaskBlob.shifted(this, dy).into(ByteMask(w, to - from), x0, from), x0, from)
        }
        return QuickRegion(
            id = id, detected = r.detected.moved(), label = r.label, box = r.box.cut(), holder = r.holder?.cut(), score = r.score, kind = r.kind, source = r.source, confidence = r.confidence,
            failedLines = r.failedLines, retriedLines = r.retriedLines, status = r.status, flat = r.flat, area = room.first.moved(), ellipse = r.ellipse, paper = r.paper, inkColor = r.inkColor,
            inkLight = r.inkLight, glyphHeight = r.glyphHeight, lineReads = r.lineReads.mapNotNull { l -> l.box.cut().takeIf { it.h > 0 }?.let { OcrLine(it, l.text, l.confidence) } },
            unclaimed = r.unclaimed, note = r.note, ink = r.ink.cut(), bubble = r.bubble?.cut(), style = room.second?.shift(0, dy), shared = true, crop = r.crop, cover = r.cover, coverBox = r.coverBox?.moved(), coverRim = r.coverRim,
        )
    }
}
