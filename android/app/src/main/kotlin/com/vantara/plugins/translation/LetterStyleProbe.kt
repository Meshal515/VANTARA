package com.vantara.plugins.translation

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.tan

/**
 * ما رسمه خطّاط الأصل، مقيسًا من بكسلات حروفه (العقد 5). الأطوال نسب من ارتفاع الحرف [cap]:
 * `fill` لون الحرف، `stroke` حدّ حادّ حوله، `glow` توهج يذوب في الرسم، `slant` ميل الحرف، `rotate`
 * ميل السطر كله، `heft` سماكة خط الحرف. `flat`: ما حول الحرف ورق بلون واحد ([paper]) لا رسم.
 */
class LetterInk(
    val fill: Int, val stroke: Edge?, val glow: Edge?, val slant: Float, val rotate: Float,
    val heft: Float, val cap: Int, val paper: Int, val flat: Boolean,
    /** لون أعلى النص ثم لون أسفله، حين لوّنه الأصل بتدرّج ينزل عليه (أحمر داكن ينتهي ذهبيًا). */
    val fade: Pair<Int, Int>? = null,
    /** حرف ممزّق الحافة يتطاير منه رذاذ، لا حرف نظيف. */
    val torn: Boolean = false,
) {
    class Edge(val color: Int, val width: Float)
}

/**
 * قياس أسلوب الحرف الأصلي على الجهاز، بلا نموذج ولا أندرويد: قناع الحبر وصناديق الأسطر جاهزان
 * عند القارئ، والباقي مدرّجات ألوان على حلقات متساوية البعد عن حافة الحرف. فوق الورق المسطّح لا
 * حلقات أصلًا (الحدّ والتوهج لا يُرسمان في فقاعة بيضاء)، فالكلفة لا تُدفع إلا للنص فوق الرسم.
 */
object LetterStyleProbe {
    /** نافذة القياس لا تتجاوز هذا: سطر أو سطران يكفيان للون والحدّ، والنص الطويل لا يزيد الزمن. */
    private const val MAX_WINDOW = 60_000
    private const val MAX_POINTS = 2_500

    /** `ink[x,y]` يقابل `img[x0+x, y0+y]`؛ `lines` و`paper` بإحداثيات الصورة وألوانها. */
    fun of(img: RgbImage, ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, paper: IntArray? = null): LetterInk {
        val boxes = lines.filter { it.w > 0 && it.h > 0 }
        val b = ink.bounds()
        if (b == null || boxes.isEmpty()) return LetterInk(BLACK, null, null, 0f, 0f, 0.17f, 12, WHITE, true)
        val cap = max(4, boxes.map { it.h }.sorted()[boxes.size / 2])
        val pad = (cap * 0.8f).toInt().coerceIn(6, 40)
        // أعرض الأسطر أولًا حتى تمتلئ النافذة، ثم مستطيل واحد يضمها
        var win = boxes.maxByOrNull { it.w }!!
        for (l in boxes) { val u = win.union(l); if ((u.w + 2 * pad).toLong() * (u.h + 2 * pad) <= MAX_WINDOW) win = u }
        val wx = max(0, win.x1 - pad); val wy = max(0, win.y1 - pad)
        val w = min(img.width, win.x2 + pad) - wx; val h = min(img.height, win.y2 + pad) - wy
        if (w < 3 || h < 3) return LetterInk(BLACK, null, null, 0f, 0f, 0.17f, cap, WHITE, true)
        fun on(x: Int, y: Int): Boolean {
            val ix = wx + x - x0; val iy = wy + y - y0
            return ix in 0 until ink.width && iy in 0 until ink.height && ink[ix, iy].toInt() != 0
        }
        val inside = BooleanArray(w * h); val outside = Ring()
        // حبر خارج الأسطر رسم لا حرف (قميص أصفر خلف الفقاعة كان يصبغ النص بلونه): لا يدخل اللون ولا السماكة
        val slack = cap / 4; val lined = BooleanArray(w * h)
        for (l in boxes) for (y in max(0, l.y1 - slack - wy) until min(h, l.y2 + slack - wy)) for (x in max(0, l.x1 - slack - wx) until min(w, l.x2 + slack - wx)) lined[y * w + x] = true
        for (y in 0 until h) for (x in 0 until w) if (!on(x, y)) outside.add(img, wx + x, wy + y) else if (lined[y * w + x]) inside[y * w + x] = true
        val back = paper?.let { rgb(it[0], it[1], it[2]) } ?: outside.median()
        var same = 0
        for (y in 0 until h) for (x in 0 until w) if (!inside[y * w + x] && far(img, wx + x, wy + y, back) <= 36) same++
        val flat = outside.n > 0 && same >= outside.n * 0.84f

        // قناع الكاشف قد يكون أسمن من الحرف: الحبر ما ابتعد عن الورق أكثر من نصف بُعد أبعده
        if (flat) {
            val gaps = IntArray(256); var all = 0
            for (y in 0 until h) for (x in 0 until w) if (inside[y * w + x]) { gaps[far(img, wx + x, wy + y, back)]++; all++ }
            var top = 255; run { var seen = 0; while (top > 0) { seen += gaps[top]; if (seen >= max(1, all / 8)) break; top-- } }
            if (top >= 40) for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (inside[i] && far(img, wx + x, wy + y, back) * 2 < top) inside[i] = false }
        }
        var area = 0; var edge = 0; val core = Ring(); val whole = Ring()
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (!inside[i]) continue
            area++; whole.add(img, wx + x, wy + y)
            // الحافة مزيج مع خلفيتها: اللون من بكسل جيرانه الأربعة حبر
            if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && inside[i - 1] && inside[i + 1] && inside[i - w] && inside[i + w]) core.add(img, wx + x, wy + y) else edge++ }
        if (area == 0) return LetterInk(BLACK, null, null, 0f, 0f, 0.17f, cap, WHITE, true)
        val heft = (2f * area / max(1, edge)) / cap
        if (flat) { val (slant, rotate) = angles(ink, x0, y0, boxes, area)
            val seen = (if (core.n >= 12) core else whole).median()
            // حرف أرفع من بكسلين كله حافة: رماديه مزيج مع الورق لا لون
            val thin = heft * cap < 3.2f && contrast(seen, back) > 2.2
            return LetterInk(if (thin && diff(snap(seen), seen) == 0 && neutral(seen)) against(back) else snap(seen), null, null, slant, rotate, heft, cap, back, true, if (thin) null else fade(img, ink, x0, y0, boxes, back), !thin && torn(ink, x0, y0, boxes, heft * cap)) }

        // فوق الرسم: مسافة موقَّعة عن حافة الحرف، موجبة خارجه وسالبة داخله
        val d = distances(w, h, inside)
        val depth = IntArray(64); for (v in d) if (v < 0) depth[min(63, -v)]++
        var deep = 1; run { var seen = 0; for (k in 1..63) { seen += depth[k]; if (seen >= area * 0.55) { deep = k; break } } }
        val heart = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] <= -deep) heart.add(img, wx + x, wy + y)
        val fill = snap(heart.median()); val n = outside.n
        var stroke: LetterInk.Edge? = null; var glow: LetterInk.Edge? = null
        if (n > 0) {
            val rings = Array(pad + 1) { Ring() }
            for (y in 0 until h) for (x in 0 until w) { val v = d[y * w + x]; if (v in 1..pad) rings[v].add(img, wx + x, wy + y) }
            val c = IntArray(pad + 1) { if (it == 0 || rings[it].n < 24) back else rings[it].median() }
            val tail = Ring(); for (k in max(3, pad * 7 / 10)..pad) tail.merge(rings[k])
            val art = if (tail.n > 0) tail.median() else back
            // حدّ داخل القناع نفسه (قناع الكاشف يشمل الحدّ أحيانًا): لون الحافة غير لون القلب
            var inner = 0
            if (deep >= 3) { val r = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -1) r.add(img, wx + x, wy + y)
                if (diff(r.median(), fill) > 110) { inner = 1; for (k in 2 until deep) { val q = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -k) q.add(img, wx + x, wy + y); if (diff(q.median(), fill) > 110) inner = k else break } } }
            val halo = if (pad >= 2) c[2] else back
            val contrast = diff(halo, art)
            if (contrast > 42 && diff(halo, fill) > 90) {
                // أين يهبط لون الحلقة إلى لون الرسم: هبوط في بكسلين حدّ، وهبوط متدرج توهج
                var hi = 2; while (hi < pad && diff(c[hi + 1], art) >= contrast * 0.75f) hi++
                var lo = hi; while (lo < pad && diff(c[lo], art) >= contrast * 0.30f) lo++
                if (lo - hi <= max(2, (cap * 0.09f).roundToInt())) stroke = LetterInk.Edge(snap(halo), (hi + inner).toFloat() / cap)
                // حلقة التوهج مزيج مع الرسم تحتها: المحايد منها أبيض أو أسود شفّ، لا رمادي
                else glow = LetterInk.Edge(if (neutral(halo)) (if (luminance(halo) > luminance(art)) WHITE else BLACK) else halo, lo.toFloat() / cap)
            } else if (inner > 0) stroke = LetterInk.Edge(snap(Ring().also { r -> for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -1) r.add(img, wx + x, wy + y) }.median()), inner.toFloat() / cap)
        }
        val (slant, rotate) = angles(ink, x0, y0, boxes, area)
        return LetterInk(fill, stroke, glow, slant, rotate, heft, cap, back, false)
    }

    /**
     * تدرّج ينزل على النص كله: لون أول خُمس من ارتفاعه ولون آخر خُمس، وما بينهما يمشي من هذا إلى ذاك. القياس العادي يأخذ أعرض
     * سطر وحده ويقرّب الداكن إلى الأسود، فضاع أحمر «ONE THOUSAND CAVALRYMEN!» وذهبيه (المالك، 31 ديسمبر 2026).
     */
    private fun fade(img: RgbImage, ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, back: Int): Pair<Int, Int>? {
        val top = lines.minOf { it.y1 }; val tall = lines.maxOf { it.y2 } - top
        if (tall < 20) return null
        val bands = Array(5) { Ring() }; val step = max(1, tall * lines.maxOf { it.w } / 40_000)
        fun on(x: Int, y: Int) = x - x0 in 0 until ink.width && y - y0 in 0 until ink.height && ink[x - x0, y - y0].toInt() != 0
        for (l in lines) for (y in max(1, l.y1) until min(img.height - 1, l.y2) step step) for (x in max(1, l.x1) until min(img.width - 1, l.x2) step step)
            if (on(x, y) && on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1) && far(img, x, y, back) > 60) bands[min(4, (y - top) * 5 / tall)].add(img, x, y)
        val seen = bands.filter { it.n >= 24 }.map { it.median() }
        if (seen.size < 3) return null
        val a = seen.first(); val z = seen.last(); val span = diff(a, z)
        // تدرّج لا اختلاف حروف: كل نطاق أقرب إلى آخره مما قبله، وأحد الطرفين له لون يُرى
        if (span < 40 || (neutral(a, 24) && neutral(z, 24)) || seen.zipWithNext().any { (p, q) -> diff(q, z) > diff(p, z) + 8 }) return null
        return a to z
    }

    /**
     * الخط الممزّق يترك حول حروفه رذاذًا (قطعًا أصغر من نصف سماكة الضربة)، وتخرج من حروفه خيوط أنحف من ثلثها. أيّهما وحده يقع في خط
     * نظيف (نقطة، ذيل حرف)، واجتماعهما لا. «ONE THOUSAND CAVALRYMEN!» بخمسة عروض (690 إلى 1080): الخيوط 1.0% إلى 2.3% من الحبر،
     * والنصوص النظيفة 0.1% ولا رذاذ فيها.
     */
    private fun torn(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, stroke: Float): Boolean {
        if (stroke < 6f) return false
        val b = lines.reduce { a, c -> a.union(c) }
        val m = ink.clipped(max(0, b.x1 - x0), max(0, b.y1 - y0), min(ink.width, b.x2 - x0), min(ink.height, b.y2 - y0))
        val parts = m.components().second.filter { it.area >= 2 }
        val specks = parts.count { it.area < stroke * stroke * 0.6f }
        if (specks < 3 || specks < parts.size * 0.4f) return false
        return threads(m, max(2, (stroke * 0.33f).roundToInt())) >= 0.006f
    }

    /** نصيب الحبر الذي لا يتسع لمربع ضلعه [k] في أي موضع: الخيوط والأطراف الحادة. */
    private fun threads(m: ByteMask, k: Int): Float {
        val w = m.width; val h = m.height; val sum = IntArray((w + 1) * (h + 1))
        for (y in 0 until h) { var row = 0; for (x in 0 until w) { if (m.data[y * w + x].toInt() != 0) row++; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row } }
        val fits = IntArray((w + 1) * (h + 1)) // مواضع المربع الممتلئ، مجموعة
        for (y in 0 until h) { var row = 0; for (x in 0 until w) { if (x + k <= w && y + k <= h && sum[(y + k) * (w + 1) + x + k] - sum[y * (w + 1) + x + k] - sum[(y + k) * (w + 1) + x] + sum[y * (w + 1) + x] == k * k) row++; fits[(y + 1) * (w + 1) + x + 1] = fits[y * (w + 1) + x + 1] + row } }
        var ink = 0; var thin = 0
        for (y in 0 until h) for (x in 0 until w) if (m.data[y * w + x].toInt() != 0) { ink++
            val a = max(0, x - k + 1); val c = max(0, y - k + 1)
            if (fits[(y + 1) * (w + 1) + x + 1] - fits[c * (w + 1) + x + 1] - fits[(y + 1) * (w + 1) + a] + fits[c * (w + 1) + a] == 0) thin++ }
        return if (ink == 0) 0f else thin.toFloat() / ink
    }

    /** ميل الحروف (أعمدة أحدّ) وميل السطور (صفوف أحدّ): أعلى مجموع مربعات بين زوايا قليلة على عيّنة نقاط. */
    private fun angles(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, area: Int): Pair<Float, Float> {
        val xs = IntArray(MAX_POINTS); val ys = IntArray(MAX_POINTS); val ls = IntArray(MAX_POINTS)
        val step = max(1, ceil(area.toDouble() / MAX_POINTS).toInt()) or 1
        var n = 0; var k = 0
        for ((i, l) in lines.withIndex()) for (y in max(l.y1, y0) until min(l.y2, y0 + ink.height)) for (x in max(l.x1, x0) until min(l.x2, x0 + ink.width))
            if (ink[x - x0, y - y0].toInt() != 0 && k++ % step == 0 && n < MAX_POINTS) { xs[n] = x; ys[n] = y; ls[n] = i; n++ }
        if (n < 60) return 0f to 0f
        val left = lines.minOf { it.x1 }; val right = lines.maxOf { it.x2 }; val top = lines.minOf { it.y1 }; val bottom = lines.maxOf { it.y2 }
        val tall = lines.maxOf { it.h }
        val cols = IntArray((right - left + 2 * tall + 8) * lines.size)
        val stride = right - left + 2 * tall + 8
        fun lean(deg: Int): Double {
            cols.fill(0); val t = tan(Math.toRadians(deg.toDouble()))
            for (i in 0 until n) { val l = lines[ls[i]]; val c = (xs[i] - left + tall + t * (ys[i] - (l.y1 + l.y2) / 2)).toInt(); if (c in 0 until stride) cols[ls[i] * stride + c]++ }
            var s = 0.0; for (v in cols) s += v.toDouble() * v; return s
        }
        val upright = lean(0); var best = 0; var bestScore = upright
        for (a in -8..24 step 2) { val s = lean(a); if (s > bestScore) { bestScore = s; best = a } }
        val slant = if (bestScore > upright * 1.05) best.toFloat() else 0f
        val span = right - left; val rows = IntArray(bottom - top + span + 8); val mid = (left + right) / 2
        fun tilt(deg: Int): Double {
            rows.fill(0); val t = tan(Math.toRadians(deg.toDouble()))
            for (i in 0 until n) { val r = (ys[i] - top - t * (xs[i] - mid)).toInt() + span / 2; if (r in rows.indices) rows[r]++ }
            var s = 0.0; for (v in rows) s += v.toDouble() * v; return s
        }
        if (span < 3 * tall) return slant to 0f
        val level = tilt(0); var turn = 0; var turnScore = level
        for (a in -24..24 step 2) { val s = tilt(a); if (s > turnScore) { turnScore = s; turn = a } }
        return slant to (if (turnScore > level * 1.18 && abs(turn) >= 4) turn.toFloat() else 0f)
    }

    private fun distances(w: Int, h: Int, inside: BooleanArray): IntArray {
        // مسافة مدينة×رقعة (3-4) مقسومة على 3: قريبة من الإقليدية وبلا جذور
        val far = 1 shl 20; val a = IntArray(w * h) { far }
        fun edge(i: Int, j: Int) = inside[i] != inside[j]
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x
            if ((x > 0 && edge(i, i - 1)) || (x < w - 1 && edge(i, i + 1)) || (y > 0 && edge(i, i - w)) || (y < h - 1 && edge(i, i + w))) a[i] = 3 }
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; var v = a[i]
            if (x > 0) v = min(v, a[i - 1] + 3); if (y > 0) { v = min(v, a[i - w] + 3); if (x > 0) v = min(v, a[i - w - 1] + 4); if (x < w - 1) v = min(v, a[i - w + 1] + 4) }; a[i] = v }
        for (y in h - 1 downTo 0) for (x in w - 1 downTo 0) { val i = y * w + x; var v = a[i]
            if (x < w - 1) v = min(v, a[i + 1] + 3); if (y < h - 1) { v = min(v, a[i + w] + 3); if (x < w - 1) v = min(v, a[i + w + 1] + 4); if (x > 0) v = min(v, a[i + w - 1] + 4) }; a[i] = v }
        for (i in a.indices) { val v = max(1, (a[i] + 1) / 3); a[i] = if (inside[i]) -v else v }
        return a
    }

    /** مدرّج لون لكل قناة: الوسيط لا يتأثر بحافة مموّهة ولا بخط رسم عابر. */
    private class Ring {
        val h = IntArray(768); var n = 0
        fun add(img: RgbImage, x: Int, y: Int) { h[img.r(x, y)]++; h[256 + img.g(x, y)]++; h[512 + img.b(x, y)]++; n++ }
        fun merge(o: Ring) { for (i in h.indices) h[i] += o.h[i]; n += o.n }
        fun median(): Int { if (n == 0) return WHITE
            val out = IntArray(3); for (c in 0..2) { var s = 0; for (v in 0..255) { s += h[c * 256 + v]; if (s * 2 >= n) { out[c] = v; break } } }
            return rgb(out[0], out[1], out[2]) }
    }

    const val BLACK = 0x111111
    const val WHITE = 0xFFFFFF
    fun rgb(r: Int, g: Int, b: Int) = (r shl 16) or (g shl 8) or b
    private fun ch(c: Int, k: Int) = (c shr (16 - 8 * k)) and 255
    fun diff(a: Int, b: Int): Int = (0..2).maxOf { abs(ch(a, it) - ch(b, it)) }
    fun far(img: RgbImage, x: Int, y: Int, c: Int) = max(abs(img.r(x, y) - ch(c, 0)), max(abs(img.g(x, y) - ch(c, 1)), abs(img.b(x, y) - ch(c, 2))))

    /** ضجيج JPEG والتمويه لا يصنع «رماديًا غامقًا»: الأسود أسود والأبيض أبيض، واللون لونه. */
    fun snap(c: Int): Int {
        val hi = (0..2).maxOf { ch(c, it) }; val lo = (0..2).minOf { ch(c, it) }
        return if (hi - lo > 38) c else if (hi < 84) BLACK else if (lo > 205) WHITE else c
    }

    private fun neutral(c: Int, by: Int = 38) = (0..2).maxOf { ch(c, it) } - (0..2).minOf { ch(c, it) } <= by

    fun luminance(c: Int): Double {
        fun f(v: Int): Double { val s = v / 255.0; return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4) }
        return 0.2126 * f(ch(c, 0)) + 0.7152 * f(ch(c, 1)) + 0.0722 * f(ch(c, 2))
    }
    fun contrast(a: Int, b: Int): Double { val x = luminance(a); val y = luminance(b); return (max(x, y) + 0.05) / (min(x, y) + 0.05) }

    /** الأسود أو الأبيض، أيهما أبعد عن اللون. */
    fun against(c: Int) = if (contrast(BLACK, c) >= contrast(WHITE, c)) BLACK else WHITE

    /** يغمّق اللون أو يفتّحه بصبغته نفسها حتى يُقرأ على خلفيته: التباين شرط لا يُتجاوز. */
    fun readable(fill: Int, on: Int, need: Double = 4.5): Int {
        if (contrast(fill, on) >= need) return fill
        val end = against(on)
        for (k in 1..10) { val t = k / 10.0; val c = rgb((ch(fill, 0) + (ch(end, 0) - ch(fill, 0)) * t).toInt(), (ch(fill, 1) + (ch(end, 1) - ch(fill, 1)) * t).toInt(), (ch(fill, 2) + (ch(end, 2) - ch(fill, 2)) * t).toInt())
            if (contrast(c, on) >= need) return c }
        return end
    }
}
