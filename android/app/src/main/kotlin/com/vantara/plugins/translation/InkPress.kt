package com.vantara.plugins.translation

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * حبر اللحظة النادرة: وصفة المخرج مرسومة من شكل الحرف نفسه لا ملصقة فوقه. الدم يتجمع في بطون الحروف ثم ينزل،
 * والشق يقطع الحرف ويزحزح نصفه. يدخل قناع الحروف (تغطية 0..1) ويخرج ARGB بمقاسه.
 *
 * نقي بلا أندرويد، ومبذور من النص: الفقاعة نفسها تخرج نفسها كل مرة. ثم يُفحص: ما أكل من الحروف فوق حدّه يُرفض
 * ([Result] = null) فيبقى النص بلونه وحجمه. القراءة شرط لا يُكسر.
 */
class InkPress(private val w: Int, private val h: Int, private val mask: FloatArray, private val em: Double, private val baselines: DoubleArray, private val seed: Int, private val field: BooleanArray? = null, private val struck: List<DoubleArray> = emptyList()) {
    class Result(val argb: IntArray, val kept: Double, val spill: Double)

    private val ink = mask.copyOf()                       // الحرف بعد أن مسّته الحافة والشقوق
    private val over = FloatArray(w * h)                  // ما نزل أو تناثر: بلون الحرف
    private val shade = FloatArray(w * h)                 // غمق السائل
    private val extra = ArrayList<Layer>()                // طبقات بلونها (لهب، برق، صقيع، دخان)
    private class Layer(val a: FloatArray, val color: Int, val tip: Int, val heat: FloatArray?, val under: Boolean)
    private var frosted: FloatArray? = null; private var frostColor = 0
    private var draws = 0
    /** عدد مبذور في [0, 1). */
    private fun rnd(): Double = (Typesetter.wobble(seed, draws++, 97) + 1) / 2
    private fun noise(x: Double, y: Double, s: Int): Double {
        val i = floor(x).toInt(); val j = floor(y).toInt(); var u = x - i; var v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
        fun g(a: Int, b: Int): Double { var t = a * 374761393 + b * 668265263 + s * 1442695041 + seed; t = (t xor (t ushr 13)) * 1274126177; return ((t xor (t ushr 16)) and 0xffff) / 32767.5 - 1 }
        return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v
    }
    private fun smooth(a: Double, b: Double, x: Double): Double { val t = ((x - a) / (b - a)).coerceIn(0.0, 1.0); return t * t * (3 - 2 * t) }
    /** ورق الفقاعة: ما ينزل أو يتناثر لا يخرج منه إلى الرسم. */
    private fun open(i: Int) = field == null || field[i]
    private fun on(x: Int, y: Int) = x in 0 until w && y in 0 until h && mask[y * w + x] > 0.5f

    fun press(recipe: Recipe, from: Int, to: Int, down: Boolean, paper: Int, box: DoubleArray): Result? {
        if (recipe.edge == "worn") worn()
        for (f in recipe.fx) when (f.k) {
            "crack" -> crack(f.amt); "drip" -> drip(f.amt); "splatter" -> splatter(f.amt)
            "frost" -> frost(f.amt, seen(f.color ?: 0x8fd3ff, paper, 1.7)); "flame" -> flame(f.amt, from, seen(f.color ?: 0xff8a1e, paper, 1.6))
            "lightning" -> lightning(f.amt, seen(f.color ?: 0x3f9bff, paper, 2.0)); "smoke" -> smoke(f.amt, f.color ?: from)
        }
        return compose(from, to, down, paper, box)
    }
    private fun seen(c: Int, paper: Int, need: Double) = LetterStyleProbe.readable(c, paper, need)

    // ── حافة ──

    /** حبر قديم متآكل: نقر صغيرة تكثر عند الحواف وفي بقع. */
    private fun worn() {
        val d = depth()
        for (y in 0 until h) for (x in 0 until w) {
            val i = y * w + x; if (mask[i] <= 0f) continue
            val grain = 0.55 * noise(x / (em * 0.055), y / (em * 0.055), 41) + 0.45 * noise(x / (em * 0.021), y / (em * 0.021), 42)
            val patch = noise(x / (em * 0.6), y / (em * 0.45), 43); val rim = exp(-d[i] / (em * 0.030))
            val limit = -0.80 + 0.30 * patch + 0.48 * rim
            ink[i] = (mask[i] * smooth(limit - 0.05, limit + 0.09, grain)).toFloat()
        }
    }

    // ── ما ينزل من الحرف ──

    /** بطون الحروف: أدنى نقطة في كل كتلة تتجمع عندها الرطوبة. (x، y، سُمك الحبر فوقها). */
    private fun bellies(): List<DoubleArray> {
        val out = ArrayList<DoubleArray>(); val reach = (em * 0.16).toInt().coerceAtLeast(2)
        for (b in baselines) {
            val top = max(0, (b - em * 0.9).toInt()); val bottom = min(h - 1, (b + em * 0.62).toInt()); val low = IntArray(w) { x -> var y = bottom; while (y > top && !on(x, y)) y--; if (y > top) y else -1 }
            var x = reach
            while (x < w - reach) {
                val y = low[x]
                if (y < 0 || (1..reach).any { low[x - it] > y || low[x + it] > y }) { x++; continue }
                var e = x; while (e + 1 < w - reach && low[e + 1] == y) e++
                // بطن مستوٍ طويل (مدّة بين حرفين) له أكثر من موضع
                val spots = 1 + ((e - x) / (em * 0.45)).toInt()
                for (n in 0 until spots) {
                    val mid = (x + (e - x) * (n + 0.5) / spots + (rnd() - 0.5) * (e - x) / spots * 0.6).toInt()
                    var thick = 0; var k = y; while (k > 0 && on(mid, k)) { thick++; k-- }
                    val wide = (0..(em * 0.30).toInt()).count { on(mid - it, y - 1) || on(mid + it, y - 1) }
                    if (thick > em * 0.05 && wide > em * 0.07 && body(mid, y)) out.add(doubleArrayOf(mid.toDouble(), y.toDouble(), thick.toDouble()))
                }
                x = e + reach
            }
        }
        return out
    }

    /** مساحة الكتلة المتصلة عند كل بكسل: النقطة والفاصلة جزيرة صغيرة، ودمٌ ينزل منها يغيّر علامةً أو حرفًا. */
    private val islands: IntArray by lazy {
        val id = IntArray(w * h); val size = ArrayList<Int>().apply { add(0) }; val queue = IntArray(w * h)
        for (s in id.indices) { if (id[s] != 0 || mask[s] <= 0.5f) continue; val n = size.size; var head = 0; var tail = 0; queue[tail++] = s; id[s] = n
            while (head < tail) { val i = queue[head++]; val x = i % w
                if (x > 0 && id[i - 1] == 0 && mask[i - 1] > 0.5f) { id[i - 1] = n; queue[tail++] = i - 1 }; if (x < w - 1 && id[i + 1] == 0 && mask[i + 1] > 0.5f) { id[i + 1] = n; queue[tail++] = i + 1 }
                if (i >= w && id[i - w] == 0 && mask[i - w] > 0.5f) { id[i - w] = n; queue[tail++] = i - w }; if (i + w < id.size && id[i + w] == 0 && mask[i + w] > 0.5f) { id[i + w] = n; queue[tail++] = i + w } }
            size.add(tail) }
        IntArray(id.size) { size[id[it]] }
    }
    private fun body(x: Int, y: Int) = islands[y.coerceIn(0, h - 1) * w + x.coerceIn(0, w - 1)] > em * em * 0.055

    /** دم: خيطان أو ثلاثة لا أكثر، واحد طويل من الكلمة المقصودة وبقيتها قصيرة. خيط يرقّ ثم ينتفخ بثقله. */
    private fun drip(amt: Double) {
        val spots = bellies().toMutableList(); if (spots.isEmpty()) return
        val want = if (amt < 0.35) 2 else if (amt < 0.8) 3 else 4; val picked = ArrayList<DoubleArray>()
        // لا يعبر دمُ سطر حروفَ السطر الذي تحته، ولا يخرج من منطقة النص
        fun room(s: DoubleArray): Int { var free = (em * 0.12).toInt(); while (free < em * 2.2 && !hit(s[0], s[1] + free)) free += 2; return free }
        // الطويل من الكلمة المقصودة إن كان تحتها فراغ، وإلا ممن تحته أوسع فراغ
        val mine = spots.filter { s -> struck.any { s[0] in it[0]..it[1] && abs(s[1] - it[2]) < em * 0.6 } && room(s) > em * 0.75 }
        val main = (mine.ifEmpty { val best = spots.maxOf(::room); spots.filter { room(it) >= best * 0.8 } }).let { it[(rnd() * it.size).toInt()] }
        picked.add(main); spots.remove(main)
        while (picked.size < want && spots.isNotEmpty()) { val s = spots.removeAt((rnd() * spots.size).toInt()); if (room(s) > em * 0.42 && picked.none { abs(it[0] - s[0]) < em * 0.9 }) picked.add(s) }
        val clear = picked.map(::room); val longest = 0
        for ((n, s) in picked.withIndex()) {
            val u = rnd(); val free = clear[n]
            val length = min(em * (if (n == longest) 0.75 + 0.55 * amt + 0.25 * rnd() else 0.10 + 0.24 * u), free - em * 0.34); if (length < em * 0.05) continue
            val neck = em * (0.030 + 0.024 * rnd()) * (0.85 + 0.3 * amt); val bulb = neck * (1.20 + 0.45 * rnd()); val sway = em * 0.018 * (rnd() - 0.5); val phase = rnd() * 6
            val x0 = s[0]; val y0 = s[1] - min(s[2] * 0.45, em * 0.05); val y1 = s[1] + length
            // تجمّع تحت بطن الحرف قبل أن ينزل
            blob(x0, s[1] - em * 0.016, em * (0.070 + 0.05 * rnd()), em * 0.034, 0.0)
            val end = y1 + bulb * 1.4; val span = y1 - s[1]
            for (y in y0.toInt().coerceAtLeast(0)..min(h - 1, end.toInt() + 1)) {
                val t = ((y - s[1]) / span).coerceIn(-0.2, 1.4); val cx = x0 + sway * sin(phase + t * 3.2)
                val flare = em * (0.034 + 0.03 * u) * exp(-max(0.0, y - s[1]) / (em * (0.030 + 0.03 * u)))
                val thread = neck * (1.0 - 0.42 * smooth(0.0, 0.8, t)) * (1 + 0.20 * noise(n * 9.0, y / (em * 0.13), 51))
                val drop = (y - (y1 - bulb * 0.2)) / bulb; val round = if (drop > -7) bulb * (if (drop < 0) smooth(-7.0, 0.0, drop).pow(0.8) else kotlin.math.sqrt(max(0.0, 1 - drop * drop / 1.7))) else 0.0
                val half = if (y > y1 + bulb * 1.0) round else max(thread + flare, round)
                row(cx, y, half, 0.24 * smooth(0.05, 1.0, t))
            }
            // قطرة سبقت أطول الخيوط وانفصلت، واحدة في الفقاعة. قريبةً من السطر تُقرأ نقطة حرف (ب من ى)، فلا تكون إلا بعيدة عنه
            if (n == longest && length > em * 0.45 && free > length + em * 0.75) { val r = bulb * (0.55 + 0.35 * rnd()); val y = end + em * (0.10 + 0.22 * rnd()); blob(x0 + sway, y, r * 0.80, r * 1.30, 0.24) }
        }
    }
    private fun hit(x: Double, y: Double): Boolean { val r = (em * 0.07).toInt(); for (d in -r..r step 2) if (on(x.toInt() + d, y.toInt())) return true; val px = x.toInt().coerceIn(0, w - 1); return y >= h - 2 || (field != null && !field[y.toInt().coerceIn(0, h - 1) * w + px]) }
    private fun row(cx: Double, y: Int, half: Double, dark: Double) {
        if (half <= 0.2 || y !in 0 until h) return
        for (x in max(0, floor(cx - half - 1).toInt())..min(w - 1, (cx + half + 1).toInt())) put(x, y, (half - abs(x + 0.5 - cx) + 0.5).coerceIn(0.0, 1.0), dark)
    }
    private fun blob(cx: Double, cy: Double, rx: Double, ry: Double, dark: Double, angle: Double = 0.0) {
        val r = max(rx, ry) + 1; val c = cos(angle); val s = sin(angle); val soft = min(rx, ry).coerceAtLeast(0.5)
        for (y in max(0, (cy - r).toInt())..min(h - 1, (cy + r).toInt())) for (x in max(0, (cx - r).toInt())..min(w - 1, (cx + r).toInt())) {
            val dx = x + 0.5 - cx; val dy = y + 0.5 - cy; val q = hypot((dx * c + dy * s) / rx, (-dx * s + dy * c) / ry); put(x, y, ((1 - q) * soft + 0.5).coerceIn(0.0, 1.0), dark) }
    }
    private fun put(x: Int, y: Int, a: Double, dark: Double) { val i = y * w + x; if (a > over[i]) { over[i] = a.toFloat(); shade[i] = dark.toFloat() } }

    /** رذاذ: من جهة انطلاق واحدة، كثير دقيق وقليل كبير، ممدود باتجاه طيرانه، ولا يقع على حرف. */
    private fun splatter(amt: Double) {
        val b = bounds() ?: return; val out = distance(); val aim = -PI * (0.58 + 0.30 * rnd()); val count = (60 + amt * 220).toInt()
        // المنبع آخر الجملة (يسارها): حيث تتوقف اليد فجأة
        val ox = b[0] + (b[2] - b[0]) * (0.10 + 0.25 * rnd()); val oy = b[1] + (b[3] - b[1]) * 0.55
        for (n in 0 until count) {
            val spread = (rnd() + rnd() + rnd() - 1.5) * 1.5; val a = aim + spread * 1.35; val far = em * (0.35 - 0.62 * ln(1 - 0.94 * rnd()))
            val r = em * (0.0045 + 0.046 * rnd().pow(9.0) * (0.6 + amt)); val x = ox + cos(a) * far * 1.25; val y = oy + sin(a) * far
            if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1 || out[y.toInt() * w + x.toInt()] < r * 1.6 + em * 0.035) continue
            val pull = 1.15 + min(2.4, far / em * 1.1 * rnd()); blob(x, y, r * pull, r, 0.0, a)
            if (r > em * 0.022) blob(x - cos(a) * r * 2.3, y - sin(a) * r * 2.3, r * 0.46, r * 0.26, 0.0, a); if (r > em * 0.022) blob(x - cos(a) * r * 3.4, y - sin(a) * r * 3.4, r * 0.24, r * 0.16, 0.0, a)
        }
    }

    // ── ما يكسر الحرف ──

    /** شق يعبر الكلمات، ونصفه يزحزح عن أخيه، ومنه فروع تموت، وشظايا صغيرة عند العقد. */
    private fun crack(amt: Double) {
        val b = bounds() ?: return; val count = 1 + (amt * 3.4).toInt(); val wide = (b[2] - b[0]).toDouble()
        for (n in 0 until count) {
            val x0 = b[0] + wide * ((n + 0.25 + 0.5 * rnd()) / count); val lean = (rnd() - 0.5) * 1.1; val top = b[1] - em * 0.1; val bottom = b[3] + em * 0.1
            val steps = max(4, ((bottom - top) / (em * 0.17)).toInt()); val xs = DoubleArray(steps + 1); val ys = DoubleArray(steps + 1); var x = x0 - lean * (bottom - top) / 2
            for (k in 0..steps) { xs[k] = x; ys[k] = top + (bottom - top) * k / steps + (if (k in 1 until steps) (rnd() - 0.5) * em * 0.07 else 0.0); x += lean * (bottom - top) / steps + (rnd() - 0.5) * em * 0.17 }
            // الجانب الأيسر ينزل شعرة: الشق كسر لا خط مرسوم
            val dx = (em * 0.012 * (0.6 + amt)).toInt(); val dy = (em * 0.042 * (0.5 + amt) * (if (rnd() < 0.5) 1 else -1)).toInt(); val was = ink.copyOf()
            for (y in 0 until h) { val k = ((y - top) / (bottom - top) * steps).toInt().coerceIn(0, steps - 1); val t = ((y - ys[k]) / (ys[k + 1] - ys[k])).coerceIn(0.0, 1.0); val cut = (xs[k] + (xs[k + 1] - xs[k]) * t).toInt()
                for (px in 0 until min(w, max(0, cut))) { val sx = px + dx; val sy = y - dy; ink[y * w + px] = if (sx < cut && sy in 0 until h) was[sy * w + sx] else 0f } }
            for (k in 0 until steps) { val t = k.toDouble() / steps; carve(xs[k], ys[k], xs[k + 1], ys[k + 1], em * (0.011 + 0.020 * amt * sin(PI * min(1.0, t + 0.12))), em * (0.011 + 0.020 * amt * sin(PI * min(1.0, t + 0.12 + 1.0 / steps)))) }
            for (f in 0 until 2 + (amt * 4).toInt()) { val k = 1 + (rnd() * (steps - 1)).toInt(); var bx = xs[k]; var by = ys[k]; var a = (if (rnd() < 0.5) 0.0 else PI) + (rnd() - 0.5) * 1.3; var thick = em * 0.016
                for (j in 0 until 2 + (rnd() * 3).toInt()) { val l = em * (0.07 + 0.12 * rnd()); val nx = bx + cos(a) * l; val ny = by + sin(a) * l; carve(bx, by, nx, ny, thick, thick * 0.5); bx = nx; by = ny; thick *= 0.5; a += (rnd() - 0.5) * 1.1 } }
        }
    }
    private fun carve(x0: Double, y0: Double, x1: Double, y1: Double, w0: Double, w1: Double) = segment(x0, y0, x1, y1, w0, w1) { i, a -> ink[i] = min(ink[i], (1 - a).toFloat()) }
    /** قطعة مستدقة: `w0` و`w1` نصف السُّمك عند طرفيها. */
    private inline fun segment(x0: Double, y0: Double, x1: Double, y1: Double, w0: Double, w1: Double, mark: (Int, Double) -> Unit) {
        val r = max(w0, w1) + 1; val lx = x1 - x0; val ly = y1 - y0; val l2 = max(1e-6, lx * lx + ly * ly)
        for (y in max(0, floor(min(y0, y1) - r).toInt())..min(h - 1, (max(y0, y1) + r).toInt())) for (x in max(0, floor(min(x0, x1) - r).toInt())..min(w - 1, (max(x0, x1) + r).toInt())) {
            val t = (((x + 0.5 - x0) * lx + (y + 0.5 - y0) * ly) / l2).coerceIn(0.0, 1.0); val d = hypot(x + 0.5 - x0 - lx * t, y + 0.5 - y0 - ly * t); val a = (w0 + (w1 - w0) * t - d + 0.5).coerceIn(0.0, 1.0); if (a > 0) mark(y * w + x, a) }
    }

    // ── ما يحيط بالحرف ──

    /** صقيع: برودة تنزل من رؤوس الحروف في لونها، وإبر بلورية بزوايا الستين تنبت من حوافها. */
    private fun frost(amt: Double, color: Int) {
        // البرودة على الحافة وفي أعلى الحرف، وقلبه يبقى بلونه: يُقرأ أولًا ثم يُحَس باردًا
        val cold = FloatArray(w * h); frostColor = color; val d = depth(); val b = bounds() ?: return
        for (i in cold.indices) if (mask[i] > 0f) { val x = i % w; val y = i / w; val high = 1 - ((y - b[1]).toDouble() / max(1, b[3] - b[1])); val grain = noise(x / (em * 0.045), y / (em * 0.045), 61)
            cold[i] = ((0.85 * exp(-d[i] / (em * (0.022 + 0.020 * amt))) + 0.22 * amt * high + 0.10 * grain * high).coerceIn(0.0, 0.8)).toFloat() }
        frosted = cold; val a = FloatArray(w * h); val rim = rim(); if (rim.isEmpty()) return
        for (n in 0 until (rim.size * (0.05 + 0.09 * amt)).toInt()) {
            val p = rim[(rnd() * rim.size).toInt()]; if (p[3] > 0.1) continue
            val turn = Math.round(atan2(p[3], p[2]) / (PI / 6)) * (PI / 6) + (rnd() - 0.5) * 0.10; val l = em * (0.018 + 0.150 * rnd().pow(4.5) * (0.5 + amt)); val tx = p[0] + cos(turn) * l; val ty = p[1] + sin(turn) * l
            val put = { i: Int, v: Double -> if (v > a[i]) a[i] = v.toFloat() }
            segment(p[0] - p[2] * 2, p[1] - p[3] * 2, tx, ty, em * 0.009, 0.2, put)
            if (l > em * 0.075) for (s in intArrayOf(-1, 1)) for (q in doubleArrayOf(0.42, 0.68)) { val bx = p[0] + cos(turn) * l * q; val by = p[1] + sin(turn) * l * q; segment(bx, by, bx + cos(turn + s * PI / 3) * l * 0.30 * (1.15 - q), by + sin(turn + s * PI / 3) * l * 0.30 * (1.15 - q), em * 0.006, 0.2, put) }
        }
        extra.add(Layer(a, color, color, null, false))
    }

    /** لهب: ألسنة تصعد من جسم الحرف وتدقّ، بلون الحرف عند أصلها ولون النار عند طرفها. */
    private fun flame(amt: Double, base: Int, color: Int) {
        val d = depth(); val a = FloatArray(w * h); val heat = FloatArray(w * h); val tall = em * (0.30 + 0.55 * amt); val pace = max(1.2, em / 64)
        for (y in 0 until h step 2) for (x in 0 until w step 2) {
            val i = y * w + x; if (mask[i] > 0.95f) continue
            var t = 0.0; var best = 0.0; var at = 1.0
            while (t < tall) {
                t += pace; val sy = (y + t).toInt(); if (sy >= h) break
                val sx = (x + t * 0.42 * noise(x / (em * 0.34), (y - t * 0.35) / (em * 0.26), 71)).toInt(); if (sx !in 0 until w) continue
                val from = d[sy * w + sx]; if (from <= 0) continue
                val tongue = 0.16 + 0.84 * max(0.0, noise(sx / (em * 0.115), sy / (em * 0.7), 72)).pow(0.8); val u = t / (tall * tongue); if (u >= 1) continue
                val v = smooth(0.0, em * 0.018, from - em * 0.085 * u); if (v * (1 - u * 0.35) > best) { best = v * (1 - u * 0.35); at = u }
            }
            a[i] = best.toFloat(); heat[i] = at.toFloat()
        }
        widen(a); widen(heat); extra.add(Layer(a, base, color, heat, true))
    }

    /** ما حُسب في صف وعمود من كل اثنين يُستكمل بين جيرانه. */
    private fun widen(a: FloatArray) {
        for (y in 0 until h step 2) for (x in 1 until w step 2) a[y * w + x] = if (x + 1 < w) (a[y * w + x - 1] + a[y * w + x + 1]) / 2 else a[y * w + x - 1]
        for (y in 1 until h step 2) for (x in 0 until w) a[y * w + x] = if (y + 1 < h) (a[(y - 1) * w + x] + a[(y + 1) * w + x]) / 2 else a[(y - 1) * w + x]
    }

    /** برق: صاعقة واحدة تعبر خلف الجملة كلها من أعلاها إلى أسفلها، بفروع تموت، والحروف أمامها كاملة. */
    private fun lightning(amt: Double, color: Int) {
        val core = FloatArray(w * h); val halo = FloatArray(w * h)
        fun bolt(x0: Double, y0: Double, x1: Double, y1: Double, thick: Double, deep: Int) {
            val px = ArrayList<DoubleArray>().apply { add(doubleArrayOf(x0, y0)); add(doubleArrayOf(x1, y1)) }
            repeat(if (deep == 2) 6 else 4) { val next = ArrayList<DoubleArray>(); for (k in 0 until px.size - 1) { val p = px[k]; val q = px[k + 1]; val l = hypot(q[0] - p[0], q[1] - p[1]); val s = (rnd() - 0.5) * l * 0.36; next.add(p); next.add(doubleArrayOf((p[0] + q[0]) / 2 - (q[1] - p[1]) / l * s, (p[1] + q[1]) / 2 + (q[0] - p[0]) / l * s)) }; next.add(px.last()); px.clear(); px.addAll(next) }
            for (k in 0 until px.size - 1) { val fade = 1 - 0.55 * k / px.size
                segment(px[k][0], px[k][1], px[k + 1][0], px[k + 1][1], thick * fade, thick * fade) { i, v -> if (v > core[i]) core[i] = v.toFloat() }
                segment(px[k][0], px[k][1], px[k + 1][0], px[k + 1][1], em * 0.10 * fade, em * 0.10 * fade) { i, _ -> val y = i / w; val x = i % w; val dd = hypot(x - (px[k][0] + px[k + 1][0]) / 2, y - (px[k][1] + px[k + 1][1]) / 2) / (em * 0.10); val v = 0.42 * exp(-dd * dd); if (v > halo[i]) halo[i] = v.toFloat() }
                if (deep > 0 && rnd() < (if (deep == 2) 0.10 else 0.03)) { val a = atan2(px[k + 1][1] - px[k][1], px[k + 1][0] - px[k][0]) + (rnd() - 0.5) * 1.8; val l = em * (0.25 + 0.55 * rnd()); bolt(px[k][0], px[k][1], px[k][0] + cos(a) * l, px[k][1] + sin(a) * l, thick * 0.45, deep - 1) } }
        }
        val b = bounds() ?: return; val slack = em * 0.30
        bolt(b[2] - (b[2] - b[0]) * (0.02 + 0.10 * rnd()), b[1] - slack, b[0] + (b[2] - b[0]) * (0.05 + 0.12 * rnd()), b[3] + slack * 0.6, em * (0.026 + 0.018 * amt), 2)
        extra.add(Layer(halo, color, color, null, true)); extra.add(Layer(core, color, color, null, true))
    }

    /** دخان: أثر خفيف يصعد من رؤوس الحروف ويلتف ثم يذوب. يُحسب بربع المقاس. */
    private fun smoke(amt: Double, color: Int) {
        val q = 4; val sw = w / q; val sh = h / q; var c = FloatArray(sw * sh) { k -> mask[(k / sw) * q * w + (k % sw) * q] }; val sum = FloatArray(sw * sh); val rounds = 30; val e = em / q
        for (n in 1..rounds) {
            val next = FloatArray(sw * sh)
            for (y in 0 until sh) for (x in 0 until sw) { val sx = (x + e * (0.055 * noise(x / (e * 0.30), (y + n * e * 0.06) / (e * 0.30), 81) + 0.035 * noise(x / (e * 0.12), (y + n * e * 0.06) / (e * 0.12), 82) - 0.012)); val sy = y + e * 0.040
                var v = 0f; for (dy in -1..1) for (dx in -1..1) { val ix = (sx + dx).toInt(); val iy = (sy + dy).toInt(); if (ix in 0 until sw && iy in 0 until sh) v += c[iy * sw + ix] }; next[y * sw + x] = v / 9 }
            c = next; for (k in sum.indices) sum[k] += c[k] * (0.055f * n / rounds * (1 - n.toFloat() / (rounds + 1)) * 4f)
        }
        val a = FloatArray(w * h); for (y in 0 until h) for (x in 0 until w) { val fx = (x.toDouble() / q).coerceAtMost(sw - 1.001); val fy = (y.toDouble() / q).coerceAtMost(sh - 1.001); val ix = fx.toInt(); val iy = fy.toInt(); val u = fx - ix; val v = fy - iy; val k = iy * sw + ix
            val s = (sum[k] * (1 - u) + sum[min(k + 1, sum.size - 1)] * u) * (1 - v) + (sum[min(k + sw, sum.size - 1)] * (1 - u) + sum[min(k + sw + 1, sum.size - 1)] * u) * v; val wisp = 0.25 + 0.75 * smooth(-0.35, 0.45, noise(x / (em * 0.15) + 1.3 * noise(x / (em * 0.5), y / (em * 0.4), 84), y / (em * 0.60), 83)); a[y * w + x] = (min(0.46, s * (0.45 + 0.8 * amt)) * wisp).toFloat() }
        extra.add(Layer(a, color, color, null, true))
    }

    // ── هندسة القناع ──

    private fun bounds(): IntArray? { var x0 = w; var y0 = h; var x1 = -1; var y1 = -1; for (y in 0 until h) for (x in 0 until w) if (mask[y * w + x] > 0.5f) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }; return if (x1 < 0) null else intArrayOf(x0, y0, x1, y1) }
    private fun sweep(inside: Boolean): FloatArray {
        val d = FloatArray(w * h) { if ((mask[it] > 0.5f) == inside) 1e6f else 0f }; val g = 1.4142f
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (d[i] == 0f) continue; var v = d[i]; if (x > 0) v = min(v, d[i - 1] + 1); if (y > 0) { v = min(v, d[i - w] + 1); if (x > 0) v = min(v, d[i - w - 1] + g); if (x < w - 1) v = min(v, d[i - w + 1] + g) }; d[i] = v }
        for (y in h - 1 downTo 0) for (x in w - 1 downTo 0) { val i = y * w + x; if (d[i] == 0f) continue; var v = d[i]; if (x < w - 1) v = min(v, d[i + 1] + 1); if (y < h - 1) { v = min(v, d[i + w] + 1); if (x < w - 1) v = min(v, d[i + w + 1] + g); if (x > 0) v = min(v, d[i + w - 1] + g) }; d[i] = v }
        return d
    }
    private fun depth() = sweep(true)
    private fun distance() = sweep(false)
    /** نقاط على حافة الحروف مع اتجاهها إلى الخارج (x، y، nx، ny). */
    private fun rim(): List<DoubleArray> { val out = ArrayList<DoubleArray>(); val s = max(2, (em / 40).toInt())
        for (y in s until h - s) for (x in s until w - s) { if (!on(x, y) || (on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1))) continue
            val gx = (mask[y * w + x - s] - mask[y * w + x + s]).toDouble(); val gy = (mask[(y - s) * w + x] - mask[(y + s) * w + x]).toDouble(); val l = hypot(gx, gy); if (l > 0.2) out.add(doubleArrayOf(x + 0.5, y + 0.5, gx / l, gy / l)) }; return out }

    // ── التركيب والفحص ──

    private fun mix(a: Int, b: Int, t: Double): Int { var o = 0; for (k in 0..2) { val s = 16 - 8 * k; val p = (a shr s) and 255; val q = (b shr s) and 255; o = o or ((p + (q - p) * t).toInt().coerceIn(0, 255) shl s) }; return o }

    private fun compose(from: Int, to: Int, down: Boolean, paper: Int, box: DoubleArray): Result? {
        val out = IntArray(w * h); var whole = 0.0; var kept = 0.0; var spill = 0.0; val cold = frosted
        val span = (if (down) box[3] - box[1] else box[2] - box[0]) * 0.9
        for (y in 0 until h) for (x in 0 until w) {
            val i = y * w + x; var r = 0.0; var g = 0.0; var b = 0.0; var a = 0.0
            fun lay(c: Int, v: Double) { if (v <= 0.003) return; r = ((c shr 16) and 255) * v + r * (1 - v); g = ((c shr 8) and 255) * v + g * (1 - v); b = (c and 255) * v + b * (1 - v); a = v + a * (1 - v) }
            val loose = open(i); if (loose) for (l in extra) if (l.under) lay(if (l.heat != null) mix(l.color, l.tip, l.heat[i].toDouble()) else l.color, l.a[i].toDouble())
            val behind = a; val t = (if (down) (y - box[1]) / span else (box[2] - x) / span).coerceIn(0.0, 1.0); var c = if (from == to) from else mix(from, to, t)
            if (loose && over[i] > 0f) lay(mix(c, 0, shade[i].toDouble()), over[i].toDouble())
            if (cold != null && cold[i] > 0f) c = mix(c, frostColor, cold[i].toDouble())
            lay(c, ink[i].toDouble()); if (loose) for (l in extra) if (!l.under) lay(l.color, l.a[i].toDouble())
            val m = mask[i].toDouble()
            if (m > 0) { whole += m; kept += ink[i] } else { kept += ink[i]; if (a > 0.35) spill += a - behind * 0.6 }
            if (a > 0.004) out[i] = ((a * 255 + 0.5).toInt() shl 24) or ((r / a + 0.5).toInt().coerceAtMost(255) shl 16) or ((g / a + 0.5).toInt().coerceAtMost(255) shl 8) or (b / a + 0.5).toInt().coerceAtMost(255)
        }
        if (whole <= 0) return null
        return Result(out, kept / whole, spill / whole).takeIf { it.kept >= KEEP && it.spill <= SPILL }
    }

    companion object {
        /** أقل ما يبقى من جسم الحروف، وأكثر ما يُضاف حولها (نسبة من مساحتها). */
        const val KEEP = 0.80
        const val SPILL = 0.55
    }
}
