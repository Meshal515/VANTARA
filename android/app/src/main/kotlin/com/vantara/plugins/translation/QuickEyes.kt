package com.vantara.plugins.translation

/**
 * نص لا يقرؤه الجهاز بثقة: كتابة غير لاتينية، خط يد، إنجليزي مشكوك فيه. لا يُسقط ولا يُخمَّن: تُؤخذ مقصوصته النظيفة
 * إلى ورقة واحدة مرقّمة تقرؤها Luna وتترجمها معًا. القارئ على الجهاز لاتيني، فكل ما ليس إنجليزيًا واضحًا يأتي هنا.
 */
internal object QuickEyes {
    /**
     * ارتفاع الحرف في الورقة: ما فوقه يُصغَّر إليه، وما دونه يبقى كما هو. قاس المترجم على Luna: حرف 24 بكسل مصغَّرًا إلى
     * 60% يرفع خطأ الكوري من 8.5% إلى 32%، وتكبير الصغير لا ينفع، والكلفة شبه ثابتة بالحجم.
     */
    const val GLYPH = 34
    const val MAX_CROPS = 24
    private const val WIDTH = 1024
    private const val HEIGHT = 2048

    // ── الحكم ──

    enum class Verdict { ENGLISH, NOTHING, EYES }

    /**
     * القارئ اللاتيني يقرأ الكورية «0171 OTOK?!» بثقة قد تبلغ 0.9، فالثقة وحدها لا تكفي: الكلمات تُشبه كلمات، والقصير
     * لا يُصدَّق إلا بثقة أعلى. [dots]: الحبر نقاط وحدها. [bubble]: داخل فقاعة، فالرقم فيها كلام.
     */
    fun judge(lines: List<OcrLine>, dots: Boolean, bubble: Boolean): Verdict {
        if (dots) return Verdict.NOTHING
        if (lines.isEmpty() || lines.any { it.text.isBlank() }) return Verdict.EYES
        if (lines.any { !fills(it) }) return Verdict.EYES
        // نص مائل بأسطر عدة: السطر الأفقي يأخذ من جاره، فتُقرأ الكلمات بغير ترتيبها وبثقة 0.95
        if (lines.zipWithNext().any { (a, b) -> minOf(a.box.y2, b.box.y2) - maxOf(a.box.y1, b.box.y1) > 0.3f * minOf(a.box.h, b.box.h) }) return Verdict.EYES
        val low = lines.minOf { it.confidence }; val mean = lines.map { it.confidence }.average()
        val text = lines.joinToString(" ") { it.text }
        if (text.none { it.isLetterOrDigit() }) return if (low >= 0.8f) Verdict.NOTHING else Verdict.EYES
        if (text.none { it.isLetter() }) return if (low >= 0.97f && !bubble && text.count { it.isDigit() } >= 2) Verdict.NOTHING else Verdict.EYES
        val words = text.split(' ').map { w -> w.trim { !it.isLetterOrDigit() } }.filter { it.isNotEmpty() }
        val like = words.map { wordlike(it) }.average()
        val short = text.count { it.isLetter() } < 6
        // «왜?» تُقرأ «H?» بثقة 0.99: حرف أو حرفان يُصدَّقان إن كانا كلمة إنجليزية فعلًا
        if (text.count { it.isLetter() } <= 2 && words.none { it.uppercase() in TINY }) return Verdict.EYES
        return if (low >= 0.8f && mean >= (if (short) 0.95 else 0.9) && like >= (if (short) 0.9 else 0.75)) Verdict.ENGLISH else Verdict.EYES
    }

    /** القارئ اللاتيني يسكت عمّا لا يعرفه: «当心!» تُقرأ «!» بثقة 0.999. ما قُرئ يملأ عرض السطر، وإلا ففيه ما لم يُقرأ. */
    private fun fills(l: OcrLine): Boolean {
        val letters = l.text.any { it.isLetter() }
        val n = l.text.sumOf { (if (it == '…') 3 else if (it == '—') 2 else 1).toInt() }
        return l.box.w <= maxOf(l.box.h, 8) * (if (letters) 1.4f else 0.95f) * n
    }

    private val TINY = "A I O NO OH AH UH EH HM MM HI GO OK SO WE IT ME MY DO UP IF IS IN ON YO HE BE OW EW HA HO MR MS OF TO AN AS AT BY OR US AM YA PA MA AW ER UM UG SH TV".split(' ').toSet()

    /**
     * فوق رسم قد يضيع من العزل بعض النص: «SO WHAT NOW?» قُرئت «WHAT» بثقة 1.0. صندوق الكاشف ضيّق على النص، فأسطر لا
     * تملؤه قراءة ناقصة.
     */
    fun partial(lines: List<Box>, box: Box): Boolean {
        if (lines.isEmpty()) return true
        val u = lines.reduce { a, b -> a.union(b) }
        return minOf(u.x2, box.x2) - maxOf(u.x1, box.x1) < box.w * 0.82f || minOf(u.y2, box.y2) - maxOf(u.y1, box.y1) < box.h * 0.7f
    }

    /**
     * نصف فقاعة قطعها طرف الصورة وكلامها كله في الصورة الأخرى: ورق متصل بالطرف ولا حبر داخله. كان يُرسل إلى Luna مقصوصةً لا تُقرأ فتكتب له
     * جملة الفقاعة نفسها، فيُرسم عربيها مرتين أو في غير مكانه (لقطات المالك، 1 يناير 2027). [top]: الطرف الأعلى، وإلا الأسفل.
     */
    fun hollow(img: RgbImage, box: Box, top: Boolean): Boolean {
        val pad = maxOf(6, box.w / 8)
        val w = Box(maxOf(0, box.x1 - pad), if (top) 0 else maxOf(0, box.y1 - pad), minOf(img.width, box.x2 + pad), if (top) minOf(img.height, box.y2 + pad) else img.height)
        if (w.w < 24 || w.h < 8) return false
        val row = if (top) 0 else w.h - 1; val sx = ((box.x1 + box.x2) / 2 - w.x1).coerceIn(0, w.w - 1)
        val seed = intArrayOf(img.r(w.x1 + sx, w.y1 + row), img.g(w.x1 + sx, w.y1 + row), img.b(w.x1 + sx, w.y1 + row))
        fun paper(x: Int, y: Int) = maxOf(Math.abs(img.r(w.x1 + x, w.y1 + y) - seed[0]), Math.abs(img.g(w.x1 + x, w.y1 + y) - seed[1]), Math.abs(img.b(w.x1 + x, w.y1 + y) - seed[2])) <= 30
        // 1 ورق الفقاعة من الطرف، و2 ما يُوصل إليه من خارجها. ما بقي داخلها: حبر
        val mark = ByteArray(w.w * w.h); val stack = IntArray(w.w * w.h); var n = 0
        fun fill(x: Int, y: Int, v: Byte) { if (x in 0 until w.w && y in 0 until w.h && mark[y * w.w + x].toInt() == 0 && (v.toInt() == 2 || paper(x, y))) { mark[y * w.w + x] = v; stack[n++] = y * w.w + x } }
        fun spread(v: Byte): Int { var c = 0; while (n > 0) { val i = stack[--n]; c++; val x = i % w.w; val y = i / w.w; fill(x - 1, y, v); fill(x + 1, y, v); fill(x, y - 1, v); fill(x, y + 1, v) }; return c }
        fill(sx, row, 1); val body = spread(1)
        // فقاعة مسننة يقصّها الحد عند رؤوسها: ورقها قليل من الصندوق، لكن وترها عند الطرف متصل وعريض. حرف قطعه الحد يكسر الوتر
        val chord = (0 until w.w).filter { mark[row * w.w + it].toInt() == 1 }
        val whole = chord.size >= (chord.last() - chord.first() + 1) * 0.97f && chord.size >= box.w * 0.5f && body >= chord.size * 4
        if (body < box.w * box.h * 0.4f && !whole) return false
        // فقاعة لها حدّ: ورق يبلغ جانبي النافذة هامش أو خلفية
        if ((0 until w.h).count { mark[it * w.w].toInt() == 1 || mark[it * w.w + w.w - 1].toInt() == 1 } > w.h / 8) return false
        for (y in 0 until w.h) { fill(0, y, 2); fill(w.w - 1, y, 2) }
        for (x in 0 until w.w) fill(x, if (top) w.h - 1 else 0, 2)
        // ما بجانب الفقاعة على الطرف نفسه خارجها أيضًا، أما بين طرفي وترها فحرف قطعه الحد
        for (x in 0 until w.w) if (x < chord.first() || x > chord.last()) fill(x, row, 2)
        spread(2)
        return mark.count { it.toInt() == 0 } <= maxOf(10, body / 900)
    }

    private fun wordlike(w: String): Float {
        val s = w.filter { it != '\'' && it != '’' && it != '-' && it != '.' && it != ',' }
        if (s.all { it.isDigit() }) return if (s.length >= 2) 1f else 0.5f
        if (s.any { it.isDigit() }) return if (Regex("\\d+(ST|ND|RD|TH|S|AM|PM|K|M)", RegexOption.IGNORE_CASE).matches(s)) 1f else 0f
        if (!s.all { it.isLetter() }) return 0f
        if (s.length == 1 && s.uppercase() !in TINY) return 0.3f
        // «aBc» خلط لا يكتبه أحد؛ «McCoy» و«eBay» قليلان وتكفيهما نسبة الجملة
        val flips = s.zipWithNext().count { (a, b) -> a.isLowerCase() && b.isUpperCase() }
        if (flips > 0) return 0.3f
        if (s.length >= 2 && s.uppercase().all { it in "SHMPFTKGRZ" }) return 1f // SHHH، HMPH، GRRR
        var run = 0; var most = 0
        for (c in s.uppercase()) { if (c in "AEIOUY" || !c.isLetter()) run = 0 else run++; most = maxOf(most, run) }
        return if (most >= 5) 0.4f else if (s.length >= 3 && s.uppercase().none { it in "AEIOUY" }) 0.6f else 1f
    }

    // ── أسطر بلا لغة ──

    /** [cores]: أسطر فُصلت وبينها خيوط، بلا الخيوط: منها يُقاس الحرف ولونه، أما [lines] ففيها كل الحبر. */
    class Layout(val lines: List<Box>, val glyph: Int, val vertical: Boolean, val cores: List<Box>? = null) {
        /** أسطر بارتفاع حرف لقياس الأسلوب: العمود خاناته، والأسطر المائلة المتداخلة أسطر مكوّناتها ([own]). وإلا بدا الحرف بطول العمود. */
        fun rows(own: List<Box>): List<Box> = when {
            vertical -> lines.flatMap { c -> val n = maxOf(1, Math.round(c.h / glyph.toFloat())); (0 until n).map { Box(c.x1, c.y1 + c.h * it / n, c.x2, c.y1 + c.h * (it + 1) / n) } }
            cores != null -> cores
            lines.any { it.h > glyph * 1.6f } && own.isNotEmpty() -> own
            else -> lines
        }
    }

    /** أسطر أو أعمدة من إسقاط الحبر نفسه: كل بكسل حبر داخل سطر، والمقطع الكوري أو الصيني لا يُقسم أجزاءً. [letter]: ارتفاع مكوّن الحبر. */
    fun layout(ink: ByteMask, x0: Int, y0: Int, letter: Int = Int.MAX_VALUE / 4): Layout? {
        val b = ink.bounds() ?: return null
        val solid = runs(ink, b, true); val rows = solid.flatMap { unstick(ink, b, it) }; val cols = runs(ink, b, false)
        val w = b[2] - b[0]; val h = b[3] - b[1]
        val vertical = when {
            rows.size == 1 -> h > w * 1.6f
            cols.size == 1 -> h > w * 2.2f
            // الفراغ بين الأسطر أوسع من الفراغ بين حروف السطر، أيًّا كان اتجاهه
            else -> gap(cols) > gap(rows) * 1.15f && h > w * 0.6f
        }
        val lines = (if (vertical) cols.asReversed() else rows).mapNotNull { (a, z) ->
            val part = if (vertical) ink.clipped(a, b[1], z, b[3]) else ink.clipped(b[0], a, b[2], z)
            part.bounds()?.let { Box(it[0] + x0, it[1] + y0, it[2] + x0, it[3] + y0) }
        }
        if (lines.isEmpty()) return null
        val cores = if (vertical || rows.size == solid.size) null else lines.map { core(ink, it, x0, y0) }
        val size = (cores ?: lines).map { if (vertical) it.w else it.h }.sorted()
        // أسطر مائلة تتداخل في الإسقاط فتبدو سطرًا واحدًا عاليًا: المقطع لا يزيد على ضعفي جزئه، وإلا صُغّر النص حتى لا يُقرأ
        return Layout(lines, minOf(size[size.size / 2], (letter * 2.2f).toInt()), vertical, cores)
    }

    /** السطر من أول صف كثيف إلى آخر صف كثيف: بلا ما يسيل منه وما يتطاير فوقه. */
    private fun core(m: ByteMask, l: Box, x0: Int, y0: Int): Box {
        val dense = IntArray(l.h) { y -> var n = 0; for (x in l.x1 until l.x2) if (m.data[(l.y1 - y0 + y) * m.width + x - x0].toInt() != 0) n++; n }
        val need = dense.sorted()[l.h * 3 / 4] * 0.4f
        return Box(l.x1, l.y1 + dense.indexOfFirst { it >= need }, l.x2, l.y1 + dense.indexOfLast { it >= need } + 1)
    }

    /**
     * سطران أو أكثر يصل بينهما خيط حبر (حرف مائل، خط ممزّق يسيل على ما تحته): الإسقاط يراهما سطرًا واحدًا بضعف الارتفاع، فتُصغَّر
     * المقصوصة إلى نصف مقاسها أو أقل. «ONE THOUSAND CAVALRYMEN!» وصلت إلى Luna بحرف ارتفاعه 12 بكسل فعادت بلا ترجمة (المالك، 31
     * ديسمبر 2026). ما بين السطرين خيوط لا تبلغ جزءًا من عشرة من كثافة السطر، وأنحف موضع داخل حرف (سيقان E وعنق S) أكثف من ذلك.
     */
    private fun unstick(m: ByteMask, b: IntArray, run: IntArray): List<IntArray> {
        val h = run[1] - run[0]
        if (h < 24 || b[2] - b[0] < h * 0.8f) return listOf(run)
        val dense = IntArray(h) { y -> var n = 0; for (x in b[0] until b[2]) if (m.data[(run[0] + y) * m.width + x].toInt() != 0) n++; n }
        val full = dense.sorted()[h * 3 / 4]; val edge = maxOf(1, h / 4)
        val at = (edge until h - edge).minByOrNull { y -> dense[y - 1] + dense[y] + dense[y + 1] } ?: return listOf(run)
        if (dense[at - 1] + dense[at] + dense[at + 1] > full * 3 * 0.07f) return listOf(run)
        if (minOf((0 until at).maxOf { dense[it] }, (at until h).maxOf { dense[it] }) < full * 0.5f) return listOf(run)
        return unstick(m, b, intArrayOf(run[0], run[0] + at)) + unstick(m, b, intArrayOf(run[0] + at, run[1]))
    }

    private fun gap(r: List<IntArray>) = if (r.size < 2) 0f else r.zipWithNext().map { (a, b) -> b[0] - a[1] }.average().toFloat()

    private fun runs(m: ByteMask, b: IntArray, rows: Boolean): List<IntArray> {
        val from = if (rows) b[1] else b[0]; val to = if (rows) b[3] else b[2]
        val on = BooleanArray(to - from)
        for (y in b[1] until b[3]) for (x in b[0] until b[2]) if (m.data[y * m.width + x].toInt() != 0) on[(if (rows) y else x) - from] = true
        val out = ArrayList<IntArray>()
        for (i in on.indices) if (on[i]) { if (out.isNotEmpty() && out.last()[1] == i + from) out.last()[1]++ else out.add(intArrayOf(i + from, i + from + 1)) }
        // جزء حرف (نقطة، حركة، ضلع مقطع) يلتحق بأقرب سطر
        val big = out.maxOf { it[1] - it[0] }
        var k = 0
        while (out.size > 1 && k < out.size) {
            if (out[k][1] - out[k][0] >= big * 0.45f) { k++; continue }
            val before = if (k > 0) out[k][0] - out[k - 1][1] else Int.MAX_VALUE; val after = if (k < out.size - 1) out[k + 1][0] - out[k][1] else Int.MAX_VALUE
            if (minOf(before, after) > big * 0.6f) { k++; continue }
            val i = if (before <= after) k - 1 else k
            out[i] = intArrayOf(out[i][0], out[i + 1][1]); out.removeAt(i + 1); k = maxOf(0, i)
        }
        return out
    }

    // ── المقصوصة ──

    /** مقصوصة مصغّرة: فوق الورق حبرها وحده على لونه (لا إطار ولا جار)، وفوق الرسم الصورة كما هي. */
    fun crop(img: RgbImage, ink: QuickInk.Result, box: Box, lay: Layout?): RgbImage {
        val gh = lay?.glyph ?: ink.glyphHeight
        val pad = maxOf(4, minOf(24, gh / 3))
        val b = (lay?.lines?.reduce { a, c -> a.union(c) }?.let { if (ink.paper == null) it.union(box) else it } ?: box)
            .let { Box(maxOf(0, it.x1 - pad), maxOf(0, it.y1 - pad), minOf(img.width, it.x2 + pad), minOf(img.height, it.y2 + pad)) }
        val out = img.crop(b.x1, b.y1, b.x2, b.y2)
        ink.paper?.let { paper ->
            val near = ink.ink.dilate(2)
            for (y in 0 until out.height) for (x in 0 until out.width) {
                val ix = b.x1 + x - ink.x0; val iy = b.y1 + y - ink.y0
                if (ix in 0 until near.width && iy in 0 until near.height && near.data[iy * near.width + ix].toInt() != 0) continue
                for (k in 0..2) out.data[(y * out.width + x) * 3 + k] = paper[k].toByte()
            }
        }
        val s = minOf(1f, GLYPH.toFloat() / maxOf(1, gh), (WIDTH - 60f) / out.width, 760f / out.height)
        return if (s >= 0.97f) out else shrink(out, maxOf(4, (out.width * s).toInt()), maxOf(4, (out.height * s).toInt()))
    }

    /** تصغير بمتوسط المساحة: حرف رفيع لا يختفي بين عيّنتين. */
    internal fun shrink(a: RgbImage, w: Int, h: Int): RgbImage {
        val out = ByteArray(w * h * 3)
        for (y in 0 until h) {
            val y0 = y * a.height / h; val y1 = maxOf(y0 + 1, (y + 1) * a.height / h)
            for (x in 0 until w) {
                val x0 = x * a.width / w; val x1 = maxOf(x0 + 1, (x + 1) * a.width / w)
                var r = 0; var g = 0; var b = 0
                for (yy in y0 until y1) for (xx in x0 until x1) { r += a.r(xx, yy); g += a.g(xx, yy); b += a.b(xx, yy) }
                val n = (y1 - y0) * (x1 - x0); val i = (y * w + x) * 3
                out[i] = (r / n).toByte(); out[i + 1] = (g / n).toByte(); out[i + 2] = (b / n).toByte()
            }
        }
        return RgbImage(w, h, out)
    }

    /** بصمة شكل الحبر، 144 بتًا (12×12) بستة وثلاثين رقمًا: مستقلة عن الموضع والمقاس. */
    fun print(ink: ByteMask): String {
        val b = ink.bounds() ?: return "0".repeat(36)
        val n = 12; val w = b[2] - b[0]; val h = b[3] - b[1]
        val sum = FloatArray(n * n)
        for (y in b[1] until b[3]) for (x in b[0] until b[2]) if (ink.data[y * ink.width + x].toInt() != 0) sum[(y - b[1]) * n / h * n + (x - b[0]) * n / w]++
        val cell = FloatArray(n * n) { i ->
            fun part(k: Int, len: Int) = ((k + 1) * len + n - 1) / n - (k * len + n - 1) / n
            sum[i] / maxOf(1, part(i / n, h) * part(i % n, w))
        }
        val mid = cell.sorted().let { (it[n * n / 2 - 1] + it[n * n / 2]) / 2 }
        return (0 until n * n / 4).joinToString("") { k -> var v = 0; for (j in 0..3) v = v * 2 + (if (cell[k * 4 + j] > mid) 1 else 0); v.toString(16) }
    }

    // ── الورقة ──

    class Sheet(val image: RgbImage, val numbers: Map<String, Int>)

    /** كل المقصوصات في ورقة واحدة بترتيبها، ورقم كل واحدة على يسارها. الزائد على السقف: الأصغر يبقى بلا رقم. */
    fun sheet(regions: List<QuickRegion>): Sheet? {
        val all = regions.filter { it.crop != null }
        if (all.isEmpty()) return null
        val chosen = if (all.size <= MAX_CROPS) all else all.sortedByDescending { it.box.area }.take(MAX_CROPS).toSet().let { s -> all.filter { it in s } }
        class Cell(val id: String, val n: Int, val x: Int, val y: Int, val img: RgbImage)
        val cells = ArrayList<Cell>(); val rules = ArrayList<Int>()
        var x = 0; var y = 0; var tall = 0; var wide = 0
        for (r in chosen) {
            val c = r.crop!!; val need = LABEL + c.width + GAP
            if (x > 0 && x + need > WIDTH) { y += tall + GAP; rules.add(y - GAP / 2); x = 0; tall = 0 }
            val high = maxOf(c.height, DIGIT_H)
            if (y + high > HEIGHT) break
            cells.add(Cell(r.id, cells.size + 1, x + LABEL, y + GAP / 2, c))
            x += need; tall = maxOf(tall, high); wide = maxOf(wide, x)
        }
        val out = RgbImage(wide, y + tall + GAP, ByteArray(wide * (y + tall + GAP) * 3) { -1 })
        for (c in cells) { out.paste(c.img, c.x, c.y); number(out, c.n, c.x - 8, c.y) }
        fun dot(px: Int, py: Int) { val i = (py * out.width + px) * 3; if (px in 0 until out.width && py in 0 until out.height) for (k in 0..2) out.data[i + k] = 120 }
        for (ry in rules) for (px in 0 until wide) dot(px, ry)
        for (c in cells) if (c.x > LABEL) for (py in c.y - 4 until c.y + maxOf(c.img.height, DIGIT_H) + 2) dot(c.x - LABEL, py)
        return Sheet(out, cells.associate { it.id to it.n })
    }

    private const val LABEL = 46
    private const val GAP = 14
    private const val DIGIT_H = 21
    /** أرقام 5×7. */
    private val DIGITS = arrayOf("0e11131519110e", "040c040404040e", "0e11010204081f", "1f02040201110e", "02060a121f0202", "1f101e0101110e", "0608101e11110e", "1f010204080808", "0e11110e11110e", "0e11110f01020c")

    /** الرقم منتهيًا عند [right]. */
    private fun number(out: RgbImage, n: Int, right: Int, y: Int) {
        val s = n.toString(); val z = 3
        for ((k, ch) in s.withIndex()) {
            val g = DIGITS[ch - '0']; val x0 = right - (s.length - k) * 6 * z + z
            for (row in 0 until 7) { val bits = g.substring(row * 2, row * 2 + 2).toInt(16)
                for (col in 0 until 5) if (bits shr (4 - col) and 1 == 1) for (dy in 0 until z) for (dx in 0 until z) {
                    val px = x0 + col * z + dx; val py = y + row * z + dy
                    if (px in 0 until out.width && py in 0 until out.height) for (c in 0..2) out.data[(py * out.width + px) * 3 + c] = 0
                } }
        }
    }
}
