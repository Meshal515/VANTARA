package com.vantara.plugins.translation

/**
 * عزل حبر النص وورقه وأسطره داخل نافذة صغيرة، بلا أي نموذج (المرحلة السريعة).
 *
 * الفكرة: الورق المسطّح مكوّن متصل بلون واحد، والحروف **ثقوب** فيه. فإطار الفقاعة وما خلفه لا يدخلان الحبر أبدًا
 * لأنهما ليسا ثقوبًا، ولا يلزم قناع حروف (CTD) ولا قناع فقاعة (YOLO-seg). ما لا يثبت أنه مسطّح يرجع `paper=null`،
 * فتُقرأ أسطره من الصورة نفسها ولا تُرسم فوقه طبقة.
 *
 * كل المصفوفات بحجم النافذة لا الصفحة: صفحة فيها 17 فقاعة لا تلمس الصورة كاملة 17 مرة.
 */
internal object QuickInk {
    /** إحداثيات كل شيء بكسلات الصورة؛ [ink] و[bubble] بحجم النافذة ومبدؤها (x0, y0). */
    class Result(
        val x0: Int, val y0: Int,
        val ink: ByteMask,
        /** داخل الورق (الثقوب مملوءة)، أو null: نص فوق رسم. */
        val bubble: ByteMask?,
        val paper: IntArray?,
        val lines: List<Box>,
        val glyphHeight: Int,
        /** حبر بحجم حرف داخل الفقاعة لم يُنسب لأي سطر. */
        val unclaimed: Int,
        val inkLight: Boolean,
        /** لماذا ليس مسطّحًا (للقياس). */
        val note: String = "flat",
        /** ورق متدرّج: لونه في كل موضع بلا حروف، شبكةً صغيرة تُمدّ على [toneBox]. */
        val tone: RgbImage? = null,
        val toneBox: Box? = null,
        /** عرض حافة الحرف وحدّه المرسوم كما قيس: المسح يبلغه، وإلا بقي خيط الحد الأبيض حول موضع كل حرف. */
        val rim: Int = 0,
    )

    class Comp(val label: Int, val x0: Int, val y0: Int, val x1: Int, val y1: Int, val area: Int) {
        val h get() = y1 - y0
        val w get() = x1 - x0
    }

    const val PAPER_TOL = 26
    private const val MIN_PAPER_SHARE = 0.42f

    /** اللون الغالب داخل الصندوق ونصيبه منه (تكميم 4 بت لكل قناة ثم متوسط ما حول القمة). */
    fun paperColor(img: RgbImage, b: Box, tol: Int = PAPER_TOL): Pair<IntArray, Float> {
        val hist = IntArray(4096)
        val d = img.data
        for (y in b.y1 until b.y2) {
            var i = (y * img.width + b.x1) * 3
            for (x in b.x1 until b.x2) {
                hist[((d[i].toInt() and 0xf0) shl 4) or (d[i + 1].toInt() and 0xf0) or ((d[i + 2].toInt() and 0xf0) shr 4)]++
                i += 3
            }
        }
        var best = 0
        for (k in hist.indices) if (hist[k] > hist[best]) best = k
        val c = intArrayOf(((best shr 8) and 15) * 16 + 8, ((best shr 4) and 15) * 16 + 8, (best and 15) * 16 + 8)
        var share = 0f
        repeat(3) {
            var r = 0L; var g = 0L; var bl = 0L; var n = 0L
            for (y in b.y1 until b.y2) {
                var i = (y * img.width + b.x1) * 3
                for (x in b.x1 until b.x2) {
                    val pr = d[i].toInt() and 0xff; val pg = d[i + 1].toInt() and 0xff; val pb = d[i + 2].toInt() and 0xff
                    if (Math.abs(pr - c[0]) <= tol && Math.abs(pg - c[1]) <= tol && Math.abs(pb - c[2]) <= tol) { r += pr; g += pg; bl += pb; n++ }
                    i += 3
                }
            }
            share = n.toFloat() / maxOf(1, b.area)
            if (n > 0) { c[0] = (r / n).toInt(); c[1] = (g / n).toInt(); c[2] = (bl / n).toInt() }
        }
        return c to share
    }

    /** مكوّنات متصلة بمكدّس أعداد (بلا صناديق Integer): أسرع بكثير على ART من ArrayDeque<Int>. */
    fun components(m: ByteMask, eight: Boolean): Pair<IntArray, List<Comp>> {
        val w = m.width; val h = m.height; val data = m.data
        val labels = IntArray(w * h); val out = ArrayList<Comp>(); val stack = IntArray(w * h)
        var next = 0
        for (s in data.indices) {
            if (data[s].toInt() == 0 || labels[s] != 0) continue
            next++
            var top = 0; stack[top++] = s; labels[s] = next
            var x0 = w; var y0 = h; var x1 = 0; var y1 = 0; var area = 0
            while (top > 0) {
                val p = stack[--top]; val x = p % w; val y = p / w
                area++
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
                for (dy in -1..1) {
                    val ny = y + dy
                    if (ny < 0 || ny >= h) continue
                    for (dx in -1..1) {
                        if ((dx == 0 && dy == 0) || (!eight && dx != 0 && dy != 0)) continue
                        val nx = x + dx
                        if (nx < 0 || nx >= w) continue
                        val q = ny * w + nx
                        if (data[q].toInt() != 0 && labels[q] == 0) { labels[q] = next; stack[top++] = q }
                    }
                }
            }
            out.add(Comp(next, x0, y0, x1 + 1, y1 + 1, area))
        }
        return labels to out
    }

    /**
     * @param text صندوق النص. @param window أقصى ما يُنظر فيه (صندوق الفقاعة، أو محيط النص).
     * @param others صناديق نص أخرى قد تشارك الفقاعة: حبرها ليس لنا.
     */
    fun of(img: RgbImage, text: Box, window: Box, others: List<Box>, bubble: Boolean = false): Result {
        val t = Box(text.x1.coerceIn(0, img.width - 1), text.y1.coerceIn(0, img.height - 1), text.x2.coerceIn(1, img.width), text.y2.coerceIn(1, img.height))
        val win = Box(maxOf(0, minOf(window.x1, t.x1 - 6)), maxOf(0, minOf(window.y1, t.y1 - 6)), minOf(img.width, maxOf(window.x2, t.x2 + 6)), minOf(img.height, maxOf(window.y2, t.y2 + 6)))
        val why = arrayOf("")
        return flat(img, t, win, others, why) ?: art(img, t, why[0], others, bubble)
    }

    private fun flat(img: RgbImage, t: Box, win: Box, others: List<Box>, why: Array<String>): Result? {
        fun no(reason: String): Result? { why[0] = reason; return null }
        val (color, share) = paperColor(img, t)
        if (share < MIN_PAPER_SHARE) return no("share")
        val w = win.w; val h = win.h
        val paper = ByteMask(w, h)
        val d = img.data
        for (y in 0 until h) {
            var i = ((win.y1 + y) * img.width + win.x1) * 3
            for (x in 0 until w) {
                if (Math.abs((d[i].toInt() and 0xff) - color[0]) <= PAPER_TOL && Math.abs((d[i + 1].toInt() and 0xff) - color[1]) <= PAPER_TOL && Math.abs((d[i + 2].toInt() and 0xff) - color[2]) <= PAPER_TOL) paper.data[y * w + x] = 1
                i += 3
            }
        }
        val (labels, comps) = components(paper, false)
        // مكوّن الورق: الأكثر حضورًا داخل صندوق النص
        val inBox = IntArray(comps.size + 1)
        val tx0 = t.x1 - win.x1; val ty0 = t.y1 - win.y1; val tx1 = t.x2 - win.x1; val ty1 = t.y2 - win.y1
        for (y in ty0 until ty1) for (x in tx0 until tx1) inBox[labels[y * w + x]]++
        var main = 0
        for (k in 1 until inBox.size) if (main == 0 || inBox[k] > inBox[main]) main = k
        if (main == 0 || inBox[main] < t.area * 0.34f) return no("component")
        // الخارج: كل ما يصل حدّ النافذة بلا عبور الورق. الباقي داخل الفقاعة (الورق وثقوبه)
        val outside = ByteMask(w, h); val stack = IntArray(w * h); var top = 0
        fun seed(p: Int) { if (labels[p] != main && outside.data[p].toInt() == 0) { outside.data[p] = 1; stack[top++] = p } }
        // فقاعة يقطعها طرف الصورة (الويبتون مقسوم صورًا): السطر الملامس للطرف نص لا إطار، فلا يُبذر منه «خارج»
        val inX = tx0 - 4..tx1 + 4; val inY = ty0 - 4..ty1 + 4
        for (x in 0 until w) { if (win.y1 > 0 || x !in inX) seed(x); if (win.y2 < img.height || x !in inX) seed((h - 1) * w + x) }
        for (y in 0 until h) { if (win.x1 > 0 || y !in inY) seed(y * w); if (win.x2 < img.width || y !in inY) seed(y * w + w - 1) }
        while (top > 0) {
            val p = stack[--top]; val x = p % w
            if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (p >= w) seed(p - w); if (p < w * (h - 1)) seed(p + w)
        }
        var covered = 0
        for (y in ty0 until ty1) for (x in tx0 until tx1) if (outside.data[y * w + x].toInt() == 0) covered++
        if (covered < t.area * 0.9f) return no("coverage")
        val bubble = ByteMask(w, h); val ink = ByteMask(w, h)
        for (i in bubble.data.indices) if (outside.data[i].toInt() == 0) { bubble.data[i] = 1; if (labels[i] != main && paper.data[i].toInt() == 0) ink.data[i] = 1 }
        val (il, ic) = components(ink, true)
        // حبر داخل صندوقنا (بهامش) يحدد حجم الحرف
        val pad = maxOf(4, minOf(16, t.h / 6))
        fun near(c: Comp, b: Box, p: Int) = c.x1 + win.x1 > b.x1 - p && c.x0 + win.x1 < b.x2 + p && c.y1 + win.y1 > b.y1 - p && c.y0 + win.y1 < b.y2 + p
        // إطار منقطع على صفحة بيضاء ثقب في الورق مثل الحروف: خط رفيع يحيط بالنص من جهتين أو أكثر ليس حرفًا
        fun frame(c: Comp): Boolean {
            var past = 0
            if (c.x0 + win.x1 < t.x1 - pad) past++; if (c.x1 + win.x1 > t.x2 + pad) past++
            if (c.y0 + win.y1 < t.y1 - pad) past++; if (c.y1 + win.y1 > t.y2 + pad) past++
            return past >= 2 && c.area < c.w * c.h * 0.3f
        }
        val own = ic.filter { near(it, t, pad) && !frame(it) && others.none { o -> center(it, win, o) && !center(it, win, t) } }
        val gh = glyphHeight(own) ?: return no("no_ink")
        val claimed = HashSet<Int>(); own.forEach { claimed.add(it.label) }
        // سطر فات الكاشف داخل الفقاعة نفسها: بحجم حروفنا وقريب من كتلتنا، يُضم سطرًا بعد سطر
        val texts = others + t
        val pending = ic.filter { it.label !in claimed && texts.none { o -> near(it, o, pad) } }.toMutableList()
        var grown = t; var moved = true
        while (moved) {
            moved = false
            val next = pending.iterator()
            while (next.hasNext()) {
                val c = next.next()
                if (c.h < gh * 0.45f || c.h > gh * 1.7f || c.w > gh * 4) continue
                val cb = Box(c.x0 + win.x1, c.y0 + win.y1, c.x1 + win.x1, c.y1 + win.y1)
                val gy = maxOf(0, maxOf(cb.y1 - grown.y2, grown.y1 - cb.y2)); val gx = maxOf(0, maxOf(cb.x1 - grown.x2, grown.x1 - cb.x2))
                if (gy <= gh * 1.3f && gx <= gh * 1.6f) { claimed.add(c.label); grown = grown.union(cb); next.remove(); moved = true }
            }
        }
        // نقوش الورق: مكوّنات كثيرة خارج صناديق النص (نقط شبكية، مطر، لطخات) تعني رسمًا لا ورقًا
        var strayArea = 0; var strayBig = 0; var freeArea = 0
        for (c in pending) { strayArea += c.area; if (c.area >= 10 && c.h >= maxOf(4, gh / 3) && c.h <= gh * 2.2f && c.w >= 2) strayBig++ }
        for (v in bubble.data) if (v.toInt() != 0) freeArea++
        freeArea -= t.area
        if (strayArea > maxOf(60, freeArea) * 0.035f && pending.size > 6) return no("texture")
        // لون الورق ثابت: التدرّج فوق رسم ليس ورقًا
        val tone = paperTone(img, win, labels, main, ink, gh) ?: color
        if (spread(img, win, labels, main, tone) > 7.5f) return no("spread")
        val keep = ByteMask(w, h)
        for (i in ink.data.indices) if (il[i] != 0 && il[i] in claimed) keep.data[i] = 1
        val letters = ic.filter { it.label in claimed }
        val first = lines(letters, gh, win)
        if (first.isEmpty()) return no("no_lines")
        // كلمة يلامسها خط من الرسم ليست ثقبًا في الورق فلا تُعدّ حبرًا: كانت تبقى وحدها بعد مسح بقية السطر
        val tint = IntArray(3); run { val s = LongArray(3); var n = 0; for (i in keep.data.indices) if (keep.data[i].toInt() != 0) { val p = ((win.y1 + i / w) * img.width + win.x1 + i % w) * 3; for (q in 0..2) s[q] += (d[p + q].toInt() and 255).toLong(); n++ }; for (q in 0..2) tint[q] = (s[q] / maxOf(1, n)).toInt() }
        var lost = 0; for (l in first) for (y in maxOf(0, l.y1 - win.y1) until minOf(h, l.y2 - win.y1)) for (x in maxOf(0, tx0 + 2) until minOf(w, tx1 - 2)) { val i = y * w + x; if (bubble.data[i].toInt() != 0) continue; val p = ((win.y1 + y) * img.width + win.x1 + x) * 3; if ((0..2).all { Math.abs((d[p + it].toInt() and 255) - tint[it]) <= 40 }) lost++ }
        if (lost > keep.count() * 0.15f) return no("cut")
        val attached = attached(img, bubble, keep, labels, main, t, win, gh, pad, first)
        val lines = if (attached.isEmpty()) first else {
            for ((m, _) in attached) for (i in m.data.indices) if (m.data[i].toInt() != 0) { keep.data[i] = 1; bubble.data[i] = 1 }
            lines(letters + attached.map { it.second }, gh, win)
        }
        val veil = shade(img, win, keep, bubble, labels, main, tone, lines, gh)
        return Result(win.x1, win.y1, keep, veil?.body ?: bubble, tone, lines, gh, strayBig, light(img, keep, win, color), tone = veil?.grid, toneBox = veil?.box, rim = veil?.rim ?: 0)
    }

    /** خانات الورق التي يخالف متوسطها لون الورق. */
    internal const val SHADED = 0.12f

    /**
     * فقاعة بيضاء شفافة يبان رسم خفيف من خلفها: متوسطها لون واحد فتُعدّ ورقًا، لكن مسحها بلون سادة يترك مستطيلًا فوق الرسم (لقطة المالك،
     * 1 يناير 2027). يُقاس كل موضع بعيد عن الحروف وحده لا المتوسط العام، وعندها تُمسح بلون كل موضع من جيرانه كالمتدرجة. null = لون واحد فعلًا.
     */
    private fun shade(img: RgbImage, win: Box, ink: ByteMask, bubble: ByteMask, labels: IntArray, main: Int, tone: IntArray, lines: List<Box>, gh: Int): Shade? {
        if (gh < 8) return null
        val w = win.w; val h = win.h; val far = ink.dilate(maxOf(4, gh / 2)); val cell = maxOf(4, gh / 3)
        var all = 0; var off = 0
        for (cy in 0 until h / cell) for (cx in 0 until w / cell) {
            val s = LongArray(3); var n = 0
            for (y in cy * cell until (cy + 1) * cell) for (x in cx * cell until (cx + 1) * cell) { val i = y * w + x
                if (labels[i] != main || far.data[i].toInt() != 0) continue
                val p = ((win.y1 + y) * img.width + win.x1 + x) * 3; for (q in 0..2) s[q] += (img.data[p + q].toInt() and 0xff).toLong(); n++ }
            if (n < cell * cell * 0.9f) continue
            all++; if ((0..2).any { Math.abs(s[it].toFloat() / n - tone[it]) > 6f }) off++
        }
        if (all < 12 || off < all * SHADED) return null
        // حدّ كل سطر من أعلاه ومن أسفله وحدهما: حدّ أبيض يظهر تحت السطر حيث اغمقّ التدرّج ولا يظهر فوقه، ومتوسط الاثنين كان يخفيه
        val body = body(img, win, bubble); val inner = body.erode(3); val rows = lines.sortedBy { it.y1 }
        val rim = rows.indices.maxOf { k ->
            val r = rows[k]; val a = if (k == 0) 0 else (rows[k - 1].y2 + r.y1) / 2 - win.y1; val b = if (k == rows.size - 1) h else (r.y2 + rows[k + 1].y1) / 2 - win.y1; val mid = (r.y1 + r.y2) / 2 - win.y1
            if (b <= a) 0 else ink.clipped(0, a, w, b).let { own -> maxOf(edge(img, win, own, gh, inner.clipped(0, a, w, mid)), edge(img, win, own, gh, inner.clipped(0, mid, w, b))) }
        } + 1
        val (grid, at) = field(img, win, ink.dilate(rim).also { near -> for (i in near.data.indices) if (body.data[i].toInt() == 0) near.data[i] = 1 }, gh)
        return Shade(grid, at, rim, body)
    }

    private class Shade(val grid: RgbImage, val box: Box, val rim: Int, val body: ByteMask)

    /**
     * جسم الفقاعة المتدرجة كاملًا: يُمدّ من ورقها ما دام اللون يتغير درجة درجة، ويقف عند الإطار. كان ينتهي حيث يغمقّ التدرّج عن لون أعلاها،
     * فيُملأ آخر سطر بلون أبيض ويبقى حدّ حروفه. يرجع الأصل إن سار على حدّ النافذة أو اتسع كثيرًا (تسرّب من إطار مموّه).
     */
    private fun body(img: RgbImage, win: Box, bubble: ByteMask): ByteMask {
        val w = bubble.width; val h = bubble.height; val out = ByteMask(w, h); System.arraycopy(bubble.data, 0, out.data, 0, out.data.size)
        val stack = IntArray(w * h); var n = 0; val from = bubble.count(); var size = from; var rim = 0
        for (i in out.data.indices) if (out.data[i].toInt() != 0) stack[n++] = i
        fun at(i: Int) = ((win.y1 + i / w) * img.width + win.x1 + i % w) * 3
        while (n > 0) {
            val i = stack[--n]; val x = i % w; val y = i / w; val p = at(i)
            for (j in intArrayOf(if (x > 0) i - 1 else -1, if (x < w - 1) i + 1 else -1, if (y > 0) i - w else -1, if (y < h - 1) i + w else -1)) if (j >= 0 && out.data[j].toInt() == 0) {
                val q = at(j); if ((0..2).any { Math.abs((img.data[p + it].toInt() and 0xff) - (img.data[q + it].toInt() and 0xff)) > 4 }) continue
                val jx = j % w; val jy = j / w; if ((jx == 0 || jy == 0 || jx == w - 1 || jy == h - 1) && ++rim > (w + h) * 0.12f) return bubble
                out.data[j] = 1; stack[n++] = j; if (++size > from * 1.8f) return bubble
            }
        }
        return filled(out) // حدّ حرف أبيض داخل الجزء المغمقّ جزيرة فيه
    }

    private data class Grid(val sum: FloatArray, val n: FloatArray, val w: Int, val h: Int, val cell: Int)

    /** متوسط لون كل خانة صغيرة مما لا يحجبه [near]. خانة أغلبها محجوب مجهولة: القليل الباقي منها هالة الحرف لا لون ما تحته. */
    private fun grid(img: RgbImage, win: Box, near: ByteMask, gh: Int): Grid {
        val w = near.width; val h = near.height; val c = maxOf(2, minOf(6, gh / 9)); val cw = (w + c - 1) / c; val ch = (h + c - 1) / c
        val sum = FloatArray(cw * ch * 3); val n = FloatArray(cw * ch)
        for (y in 0 until h) for (x in 0 until w) if (near.data[y * w + x].toInt() == 0) {
            val k = y / c * cw + x / c; val q = ((win.y1 + y) * img.width + win.x1 + x) * 3; n[k]++
            for (z in 0..2) sum[k * 3 + z] += (img.data[q + z].toInt() and 0xff).toFloat()
        }
        for (k in n.indices) { val room = minOf(c, w - k % cw * c) * minOf(c, h - k / cw * c)
            if (n[k] >= room * 0.5f) { for (z in 0..2) sum[k * 3 + z] /= n[k]; n[k] = 1f } else n[k] = 0f }
        // خانة معلومة وحيدة وسط المحجوب: رماديّ بقي داخل الحروف، لا ورق. كانت تلوّن ما حولها نقاطًا بعد المسح
        repeat(2) { val was = n.copyOf(); for (k in n.indices) { if (was[k] == 0f) continue; val x = k % cw; val y = k / cw; var near = 0; var all = 0
            for (dy in -1..1) for (dx in -1..1) if ((dx != 0 || dy != 0) && x + dx in 0 until cw && y + dy in 0 until ch) { all++; if (was[(y + dy) * cw + x + dx] > 0f) near++ }; if (near * 2 < all) n[k] = 0f } }
        return Grid(sum, n, cw, ch, c)
    }

    /** لون كل موضع من جيرانه غير المحجوبين: شبكة صغيرة وصندوقها. */
    private fun field(img: RgbImage, win: Box, near: ByteMask, gh: Int): Pair<RgbImage, Box> {
        val (sum, n, cw, ch, c) = grid(img, win, near, gh)
        across(sum, n, cw, ch)
        return RgbImage(cw, ch, ByteArray(cw * ch * 3) { sum[it].toInt().coerceIn(0, 255).toByte() }) to Box(win.x1, win.y1, win.x1 + cw * c, win.y1 + ch * c)
    }

    /**
     * حرف لامس إطار الفقاعة: اتصل بالخارج فلم يعد ثقبًا، فيسقط من القراءة ويبقى أصله بجانب العربي. يظهر نتوءًا في داخل
     * الفقاعة يملؤه الإغلاق، والإطار الأملس لا نتوء فيه. لا يُقبل إلا بحجم حرف وعلى امتداد سطر مقروء وداخل صندوق النص،
     * وبلون حروفه وسُمكها: خصر فقاعة من فصّين يدخله الرسم من خلفها.
     */
    private fun attached(img: RgbImage, bubble: ByteMask, letters: ByteMask, labels: IntArray, main: Int, t: Box, win: Box, gh: Int, pad: Int, lines: List<Box>): List<Pair<ByteMask, Comp>> {
        val w = win.w; val h = win.h
        fun dark(i: Int) = bubble.data[i].toInt() == 0 && labels[i] != main
        val x0 = maxOf(0, t.x1 - win.x1 - pad); val x1 = minOf(w, t.x2 - win.x1 + pad)
        var n = 0
        for (l in lines) for (y in maxOf(0, l.y1 - win.y1) until minOf(h, l.y2 - win.y1)) for (x in x0 until x1) if (dark(y * w + x)) n++
        if (n < gh * gh / 12) return emptyList()
        val r = maxOf(3, gh * 7 / 10) // يملأ نتوءًا بارتفاع حرف كبير كامل («UP» في آخر السطر)
        // الإغلاق على لوحة أوسع: حافة النافذة ليست حافة الفقاعة
        val wide = ByteMask(w + 2 * r, h + 2 * r)
        for (y in 0 until h) System.arraycopy(bubble.data, y * w, wide.data, (y + r) * wide.width + r, w)
        val closed = wide.dilate(r).erode(r)
        val notch = ByteMask(w, h)
        for (y in 0 until h) for (x in x0 until x1) if (dark(y * w + x) && closed.data[(y + r) * wide.width + x + r].toInt() != 0) notch.data[y * w + x] = 1
        val (lab, comps) = components(notch, true)
        return comps.filter { c ->
            c.h >= gh * 0.45f && c.h <= gh * 1.6f && c.w >= gh * 0.25f && c.w <= gh * 2 && c.area >= c.w * c.h * 0.2f && lines.any { l ->
                val ly0 = l.y1 - win.y1; val ly1 = l.y2 - win.y1
                minOf(ly1, c.y1) - maxOf(ly0, c.y0) >= 0.6f * minOf(ly1 - ly0, c.h) && maxOf(l.x1 - win.x1 - c.x1, c.x0 - (l.x2 - win.x1)) <= gh * 1.2f
            }
        }.map { c -> ByteMask(w, h).also { m -> for (y in c.y0 until c.y1) for (x in c.x0 until c.x1) if (lab[y * w + x] == c.label) m.data[y * w + x] = 1 } to c }
            .let { found ->
                if (found.isEmpty()) return found
                fun tint(m: ByteMask): IntArray { val v = LongArray(3); var k = 0; for (i in m.data.indices) if (m.data[i].toInt() != 0) { val p = ((win.y1 + i / w) * img.width + win.x1 + i % w) * 3; for (q in 0..2) v[q] += (img.data[p + q].toInt() and 0xff).toLong(); k++ }; return IntArray(3) { (v[it] / maxOf(1, k)).toInt() } }
                val own = tint(letters)
                found.filter { (m, _) -> tint(m).let { t -> (0..2).all { Math.abs(t[it] - own[it]) <= 48 } } && !m.erode(maxOf(2, gh / 5)).any() }
            }
    }

    /** لون الورق للتعبئة: وسيط ورق بعيد عن أي حبر. قرب الحروف هالة JPEG تُغمّقه درجات فيبدو حول العربي مستطيل باهت. */
    private fun paperTone(img: RgbImage, win: Box, labels: IntArray, main: Int, ink: ByteMask, gh: Int): IntArray? {
        val far = ink.dilate(maxOf(3, (gh * 0.35f).toInt()))
        val hist = Array(3) { IntArray(256) }; var n = 0
        for (i in labels.indices) if (labels[i] == main && far.data[i].toInt() == 0) {
            val p = ((win.y1 + i / win.w) * img.width + win.x1 + i % win.w) * 3
            for (c in 0..2) hist[c][img.data[p + c].toInt() and 0xff]++
            n++
        }
        if (n < 50) return null
        return IntArray(3) { c -> var sum = 0; hist[c].indexOfFirst { sum += it; sum * 2 >= n } }
    }

    private fun center(c: Comp, win: Box, b: Box): Boolean {
        val x = (c.x0 + c.x1) / 2 + win.x1; val y = (c.y0 + c.y1) / 2 + win.y1
        return x >= b.x1 && x < b.x2 && y >= b.y1 && y < b.y2
    }

    private fun spread(img: RgbImage, win: Box, labels: IntArray, main: Int, color: IntArray): Float {
        var sum = 0L; var n = 0
        for (y in 0 until win.h step 2) for (x in 0 until win.w step 2) {
            if (labels[y * win.w + x] != main) continue
            val p = ((win.y1 + y) * img.width + win.x1 + x) * 3
            sum += Math.abs((img.data[p].toInt() and 0xff) - color[0]) + Math.abs((img.data[p + 1].toInt() and 0xff) - color[1]) + Math.abs((img.data[p + 2].toInt() and 0xff) - color[2])
            n++
        }
        return if (n == 0) 99f else sum / 3f / n
    }

    private fun luma(d: ByteArray, i: Int) = (299 * (d[i].toInt() and 0xff) + 587 * (d[i + 1].toInt() and 0xff) + 114 * (d[i + 2].toInt() and 0xff)) / 1000

    private fun light(img: RgbImage, ink: ByteMask, win: Box, paper: IntArray): Boolean {
        var s = 0L; var n = 0L
        for (y in 0 until win.h) for (x in 0 until win.w) if (ink.data[y * win.w + x].toInt() != 0) { s += luma(img.data, ((win.y1 + y) * img.width + win.x1 + x) * 3); n++ }
        return n > 0 && s / n > (299 * paper[0] + 587 * paper[1] + 114 * paper[2]) / 1000
    }

    /** ارتفاع الحرف الكبير: وسيط المكوّنات التي ليست نقطًا ولا فواصل. */
    fun glyphHeight(comps: List<Comp>): Int? {
        val hs = comps.filter { it.area >= 6 && it.h >= 5 }.map { it.h }.sorted()
        if (hs.isEmpty()) return null
        val hi = hs[(hs.size * 3) / 4]
        val real = hs.filter { it >= hi * 0.55f && it <= hi * 1.6f }
        return if (real.isEmpty()) hi else real[real.size / 2]
    }

    /**
     * أسطر من المكوّنات: الحروف الكبيرة تُجمع بالتداخل الرأسي مع **نواة** السطر، ثم تُلحق النقط والفواصل بأقرب سطر.
     * الإسقاط الأفقي (القديم) يدمج سطرين يلمس بينهما حرف أو إطار، فتُقرأ كلمتان فوق بعضهما كلمة واحدة.
     */
    fun lines(comps: List<Comp>, gh: Int, win: Box): List<Box> {
        class Line(var c0: Float, var c1: Float, var n: Int) { val items = ArrayList<Comp>() }
        val out = ArrayList<Line>()
        val big = comps.filter { it.h >= gh * 0.6f && it.h <= gh * 1.75f }.sortedBy { it.y0 + it.y1 }
        for (c in big) {
            val hit = out.maxByOrNull { minOf(it.c1, c.y1.toFloat()) - maxOf(it.c0, c.y0.toFloat()) }
            val overlap = if (hit == null) 0f else minOf(hit.c1, c.y1.toFloat()) - maxOf(hit.c0, c.y0.toFloat())
            if (hit != null && overlap >= 0.5f * minOf(hit.c1 - hit.c0, c.h.toFloat())) {
                hit.c0 = (hit.c0 * hit.n + c.y0) / (hit.n + 1); hit.c1 = (hit.c1 * hit.n + c.y1) / (hit.n + 1); hit.n++; hit.items.add(c)
            } else out.add(Line(c.y0.toFloat(), c.y1.toFloat(), 1).also { it.items.add(c) })
        }
        if (out.isEmpty()) return emptyList()
        // فاصلة عليا في نص صغير تبلغ ارتفاع الحرف الصغير: علامة وحدها بجوار سطر ليست سطرًا
        fun mark(l: Line) = l.n == 1 && l.items[0].let { it.w <= gh * 0.5f && it.h <= gh * 0.8f }
        for (l in out.filter { mark(it) }) {
            val c = l.items[0]; val cy = (c.y0 + c.y1) / 2f
            val to = out.filter { it !== l && !mark(it) && c.x1 > it.items.minOf { i -> i.x0 } - gh && c.x0 < it.items.maxOf { i -> i.x1 } + gh }.minByOrNull { if (cy in it.c0..it.c1) 0f else minOf(Math.abs(cy - it.c0), Math.abs(cy - it.c1)) } ?: continue
            if (minOf(Math.abs(cy - to.c0), Math.abs(cy - to.c1)) <= gh * 0.6f || cy in to.c0..to.c1) { to.items.add(c); out.remove(l) }
        }
        for (c in comps) {
            if (c.h > gh * 1.75f) {
                // حرفان ملتصقان عبر سطرين: يمدّان كل سطر يمرّان به أفقيًا، ولا يدمجانهما
                for (l in out) if (minOf(l.c1, c.y1.toFloat()) - maxOf(l.c0, c.y0.toFloat()) >= gh * 0.5f && c.w <= gh * 3) l.items.add(Comp(0, c.x0, l.c0.toInt(), c.x1, l.c1.toInt(), c.area))
            } else if (c.h < gh * 0.6f) {
                val cy = (c.y0 + c.y1) / 2f
                fun away(l: Line) = if (cy in l.c0..l.c1) 0f else minOf(Math.abs(cy - l.c0), Math.abs(cy - l.c1))
                val best = out.minByOrNull { away(it) }!!
                if (away(best) <= gh * 0.6f) best.items.add(c)
            }
        }
        return out.filter { l -> l.items.sumOf { it.area } >= 12 }.sortedBy { it.c0 }.map { l ->
            Box(l.items.minOf { it.x0 } + win.x1, l.items.minOf { it.y0 } + win.y1, l.items.maxOf { it.x1 } + win.x1, l.items.maxOf { it.y1 } + win.y1)
        }
    }

    /**
     * الأسطر حين لا يُعرف داخل الفقاعة: ما يدخل من زاوية الصندوق (يلمس ضلعين متجاورين) بعيدًا عن حروف سطره قطعة إطار،
     * فلا يمد السطر إليه. الملاصق لحرف حرفٌ، وما لا سطر عند ارتفاعه يبقى سطره إلا خطًا رفيعًا.
     */
    fun cornerLines(comps: List<Comp>, gh: Int, win: Box, edge: Box): List<Box> {
        val (corner, rest) = comps.partition { (it.x0 <= edge.x1 || it.x1 >= edge.x2) && (it.y0 <= edge.y1 || it.y1 >= edge.y2) }
        val ls = lines(rest, gh, win)
        if (corner.isEmpty()) return ls
        val keep = corner.filter { c ->
            val row = ls.filter { it.w >= gh * 2 && minOf(it.y2 - win.y1, c.y1) - maxOf(it.y1 - win.y1, c.y0) >= c.h * 0.4f }
            (row.isEmpty() && (rest.isEmpty() || c.area >= c.w * c.h * 0.5f)) || row.any { maxOf(it.x1 - win.x1 - c.x1, c.x0 - (it.x2 - win.x1)) <= gh }
        }
        return if (keep.isEmpty()) ls else lines(rest + keep, gh, win)
    }

    /** صف نقاط وحده («...»): قارئ الأسطر يراه أرقامًا، ولا شيء فيه يُترجم. */
    fun onlyDots(ink: ByteMask): Boolean {
        val cs = components(ink, true).second
        if (cs.size !in 1..8) return false
        val h = cs.maxOf { it.h }
        return cs.all { it.w <= h * 1.4f && it.h >= h * 0.6f && it.area >= it.w * it.h * 0.62f && it.w >= it.h * 0.6f } && cs.maxOf { it.y0 } - cs.minOf { it.y0 } <= h && h <= 40
    }

    /**
     * فقاعة شفافة أو متدرّجة: لا لون واحد لورقها، فلا تغطية بلون، وكانت تبقى بالإنجليزية حتى الصورة النهائية. هنا ما تحت
     * الحروف من بكسلات جيرانها غير الحبر: [Result.tone] صورة صغيرة تُمدّ على الأسطر. [dark]: كل ما هو بلون الحبر في النافذة.
     * null = في الصندوق كثير بلون الحبر خارج الأسطر (رسم أو نقش): لا نغطي ما لا نعرف أنه نص.
     */
    private fun veil(img: RgbImage, t: Box, r: Result, dark: ByteMask, others: List<Box>, bubble: Boolean): Result? {
        val w = dark.width; val h = dark.height; val win = Box(r.x0, r.y0, r.x0 + w, r.y0 + h); val gh = r.glyphHeight
        if (r.lines.isEmpty() || gh < 8) return null
        val (lab, comps) = components(dark, true); val by = arrayOfNulls<Comp>(comps.size + 1); comps.forEach { by[it.label] = it }
        // نقطة وفاصلة ونقش حرف: كل ما بلون الحبر في امتداد السطر، إلا ما دخل من خارج الصندوق
        val reach = gh / 3
        fun own(c: Comp) = !(c.x0 == 0 || c.y0 == 0 || c.x1 == w || c.y1 == h) && c.h <= gh * 1.8f && c.w <= gh * 9 && r.lines.any { l -> c.x1 + win.x1 > l.x1 - gh && c.x0 + win.x1 < l.x2 + gh && c.y1 + win.y1 > l.y1 - reach && c.y0 + win.y1 < l.y2 + reach } && others.none { center(c, win, it) }
        // حرف أو سطر من مقطع واحد أفلت من الأسطر: داخل صندوق النص، بمقاس الحروف ولونها، وقليل قياسًا بها
        val page = r.lines.let { ls -> val m = ByteMask(w, h); for (i in lab.indices) if (lab[i] != 0 && own(by[lab[i]]!!)) m.data[i] = 1; beside(img, win, m) }
        val sure = comps.filter { own(it) && sits(img, win, lab, it, w, h, page) }; val known = sure.map { it.label }.toHashSet()
        val loose = comps.filter { c -> c.label !in known && !(c.x0 == 0 || c.y0 == 0 || c.x1 == w || c.y1 == h) && center(c, win, t) && c.h >= gh * 0.3f && c.h <= gh * 1.6f && c.w <= gh * 3 && others.none { center(c, win, it) } }
        if (loose.sumOf { it.area } > sure.sumOf { it.area } * 0.4f) return null
        val ok = (sure + loose).map { it.label }.toHashSet()
        val ink = ByteMask(w, h); var inked = 0; var stray = 0
        for (i in lab.indices) if (lab[i] != 0) { if (lab[i] in ok) { ink.data[i] = 1; inked++ } else { val x = i % w + win.x1; val y = i / w + win.y1; if (r.lines.any { x >= it.x1 && x < it.x2 && y >= it.y1 && y < it.y2 }) stray++ } }
        if (inked < t.area * 0.02f || stray > inked * 0.12f) return null
        // الجملة كلها أو لا شيء: كلمة بلون الحبر في صندوق النص لم تُحسب منه تعني أننا لم نفهمه، فللصورة النهائية قناعها. ونقاط السطر الصغيرة منه
        val left = comps.filter { it.label !in ok && center(it, win, t) }
        if (left.filter { it.h >= gh * 0.5f && it.h <= gh * 2.5f }.sumOf { it.area } > inked * 0.1f) return null
        val dots = left.filter { it.h < gh * 0.5f && it.w < gh && r.lines.any { l -> it.y1 + win.y1 > l.y1 - gh / 2 && it.y0 + win.y1 < l.y2 + gh / 2 && it.x1 + win.x1 > l.x1 - gh && it.x0 + win.x1 < l.x2 + gh } }.map { it.label }.toHashSet()
        if (dots.isNotEmpty()) for (i in lab.indices) if (lab[i] in dots) ink.data[i] = 1
        val lines = lines(comps.filter { it.label in ok }, gh, win)
        if (lines.isEmpty() || lines.size < r.lines.size) return null
        // حافة الحرف وحدّه الأبيض ليسا خلفية
        val whole = filled(ink); val rim = edge(img, win, whole, gh); val (sum, n, cw, ch, c) = grid(img, win, whole.dilate(rim), gh)
        // كلام بلا فقاعة فوق رسم: يُغطى فورًا فقط إن كان ما حوله هادئًا يُقدَّر من جيرانه؛ وإلا فالصورة النهائية
        if (!bubble && rough(sum, n, cw, ch) > CALM) return null
        across(sum, n, cw, ch, beside(img, win, whole))
        val tone = RgbImage(cw, ch, ByteArray(cw * ch * 3) { sum[it].toInt().coerceIn(0, 255).toByte() })
        // ما قُرئ حدُّ الحرف وحده وباطنه لون آخر: الحرف كله حبر، وإلا مُسح الحدّ وبقي الباطن. فراغ «O» بلون ما تحتها فلا يُضم
        var inner = 0; var apart = 0L
        for (i in ink.data.indices) if (ink.data[i].toInt() == 0 && whole.data[i].toInt() != 0) { val x = i % w; val y = i / w; val q = ((win.y1 + y) * img.width + win.x1 + x) * 3; val k = (y / c * cw + x / c) * 3
            inner++; apart += (0..2).maxOf { Math.abs((img.data[q + it].toInt() and 0xff) - (tone.data[k + it].toInt() and 0xff)) } }
        val letters = if (inner > inked * 0.25f && apart > inner * 6L) whole else ink
        return Result(r.x0, r.y0, letters, null, null, lines, gh, 0, r.inkLight, "soft:" + r.note, tone, Box(win.x1, win.y1, win.x1 + cw * c, win.y1 + ch * c), rim)
    }

    private const val CALM = 9f
    /** حدّ أبيض على ورق شبه أبيض يخالفه بست درجات: كان يُعدّ ورقًا عند تسع. */
    private const val RIM = 4f

    /** عرض حافة الحرف وحدّه المرسوم حوله: يُوسَّع القناع ما دام لون الحلقة التالية يخالف ما بعدها، حتى ثلث الحرف. */
    /** [within]: داخل الفقاعة وحده. إطارها قرب حرف طرفي كان يُعدّ من حدّ الحرف فيتسع المسح حتى يأكله. */
    internal fun edge(img: RgbImage, win: Box, ink: ByteMask, gh: Int, within: ByteMask? = null): Int {
        // الحدّ المرسوم بكسلات معدودة ولو كان الحرف بطول لوحة: نسبة من طوله كانت تمسح نصف الصفحة حول عنوان كبير
        val first = (gh / 7).coerceIn(2, 8); val step = (gh / 14).coerceIn(1, 3); val most = maxOf(first, minOf(gh / 3, 20))
        fun ring(a: ByteMask, b: ByteMask): FloatArray { val v = FloatArray(3); var k = 0
            for (i in a.data.indices) if (b.data[i].toInt() != 0 && a.data[i].toInt() == 0 && (within == null || within.data[i].toInt() != 0)) { val p = ((win.y1 + i / a.width) * img.width + win.x1 + i % a.width) * 3; for (q in 0..2) v[q] += (img.data[p + q].toInt() and 0xff).toFloat(); k++ }
            return if (k == 0) floatArrayOf(-1f, 0f, 0f) else FloatArray(3) { v[it] / k } }
        var r = first; var a = ink.dilate(r)
        while (r < most) {
            val b = ink.dilate(r + step); val c = ink.dilate(r + step * 3); val x = ring(a, b); val y = ring(b, c)
            if (x[0] < 0 || y[0] < 0 || (0..2).maxOf { Math.abs(x[it] - y[it]) } < (if (within == null) 9f else RIM)) break
            r += step; a = b
        }
        return r
    }

    /**
     * كلام بلا فقاعة فوق رسم قد يرى الكاشف سطرًا منه أو وسط كلمته. يُمدّ الصندوق إلى حروف باللون والمقاس نفسيهما: ملاصقة
     * على السطر، أو سطر كامل فوقه أو تحته. [r]: حبر الصندوق الأول.
     */
    fun reach(img: RgbImage, t: Box, r: Result, others: List<Box>): Box {
        val gh = r.glyphHeight; if (r.lines.isEmpty() || gh < 9 || !r.ink.any()) return t
        val c = IntArray(3); var n = 0; val sum = LongArray(3)
        for (i in r.ink.data.indices) if (r.ink.data[i].toInt() != 0) { val p = ((r.y0 + i / r.ink.width) * img.width + r.x0 + i % r.ink.width) * 3; for (q in 0..2) sum[q] += (img.data[p + q].toInt() and 0xff).toLong(); n++ }
        for (q in 0..2) c[q] = (sum[q] / n).toInt()
        val win = Box(maxOf(0, t.x1 - gh * 8), maxOf(0, t.y1 - gh * 4), minOf(img.width, t.x2 + gh * 8), minOf(img.height, t.y2 + gh * 4)); val w = win.w; val h = win.h
        val m = ByteMask(w, h)
        for (y in 0 until h) for (x in 0 until w) { val p = ((win.y1 + y) * img.width + win.x1 + x) * 3; if ((0..2).all { Math.abs((img.data[p + it].toInt() and 0xff) - c[it]) <= 40 }) m.data[y * w + x] = 1 }
        val free = components(m, true).second.filter { it.h >= gh * 0.55f && it.h <= gh * 1.5f && it.w <= gh * 3 && it.area >= gh && it.x0 > 0 && it.y0 > 0 && it.x1 < w && it.y1 < h && it.area < it.w * it.h * 0.85f || it.h in gh / 2..gh * 3 / 2 && it.w in 2..gh / 2 }
            .map { Box(it.x0 + win.x1, it.y0 + win.y1, it.x1 + win.x1, it.y1 + win.y1) }.filter { b -> others.none { it.contains(b) > 0f || b.contains(it) > 0f } }.toMutableList()
        val rows = r.lines.toMutableList(); var grew = true
        fun side(a: Box, b: Box) = maxOf(a.x1 - b.x2, b.x1 - a.x2)
        while (grew) {
            grew = false
            for (i in rows.indices) { val it = free.iterator(); while (it.hasNext()) { val b = it.next(); val l = rows[i]
                if (minOf(l.y2, b.y2) - maxOf(l.y1, b.y1) >= 0.6f * minOf(l.h, b.h) && side(l, b) <= gh * 0.8f) { if (l.contains(b) < 1f) { rows[i] = l.union(b); grew = true }; it.remove() } } }
            val all = rows.reduce { a, b -> a.union(b) }
            val near = free.filter { b -> val gap = maxOf(b.y1 - all.y2, all.y1 - b.y2); gap in 0..gh && side(all, b) < 0 }
            for (seed in near) {
                val row = free.filter { b -> minOf(seed.y2, b.y2) - maxOf(seed.y1, b.y1) >= 0.6f * minOf(seed.h, b.h) }.sortedBy { it.x1 }
                // حروف متتالية بلا فراغ كبير، وأكثر من واحد: قطعة رسم وحيدة ليست سطرًا
                val run = arrayListOf(seed); for (b in row) if (b !== seed && run.any { side(it, b) <= gh * 0.8f }) run.add(b)
                if (run.size < 2) continue
                val l = run.reduce { a, b -> a.union(b) }; if (l.h > gh * 1.7f || l.w < gh * 1.2f || l.x1 < all.x1 - gh * 4 && l.x2 > all.x2 + gh * 4) continue
                rows.add(l); free.removeAll(run.toSet()); grew = rows.size < 12; break
            }
        }
        val all = rows.fold(t) { a, b -> a.union(b) }
        // نقطة «!» و«؟» والنقاط الثلاث تحت آخر سطر: أصغر من أن تكون سطرًا، وصندوق الكاشف يقصّها فتبقى وحدها بعد المسح
        val dots = components(m, true).second.filter { it.h <= gh * 0.5f && it.w <= gh * 0.6f && it.area >= 4 && it.x0 > 0 && it.y0 > 0 && it.x1 < w && it.y1 < h }.map { Box(it.x0 + win.x1, it.y0 + win.y1, it.x1 + win.x1, it.y1 + win.y1) }
            .filter { b -> b.y2 > all.y2 && b.y1 - all.y2 <= gh * 0.45f && rows.any { l -> l.y2 >= all.y2 - gh * 0.5f && b.x1 >= l.x1 - gh * 0.3f && b.x2 <= l.x2 + gh * 0.8f } && others.none { it.contains(b) > 0f } }
        return if (dots.size in 1..6) dots.fold(all) { a, b -> a.union(b) } else all
    }

    /** القناع وما يحيط به كاملًا: كل ما لا يُبلغ من حافة النافذة. */
    private fun filled(m: ByteMask): ByteMask {
        val w = m.width; val h = m.height; val out = ByteMask(w, h); val stack = IntArray(w * h); var n = 0
        fun go(i: Int) { if (m.data[i].toInt() == 0 && out.data[i].toInt() == 0) { out.data[i] = 1; stack[n++] = i } }
        for (x in 0 until w) { go(x); go((h - 1) * w + x) }; for (y in 0 until h) { go(y * w); go(y * w + w - 1) }
        while (n > 0) { val i = stack[--n]; val x = i % w; if (x > 0) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < w * (h - 1)) go(i + w) }
        for (i in out.data.indices) out.data[i] = if (out.data[i].toInt() == 0) 1 else 0
        return out
    }

    /** ما يلاصق القطعة هو ما يلاصق بقية الحروف: خشب الجدار وإطار اللوحة بلون الحبر، لكنهما على غير ورق الكلام. */
    private fun sits(img: RgbImage, win: Box, lab: IntArray, c: Comp, w: Int, h: Int, page: FloatArray?): Boolean {
        if (page == null) return true
        var n = 0; var off = 0
        for (y in maxOf(0, c.y0 - 3) until minOf(h, c.y1 + 3)) for (x in maxOf(0, c.x0 - 3) until minOf(w, c.x1 + 3)) { if (lab[y * w + x] != 0) continue
            var near = false; for ((dx, dy) in BESIDE) { val nx = x + dx; val ny = y + dy; if (nx in 0 until w && ny in 0 until h && lab[ny * w + nx] == c.label) near = true }
            if (!near) continue
            val p = ((win.y1 + y) * img.width + win.x1 + x) * 3; n++; if ((0..2).any { Math.abs((img.data[p + it].toInt() and 0xff) - page[it]) > 60 }) off++ }
        return n < 8 || off < n * 0.7f
    }
    private val BESIDE = arrayOf(3 to 0, -3 to 0, 0 to 3, 0 to -3)

    /** لون ما يلاصق الحروف مباشرة إن كان أغلبه لونًا واحدًا. */
    private fun beside(img: RgbImage, win: Box, ink: ByteMask): FloatArray? {
        val a = ink.dilate(2); val b = ink.dilate(4); val px = ArrayList<Int>(); for (i in b.data.indices) if (b.data[i].toInt() != 0 && a.data[i].toInt() == 0) px.add(((win.y1 + i / ink.width) * img.width + win.x1 + i % ink.width) * 3)
        if (px.size < 24) return null
        val t = FloatArray(3) { c -> px.map { img.data[it + c].toInt() and 255 }.sorted()[px.size / 2].toFloat() }
        return t.takeIf { px.count { p -> (0..2).all { Math.abs((img.data[p + it].toInt() and 255) - t[it]) <= 24 } } >= px.size * 0.6f }
    }

    /** متوسط الفرق بين كل خانتين معلومتين متجاورتين: كم في الخلفية من تفاصيل. */
    private fun rough(v: FloatArray, n: FloatArray, w: Int, h: Int): Float {
        var sum = 0f; var k = 0
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (n[i] == 0f) continue
            for (j in intArrayOf(if (x < w - 1) i + 1 else -1, if (y < h - 1) i + w else -1)) if (j >= 0 && n[j] > 0) { sum += (0..2).maxOf { Math.abs(v[i * 3 + it] - v[j * 3 + it]) }; k++ } }
        return if (k == 0) 99f else sum / k
    }

    /**
     * يملأ الخانات المجهولة ([n] = 0) من طرفي صفها وطرفي عمودها. الاتجاه الذي يتفق طرفاه يحكم: حد حاد يعبر الحروف أفقيًا
     * يتفق طرفا كل صف عنده ويختلف طرفا العمود، فيبقى حدًا ولا ينزل لون ما فوقه إلى ما تحته.
     */
    private fun across(v: FloatArray, n: FloatArray, w: Int, h: Int, beside: FloatArray? = null) {
        val hole = BooleanArray(w * h) { n[it] == 0f }
        // أقرب خانة معلومة في كل جهة
        val left = IntArray(w * h) { -1 }; val right = IntArray(w * h) { -1 }; val up = IntArray(w * h) { -1 }; val down = IntArray(w * h) { -1 }
        for (y in 0 until h) { var k = -1; for (x in 0 until w) { val i = y * w + x; if (!hole[i]) k = i; left[i] = k }; k = -1; for (x in w - 1 downTo 0) { val i = y * w + x; if (!hole[i]) k = i; right[i] = k } }
        for (x in 0 until w) { var k = -1; for (y in 0 until h) { val i = y * w + x; if (!hole[i]) k = i; up[i] = k }; k = -1; for (y in h - 1 downTo 0) { val i = y * w + x; if (!hole[i]) k = i; down[i] = k } }
        val out = FloatArray(3)
        for (i in hole.indices) {
            if (!hole[i]) continue
            out.fill(0f); var total = 0f
            fun axis(a: Int, b: Int, step: Int) {
                if (a < 0 && b < 0) return
                val da = if (a < 0) 0 else (i - a) / step; val db = if (b < 0) 0 else (b - i) / step
                val far = if (a < 0 || b < 0) 48f else (0..2).maxOf { Math.abs(v[a * 3 + it] - v[b * 3 + it]) }
                val weight = 1f / (maxOf(1, da + db) * (1 + (far / 10) * (far / 10)))
                for (q in 0..2) out[q] += weight * (if (a < 0) v[b * 3 + q] else if (b < 0) v[a * 3 + q] else (v[a * 3 + q] * db + v[b * 3 + q] * da) / (da + db))
                total += weight
            }
            // صفٌّ يتفق طرفاه على لون وعمودٌ يتفق طرفاه على غيره (لافتة بيضاء ضيقة على سواد): الصادق ما يلاصق الحروف
            var row = true; var col = true
            if (beside != null && left[i] >= 0 && right[i] >= 0 && up[i] >= 0 && down[i] >= 0) {
                fun off(a: Int, b: Int) = (0..2).maxOf { Math.abs((v[a * 3 + it] + v[b * 3 + it]) / 2 - beside[it]) }
                fun one(a: Int, b: Int) = (0..2).all { Math.abs(v[a * 3 + it] - v[b * 3 + it]) <= 24f }
                val r = off(left[i], right[i]); val c = off(up[i], down[i]); if (one(left[i], right[i]) && one(up[i], down[i]) && Math.abs(r - c) > 50f) { row = r < c; col = !row }
            }
            if (row) axis(left[i], right[i], 1); if (col) axis(up[i], down[i], w)
            if (total > 0) { for (q in 0..2) v[i * 3 + q] = out[q] / total; n[i] = 1f }
        }
        // زاوية لا معلوم في صفها ولا عمودها: لون أقرب ما حُسب
        for (i in hole.indices) if (n[i] == 0f) { val k = (if (i > 0 && n[i - 1] > 0) i - 1 else if (i >= w && n[i - w] > 0) i - w else n.indices.firstOrNull { n[it] > 0 } ?: return); for (q in 0..2) v[i * 3 + q] = v[k * 3 + q]; n[i] = 1f }
        // خطوط رفيعة من طرف حرف: تنعيم بين المتقاربات وحدها، فلا يذوب الحد
        repeat(6) { for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (!hole[i]) continue
            out.fill(0f); var k = 0
            for (j in intArrayOf(if (x > 0) i - 1 else i, if (x < w - 1) i + 1 else i, if (y > 0) i - w else i, if (y < h - 1) i + w else i, i)) if ((0..2).all { Math.abs(v[j * 3 + it] - v[i * 3 + it]) <= 24 }) { for (q in 0..2) out[q] += v[j * 3 + q]; k++ }
            for (q in 0..2) v[i * 3 + q] = out[q] / k } }
    }

    /** نص فوق رسم: لا ورق. الحبر أحد طرفي الإضاءة؛ يُختار الطرف الذي تنتظم مكوّناته أسطرًا بحجم واحد. */
    private fun art(img: RgbImage, t: Box, note: String, others: List<Box>, bubble: Boolean): Result {
        val pad = maxOf(3, minOf(10, t.h / 12))
        val win = Box(maxOf(0, t.x1 - pad), maxOf(0, t.y1 - pad), minOf(img.width, t.x2 + pad), minOf(img.height, t.y2 + pad))
        val w = win.w; val h = win.h
        val lum = ByteArray(w * h); val hist = IntArray(256)
        for (y in 0 until h) for (x in 0 until w) { val v = luma(img.data, ((win.y1 + y) * img.width + win.x1 + x) * 3); lum[y * w + x] = v.toByte(); hist[v]++ }
        val otsu = ByteMask.otsu(lum, w, 0, 0, w, h)
        fun mean(a: Int, b: Int): Int { var s = 0L; var n = 0L; for (k in a until b) { s += k.toLong() * hist[k]; n += hist[k] }; return if (n == 0L) (a + b) / 2 else (s / n).toInt() }
        val hi = (otsu + mean(otsu + 1, 256)) / 2; val lo = (otsu + mean(0, otsu + 1)) / 2
        var best: Result? = null; var bestScore = -1f; var dark: ByteMask? = null
        fun pick(levels: List<Pair<Int, Boolean>>) { for ((thr, bright) in levels) {
            val m = ByteMask(w, h)
            for (i in lum.indices) { val v = lum[i].toInt() and 0xff; if (if (bright) v > thr else v <= thr) m.data[i] = 1 }
            val (lab, all) = components(m, true)
            val cs = all.filter { it.area >= 6 && it.h < h * 0.9f && it.w < w * 0.6f }
            val gh = glyphHeight(cs) ?: continue
            val good = cs.filter { it.h >= gh * 0.6f && it.h <= gh * 1.5f && it.w <= gh * 3 }
            val ls = lines(good, gh, win).filter { it.w >= gh }
            if (ls.isEmpty()) continue
            // أسطر متساوية الارتفاع تغطي الصندوق، وقليل خارجها
            val lined = ls.sumOf { it.w * minOf(it.h, gh * 2) }
            val inked = good.sumOf { it.area }.toFloat(); val noise = cs.sumOf { it.area } - inked
            val density = inked / maxOf(1, lined)
            val score = lined.toFloat() / t.area * (if (density in 0.12f..0.75f) 1f else 0.4f) - noise / t.area
            if (score > bestScore) {
                bestScore = score; dark = m
                val ok = good.map { it.label }.toHashSet(); val keep = ByteMask(w, h)
                for (i in lab.indices) if (lab[i] != 0 && lab[i] in ok) keep.data[i] = 1
                best = Result(win.x1, win.y1, keep, null, null, cornerLines(good, gh, win, Box(0, 0, w, h)).filter { it.w >= gh }.ifEmpty { ls }, gh, 0, bright, note)
            }
        } }
        pick(listOf(hi to true, otsu to true, lo to false, otsu to false))
        val first = best
        if (first != null) {
            veil(img, t, first, dark!!, others, bubble)?.let { return it }
            // خلفية بلونين (رمادي ثم أبيض): الحد بينهما يغلب الحد بين الحرف وما تحته، فيُقسم كل طرف مرة ثانية
            fun split(a: Int, b: Int): Int { var n = 0L; var sum = 0.0; for (k in a until b) { n += hist[k]; sum += k.toDouble() * hist[k] }
                var w = 0L; var part = 0.0; var top = -1.0; var at = (a + b) / 2
                for (k in a until b) { w += hist[k]; part += k.toDouble() * hist[k]; if (w == 0L || w == n) continue; val d = part / w - (sum - part) / (n - w); val v = d * d * w * (n - w); if (v > top) { top = v; at = k } }
                return at }
            best = null; bestScore = -1f; pick(listOf(split(0, otsu + 1) to false, split(otsu + 1, 256) to true))
            best?.let { b -> veil(img, t, b, dark!!, others, bubble)?.let { return it } }
            // حروف بحدّ مرسوم على تدرّج: لون باطنها يشبه ما حولها فلا تُفصل به، وحدّها يُغلقها. الحرف حدّه وما داخله
            if (bubble) for ((thr, bright) in listOf(hi to true, split(otsu + 1, 256) to true, lo to false)) {
                val m = ByteMask(w, h); for (i in lum.indices) { val v = lum[i].toInt() and 0xff; if (if (bright) v > thr else v <= thr) m.data[i] = 1 }
                val whole = filled(m); val (lab, all) = components(whole, true)
                val cs = all.filter { it.area >= 6 && it.h < h * 0.9f }; val gh = glyphHeight(cs) ?: continue
                val good = cs.filter { it.h >= gh * 0.3f && it.h <= gh * 1.6f }; val ls = lines(good, gh, win).filter { it.w >= gh }
                // الحد يُغلق حروفًا فعلًا، لا حرفًا أو اثنين
                if (ls.isEmpty() || whole.count() < m.count() * 1.25f) continue
                val ok = good.map { it.label }.toHashSet(); val keep = ByteMask(w, h); for (i in lab.indices) if (lab[i] != 0 && lab[i] in ok) keep.data[i] = 1
                veil(img, t, Result(win.x1, win.y1, keep, null, null, ls, gh, 0, bright, "outline"), whole, others, true)?.let { return it }
            }
        }
        return first ?: Result(win.x1, win.y1, ByteMask(w, h), null, null, listOf(t), t.h, 0, false, note)
    }
}

/** ما تحت الحروف في فقاعة متدرّجة أو شفافة: صورة صغيرة ممدودة على [box]، كما يمدّها المتصفح في الطبقة السريعة. */
class Veil(private val tone: RgbImage, val box: Box) {
    fun at(x: Int, y: Int, q: Int): Int {
        val fx = ((x - box.x1 + 0.5f) * tone.width / box.w - 0.5f).coerceIn(0f, tone.width - 1f); val fy = ((y - box.y1 + 0.5f) * tone.height / box.h - 0.5f).coerceIn(0f, tone.height - 1f)
        val x0 = fx.toInt(); val y0 = fy.toInt(); val x1 = minOf(tone.width - 1, x0 + 1); val y1 = minOf(tone.height - 1, y0 + 1); val tx = fx - x0; val ty = fy - y0
        fun v(xx: Int, yy: Int) = tone.data[(yy * tone.width + xx) * 3 + q].toInt() and 0xff
        return ((v(x0, y0) * (1 - tx) + v(x1, y0) * tx) * (1 - ty) + (v(x0, y1) * (1 - tx) + v(x1, y1) * tx) * ty + 0.5f).toInt()
    }
}
