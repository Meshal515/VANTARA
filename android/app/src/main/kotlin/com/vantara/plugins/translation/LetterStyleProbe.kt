package com.vantara.plugins.translation

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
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
    /** كتلة النص المائل في اتجاه ميلها: المحور ونصف العرض ونصف الارتفاع. صندوقها القائم يأكل إطار لوحتها. */
    val tilted: Tilt? = null,
    /** اهتزاز رسمه الخطّاط: نسخ باهتة من الحرف فوقه وتحته (أو عن جانبيه). الحافة حادة في اتجاه وممطوطة في الآخر. */
    val shake: Shake? = null,
    /** كم ضربة في عرض يساوي ارتفاع الحرف: الخط الممشوق الضيق كثير الضربات، والعريض قليلها. */
    val beat: Float = 0f,
) {
    class Edge(val color: Int, val width: Float)
    /** [upright]: يهتز صعودًا ونزولًا. [reach] مدى الأثر من ارتفاع الحرف. */
    class Shake(val upright: Boolean, val reach: Float)
    class Tilt(val cx: Float, val cy: Float, val half: Float, val tall: Float)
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
    fun of(img: RgbImage, ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, paper: IntArray? = null, letters: Int = 0, upright: Boolean = false): LetterInk {
        val boxes = split(ink, x0, y0, lines.filter { it.w > 0 && it.h > 0 }, letters)
        val b = ink.bounds()
        if (b == null || boxes.isEmpty()) return LetterInk(BLACK, null, null, 0f, 0f, 0.17f, 12, WHITE, true)
        val turn = if (upright) 0 else tilt(ink, x0, y0, boxes)
        if (turn != 0) upright(img, ink, x0, y0, boxes, turn, paper)?.let { return it }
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
            // والقريب من الورق يخرج، إلا ما كان من الجهة الأخرى منه: بياض الحرف فوق ورق أصفر وحدّه بنيّ، فهو قلب الحرف داخل حدّه
            val strong = Ring(); if (top >= 40) for (y in 0 until h) for (x in 0 until w) if (inside[y * w + x] && far(img, wx + x, wy + y, back) >= top) strong.add(img, wx + x, wy + y)
            if (top >= 40) { val paperLight = luma(back); val side = if (luma(strong.median()) > paperLight) 1 else -1; for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (!inside[i]) continue
                val px = wx + x; val py = wy + y; val f = far(img, px, py, back)
                if (f * 2 < top && (f <= 36 || (luma(rgb(img.r(px, py), img.g(px, py), img.b(px, py))) - paperLight) * side > -6)) inside[i] = false } }
        }
        var area = 0; var edge = 0; val core = Ring(); val whole = Ring()
        for (y in 0 until h) for (x in 0 until w) { val i = y * w + x; if (!inside[i]) continue
            area++; whole.add(img, wx + x, wy + y)
            // الحافة مزيج مع خلفيتها: اللون من بكسل جيرانه الأربعة حبر
            if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && inside[i - 1] && inside[i + 1] && inside[i - w] && inside[i + w]) core.add(img, wx + x, wy + y) else edge++ }
        if (area == 0) return LetterInk(BLACK, null, null, 0f, 0f, 0.17f, cap, WHITE, true)
        val heft = (2f * area / max(1, edge)) / cap
        val seen = pure(if (core.n >= 12) core else whole, back)
        // أبيض فوق سماوي يُقرأ بحدّه وحده: حدّه يُقاس كما فوق الرسم
        // والقناع قد يشمل حدًّا أعرض من بياض الحرف: قلبه لون وحافته لون، وكلاهما ليس مزيجًا. اللون للقلب، والحدّ يُقاس أدناه
        val d = distances(w, h, inside)
        val framed = flat && run { val rim = Ring(); val middle = Ring(); var most = 0; for (v in d) if (-v > most) most = -v
            if (most >= 5) for (y in 0 until h) for (x in 0 until w) { val v = -d[y * w + x]; if (v == 2) rim.add(img, wx + x, wy + y) else if (v >= most * 3 / 4) middle.add(img, wx + x, wy + y) }
            rim.n >= 24 && middle.n >= 24 && diff(rim.median(), middle.median()) > 110 && !between(rim.median(), middle.median(), back) && contrast(rim.median(), middle.median()) >= 2.2 }
        if (flat && !framed && contrast(seen, back) >= 3.0) { val slant = lean(ink, x0, y0, boxes, area)
            // حرف أرفع من بكسلين كله حافة: رماديه مزيج مع الورق لا لون
            val thin = heft * cap < 3.2f && contrast(seen, back) > 2.2
            val halo = if (luminance(seen) > luminance(back)) aura(ringsOf(img, d, wx, wy, w, h, pad), back, cap) else null
            return LetterInk(if (thin && diff(snap(seen), seen) == 0 && neutral(seen)) (if (luminance(seen) > luminance(back)) WHITE else BLACK) else snap(seen), null, halo, slant, 0f, heft, cap, back, true, if (thin) null else fade(img, ink, x0, y0, boxes, back), !thin && halo == null && torn(ink, x0, y0, boxes, heft * cap), shake = shake(img, snap(seen), back, win, cap), beat = beat(ink, x0, y0, boxes)) }

        // فوق الرسم: مسافة موقَّعة عن حافة الحرف (`d`)، موجبة خارجه وسالبة داخله
        val depth = IntArray(64); for (v in d) if (v < 0) depth[min(63, -v)]++
        var deep = 1; if (framed) { deep = max(2, (63 downTo 1).first { depth[it] > 0 } * 3 / 4) } else run { var seen = 0; for (k in 1..63) { seen += depth[k]; if (seen >= area * 0.55) { deep = k; break } } }
        val heart = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] <= -deep) heart.add(img, wx + x, wy + y)
        val n = outside.n
        // أبيض مموّه امتزج بلون لوحته يبقى أبيض
        val fill = snap(pure(heart, back)).let { if (between(it, WHITE, back) && contrast(it, back) >= 1.8 && diff(it, WHITE) < 90) WHITE else it }
        var stroke: LetterInk.Edge? = null; var glow: LetterInk.Edge? = null
        if (n > 0) {
            val rings = ringsOf(img, d, wx, wy, w, h, pad)
            val c = IntArray(pad + 1) { if (it == 0 || rings[it].n < 24) back else rings[it].median() }
            val tail = Ring(); for (k in max(3, pad * 7 / 10)..pad) tail.merge(rings[k])
            val art = if (tail.n > 0) tail.median() else back
            // حدّ داخل القناع نفسه (قناع الكاشف يشمل الحدّ أحيانًا): لون الحافة غير لون القلب
            var inner = 0
            if (deep >= 3) { val r = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -1) r.add(img, wx + x, wy + y)
                if (diff(r.median(), fill) > 110) { inner = 1; for (k in 2 until deep) { val q = Ring(); for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -k) q.add(img, wx + x, wy + y); if (diff(q.median(), fill) > 110) inner = k else break } } }
            // هالة تتلاشى بعيدًا عن الحرف نور لا حدّ: «THEY WILL REGRET FORSAKING ME!» (المالك، 2 يناير 2027) كان أحمرها يُرسم إطارًا صلبًا
            if (inner == 0 && luminance(fill) > luminance(art)) glow = aura(rings, art, cap)
            val halo = if (pad >= 2) c[2] else back
            val contrast = diff(halo, art)
            val soft = between(halo, fill, art)
            if (glow != null) Unit else if (soft && contrast > 42) {
                // الهالة مزيج الحرف مع ما تحته: حافة مموّهة أو ظل مطبوع، لا حد. وعلى الداكن وحده يكون توهجًا بلون الحرف نفسه
                var lo = 2; while (lo < pad && diff(c[lo], art) >= contrast * 0.30f) lo++
                if (luminance(fill) > luminance(art) && contrast(fill, art) >= 4.5 && lo > cap * 0.14f) glow = LetterInk.Edge(fill, min(lo.toFloat() / cap, 0.45f))
            } else if (contrast > 42 && diff(halo, fill) > 90) {
                // أين يهبط لون الحلقة إلى لون الرسم: هبوط في بكسلين حدّ، وهبوط متدرج توهج
                var hi = 2; while (hi < pad && diff(c[hi + 1], art) >= contrast * 0.75f) hi++
                var lo = hi; while (lo < pad && diff(c[lo], art) >= contrast * 0.30f) lo++
                if (lo - hi <= max(2, (cap * 0.09f).roundToInt())) stroke = LetterInk.Edge(snap(halo), (hi + inner).toFloat() / cap)
                // حلقة التوهج مزيج مع الرسم تحتها: المحايد منها أبيض أو أسود شفّ، لا رمادي
                else glow = LetterInk.Edge(if (neutral(halo)) (if (luminance(halo) > luminance(art)) WHITE else BLACK) else halo, lo.toFloat() / cap)
            } else if (inner > 0) stroke = LetterInk.Edge(snap(Ring().also { r -> for (y in 0 until h) for (x in 0 until w) if (d[y * w + x] == -1) r.add(img, wx + x, wy + y) }.median()), inner.toFloat() / cap)
        }
        return LetterInk(fill, stroke, glow, lean(ink, x0, y0, boxes, area), 0f, heft, cap, back, flat, shake = shake(img, fill, back, win, cap), beat = beat(ink, x0, y0, boxes))
    }

    private fun ringsOf(img: RgbImage, d: IntArray, wx: Int, wy: Int, w: Int, h: Int, pad: Int): Array<Ring> {
        val rings = Array(pad + 1) { Ring() }
        for (y in 0 until h) for (x in 0 until w) { val v = d[y * w + x]; if (v in 1..pad) rings[v].add(img, wx + x, wy + y) }
        return rings
    }

    /**
     * هالة ملوّنة حول حرف فاتح: أول حلقتين مزيج الحرف نفسه، وما بعدهما نور يخفّ خطوة خطوة حتى لون المكان. الحدّ غيرها: لونه ثابت ثم يهبط في
     * بكسلين. اللون لون الحلقة كما هي (نصف مضيئة)، فمن يرسمها فوق المكان نفسه يعيد ما رسمه الخطّاط.
     */
    private fun aura(rings: Array<Ring>, art: Int, cap: Int): LetterInk.Edge? {
        val pad = rings.size - 1; val from = if (cap < 34) 2 else 3
        if (pad < from + 2 || rings[from].n < 24) return null
        fun lift(k: Int): Int = if (rings[k].n < 24) 0 else rings[k].median().let { c -> maxOf(ch(c, 0) - ch(art, 0), ch(c, 1) - ch(art, 1), ch(c, 2) - ch(art, 2)) }
        val first = rings[from].median(); val top = lift(from); if (top < 22) return null
        // نور له لون: أحمر أو سماوي أو بنفسجي. الرمادي مزيج الحرف مع مكانه
        val rise = intArrayOf(ch(first, 0) - ch(art, 0), ch(first, 1) - ch(art, 1), ch(first, 2) - ch(art, 2)); if (rise.max() - rise.min() < top * 0.45f) return null
        var high = from; while (high < pad && lift(high + 1) >= top * 0.8f) high++
        var low = high; while (low < pad && lift(low) >= top * 0.3f) low++
        if (low - high < max(2, high / 2 + 1) || low < max(4, (cap * 0.1f).roundToInt())) return null
        // تُرسم بنواتها لا بذيلها: حيث يبقى نصف نورها، وبلونها أنصع مرة ونصفًا. ذيل باهت عريض فوق نقش الفقاعة يُرى لطخة لا نورًا
        var core = from; while (core < low && lift(core) >= top * 0.5f) core++
        return LetterInk.Edge(rgb(glare(first, art, 0), glare(first, art, 1), glare(first, art, 2)), min(core * 1.25f / cap, 0.30f))
    }

    /**
     * هالة كلام مضيء: [reach] بُعد آخر نورها عن الحرف، فيُمسح كله ولا تبقى سحابة حول مكان الكلام. صفر حين يُرى الرسم خلالها (زخرفة بين
     * السطرين): مسحه أسوأ من بقية نور فوقه. و[overArt] ما يليها ليس لونًا واحدًا (دم، رسم، نقش)
     * ولا تدرّجًا أملس (ذاك للتدرّج: الترميم يترك فيه أثرًا).
     */
    internal class Glow(val reach: Int, val overArt: Boolean, /** بُعد النور نفسه، رُئي الرسم خلاله أم لا. */ val light: Int)
    internal fun glowOf(img: RgbImage, ink: ByteMask, gh: Int): Glow? {
        val b = ink.bounds() ?: return null; val pad = (gh * 0.8f).toInt().coerceIn(6, 40); val wx = max(0, b[0] - pad); val wy = max(0, b[1] - pad)
        val w = min(img.width, b[2] + pad) - wx; val h = min(img.height, b[3] + pad) - wy; if (w < 12 || h < 12) return null
        val inside = BooleanArray(w * h) { ink[wx + it % w, wy + it / w].toInt() != 0 }; val d = distances(w, h, inside); val rings = ringsOf(img, d, wx, wy, w, h, pad)
        val body = Ring(); val tail = Ring(); for (i in d.indices) if (d[i] <= -2) body.add(img, wx + i % w, wy + i / w)
        val from = max(3, pad * 7 / 10); for (k in from..pad) tail.merge(rings[k]); if (body.n < 24 || tail.n < 60) return null
        val art = tail.median(); if (luminance(body.median()) < luminance(art) + 0.2 || aura(rings, art, gh) == null) return null
        var reach = 3; while (reach < pad && rings[reach].n >= 24 && rings[reach].median().let { c -> (0..2).any { abs(ch(c, it) - ch(art, it)) > 5 } }) reach++
        var far = 0; var rough = 0
        for (i in d.indices) { if (d[i] !in from..pad) continue; val x = wx + i % w; val y = wy + i / w; if (far(img, x, y, art) > 22) far++
            if (x + 1 < img.width && y + 1 < img.height) { val here = rgb(img.r(x, y), img.g(x, y), img.b(x, y)); if (far(img, x + 1, y, here) > 9 || far(img, x, y + 1, here) > 9) rough++ } }
        // ما يُرى داخل الهالة مقابل نورها: أقل من خمسيه سادة أو حبيبات تعود بالترميم، وأكثر منه رسم
        val edge = min(max(3, gh / 7), pad); val lift = rings[edge].median().let { c -> (0..2).maxOf { abs(ch(c, it) - ch(art, it)) } }; val seen = IntArray(256); var n = 0
        for (i in d.indices) if (d[i] in edge..reach) { seen[far(img, wx + i % w, wy + i / w, rings[d[i]].median())]++; n++ }
        var half = n / 2; var drawn = 0; while (drawn < 255 && half >= seen[drawn]) { half -= seen[drawn]; drawn++ }
        return Glow(if (drawn > lift * 0.41f) 0 else reach, far > tail.n * 0.1f && rough > tail.n * 0.05f, reach)
    }

    /** لون الحرف من ثُمنه الأبعد عن ورقه حين يكون محايدًا: القناع يحمل معه حواف الحرف ورسمًا رماديًا قربه، فيصير وسيط الأسود رماديًا. */
    private fun pure(ring: Ring, back: Int): Int {
        val mid = ring.median(); if (ring.n < 24) return mid
        val far = ring.at(if (luminance(mid) > luminance(back)) 0.88f else 0.12f)
        // أبيض رفيع صبغته هالته ورديًا: أسطع ما فيه أبيض أو يكاد. والوردي المقصود ورديّ في أسطعه أيضًا
        if (!neutral(mid)) return if (luminance(mid) > luminance(back) && minOf(ch(far, 0), ch(far, 1), ch(far, 2)) >= 214 && spread(far) * 2 < spread(mid)) WHITE else mid
        return if (neutral(far)) far else mid
    }

    private fun glare(c: Int, on: Int, k: Int) = (ch(on, k) + (ch(c, k) - ch(on, k)) * 1.5f).toInt().coerceIn(0, 255)
    private fun spread(c: Int) = maxOf(ch(c, 0), ch(c, 1), ch(c, 2)) - minOf(ch(c, 0), ch(c, 1), ch(c, 2))
    private fun luma(c: Int) = (ch(c, 0) * 54 + ch(c, 1) * 183 + ch(c, 2) * 19) shr 8

    /** على القطعة الواصلة بين [a] و[b]: لون مزيج منهما، لا لون ثالث رسمه الخطّاط. */
    private fun between(c: Int, a: Int, b: Int): Boolean {
        var dot = 0.0; var all = 0.0
        for (k in 0..2) { val d = ch(b, k) - ch(a, k); dot += (ch(c, k) - ch(a, k)) * d.toDouble(); all += d.toDouble() * d }
        if (all < 400) return false
        val t = dot / all
        return t in 0.08..0.97 && (0..2).maxOf { k -> abs(ch(a, k) + (ch(b, k) - ch(a, k)) * t - ch(c, k)) } <= 30
    }

    /**
     * طول الحافة بين لون الحرف ولون ورقه، أفقيًا وعموديًا: وسيط مئات العبورات. خط مطبوع حافته بكسلان أو ثلاثة في الاتجاهين، وخط
     * مهزوز تمتد حافته في اتجاه اهتزازه وحده. بلوغ الاتجاهين معًا تمويه لا اهتزاز.
     */
    private fun shake(img: RgbImage, fill: Int, paper: Int, b: Box, cap: Int): LetterInk.Shake? {
        if (cap < 14) return null
        val d = IntArray(3) { ch(fill, it) - ch(paper, it) }; val len = d.sumOf { it * it }; if (len < 6000) return null
        val pad = cap / 3; val x1 = max(0, b.x1 - pad); val x2 = min(img.width, b.x2 + pad); val y1 = max(0, b.y1 - pad); val y2 = min(img.height, b.y2 + pad)
        fun ink(x: Int, y: Int) = ((img.r(x, y) - ch(paper, 0)) * d[0] + (img.g(x, y) - ch(paper, 1)) * d[1] + (img.b(x, y) - ch(paper, 2)) * d[2]).toFloat() / len
        val most = cap * 2 / 3
        fun edges(across: Boolean): Pair<Int, Int> {
            val seen = IntArray(most + 1); var n = 0; val lines = if (across) y1 until y2 step 2 else x1 until x2 step 2; val from = if (across) x1 else y1; val to = if (across) x2 else y2
            for (l in lines) { var last = -1; var side = 0
                for (k in from until to) { val v = if (across) ink(k, l) else ink(l, k); val now = if (v > 0.8f) 1 else if (v < 0.15f) -1 else 0
                    if (now == 0) continue
                    if (side != 0 && now != side && k - last <= most) { seen[k - last]++; n++ }
                    side = now; last = k } }
            var at = 0; var sum = 0; while (at < most && sum + seen[at] < n / 2) { sum += seen[at]; at++ }
            return at to n
        }
        val (wide, n) = edges(true); val (tall, m) = edges(false)
        if (n < 40 || m < 40) return null
        val long = max(wide, tall); val short = max(1, min(wide, tall))
        return if (long >= max(4, (cap * 0.07f).roundToInt()) && long >= short * 2) LetterInk.Shake(tall > wide, long.toFloat() / cap) else null
    }

    private fun beat(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>): Float {
        var runs = 0; var rows = 0f
        for (l in lines) for (y in l.y1 + l.h * 3 / 10 until l.y2 - l.h * 3 / 10) { if (y - y0 !in 0 until ink.height) continue
            var on = false; for (x in max(l.x1, x0) until min(l.x2, x0 + ink.width)) { val v = ink[x - x0, y - y0].toInt() != 0; if (v && !on) runs++; on = v }
            rows += l.w.toFloat() / max(1, l.h) }
        return if (rows < 1f) 0f else runs / rows
    }

    /** سطران مموّهان يصلان صندوقًا واحدًا، فيُقرآن حرفًا بضعف ارتفاعه: يُفصلان عند صف يكاد يخلو بين صفّين ممتلئين. */
    /**
     * أسطر الحرف الحقيقية: [letters] حروف النص المقروء (0: لم يُقرأ). صندوق فيه طرف سطر جاره يُقص إلى سطره، وصندوق ضم سطرين كاملين
     * يُقسم إن لم يُقرأ نصه أو كانت حروفه أكثر مما يتسع له سطر بارتفاعه («SEE» وحدها لا تُقسم).
     */
    internal fun split(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, letters: Int): List<Box> {
        val merged = letters == 0 || letters > lines.sumOf { (it.w / (it.h * 0.8f)).toDouble() } * 1.6
        return lines.flatMap { b -> val parts = rows(ink, x0, y0, b); val tall = parts.maxOf { it.h }; val full = parts.filter { it.h >= tall * 0.6f }; if (full.size == 1 || merged) full else listOf(b) }
    }

    internal fun rows(ink: ByteMask, x0: Int, y0: Int, b: Box): List<Box> {
        if (b.h < 24) return listOf(b)
        val n = IntArray(b.h) { k -> val y = b.y1 + k - y0; if (y !in 0 until ink.height) 0 else (max(b.x1, x0) until min(b.x2, x0 + ink.width)).count { x -> ink[x - x0, y].toInt() != 0 } }
        var cut = -1; var low = Int.MAX_VALUE
        for (k in b.h / 4 until b.h * 3 / 4) if (n[k] < low) { low = n[k]; cut = k }
        if (cut < 0) return listOf(b)
        // فراغ بين سطرين ضيق: قلب كل سطر على بُعد ربع الارتفاع منه ممتلئ. ووسط «ALRIGHT» خفيف كله، فلا يُقسم سطر واحد
        fun near(at: Int) = (max(0, at - 2)..min(b.h - 1, at + 2)).sumOf { n[it] } / 5f
        val side = min(near(cut - b.h / 4), near(cut + b.h / 4))
        if (low > side * (if (cut * 100 / b.h in 40..60) 0.5f else 0.12f)) return listOf(b)
        return rows(ink, x0, y0, Box(b.x1, b.y1, b.x2, b.y1 + cut)) + rows(ink, x0, y0, Box(b.x1, b.y1 + cut, b.x2, b.y2))
    }

    // ── لوحة مائلة ──

    /**
     * ميل الأسطر كلها عن الأفق بالدرجات، أو 0: على الزاوية الصحيحة تجتمع نقاط كل سطر في صفوفه ويفرغ ما بينها. الأسطر الآتية من
     * الكاشف قائمة، فلوحة مائلة تصل سطرًا واحدًا بطول النص كله؛ لذلك يُقاس الحبر نفسه لا صناديقه.
     */
    internal fun tilt(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>): Int {
        // أسطر بينها فراغ أفقي صريح مستقيمة: المائل يتداخل صندوق سطره مع جاره
        val order = lines.sortedBy { it.y1 }; val tall = order.maxOf { it.h }
        if (order.size > 1 && order.maxOf { it.w } >= tall * 2.5f && order.zipWithNext().all { (a, b) -> b.y1 > a.y2 }) return 0
        val pts = sample(ink, x0, y0, lines); val n = pts.n
        if (n < 120) return 0
        val x = pts.xs; val y = pts.ys
        var x1 = Int.MAX_VALUE; var x2 = Int.MIN_VALUE; var y1 = Int.MAX_VALUE; var y2 = Int.MIN_VALUE
        for (i in 0 until n) { x1 = min(x1, x[i]); x2 = max(x2, x[i]); y1 = min(y1, y[i]); y2 = max(y2, y[i]) }
        if (x2 - x1 < 40 || x2 - x1 < (y2 - y1) * 0.7f) return 0
        val cx = (x1 + x2) / 2; val cy = (y1 + y2) / 2; val reach = (x2 - x1) + (y2 - y1) + 8; val rows = IntArray(reach)
        // صف بسماكة عُشر ارتفاع سطر: النقاط عيّنة، فالصف الرفيع ضجيج
        val bin = max(1f, (y2 - y1) / 90f)
        fun score(deg: Int): Double {
            rows.fill(0); val a = Math.toRadians(deg.toDouble()); val s = sin(a); val c = cos(a)
            for (i in 0 until n) { val v = ((-(x[i] - cx) * s + (y[i] - cy) * c) / bin).roundToInt() + reach / 2; if (v in rows.indices) rows[v]++ }
            var sum = 0.0; for (r in rows) sum += r.toDouble() * r; return sum
        }
        // كتلة مربعة تصطف حروفها صدفة على زاوية: تحتاج دليلًا أقوى من سطر طويل
        val level = (-2..2).maxOf(::score); var best = 0; var top = level
        for (a in -TILT..TILT) if (abs(a) >= 4) { val s = score(a); if (s > top) { top = s; best = a } }
        return if (abs(best) in 4 until TILT && top > level * (if (x2 - x1 >= (y2 - y1) * 1.5f) 1.12 else 1.3)) best else 0
    }
    private const val TILT = 32

    /** الكتلة المائلة تُعدَّل قائمةً وتُقاس كأي نص: ارتفاع حرفها وحدّها ولونها، ثم تحمل ميلها وكتلتها في اتجاهه. */
    private fun upright(img: RgbImage, ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, deg: Int, paper: IntArray?): LetterInk? {
        val a = Math.toRadians(deg.toDouble()); val s = sin(a).toFloat(); val c = cos(a).toFloat()
        val all = lines.reduce { p, q -> p.union(q) }; val mx = (all.x1 + all.x2) / 2f; val my = (all.y1 + all.y2) / 2f
        var u1 = Float.MAX_VALUE; var u2 = -u1; var v1 = u1; var v2 = -u1
        for (y in max(all.y1, y0) until min(all.y2, y0 + ink.height)) for (x in max(all.x1, x0) until min(all.x2, x0 + ink.width)) if (ink[x - x0, y - y0].toInt() != 0) {
            val u = (x - mx) * c + (y - my) * s; val v = -(x - mx) * s + (y - my) * c
            u1 = min(u1, u); u2 = max(u2, u); v1 = min(v1, v); v2 = max(v2, v) }
        val pad = 24; val w = (u2 - u1).toInt() + 2 * pad; val h = (v2 - v1).toInt() + 2 * pad
        if (w !in 48..4000 || h !in 48..4000) return null
        val flat = ByteArray(w * h * 3); val mask = ByteMask(w, h); val count = IntArray(h)
        for (y in 0 until h) for (x in 0 until w) {
            val u = u1 - pad + x; val v = v1 - pad + y; val px = (mx + u * c - v * s).roundToInt(); val py = (my + u * s + v * c).roundToInt()
            val qx = px.coerceIn(0, img.width - 1); val qy = py.coerceIn(0, img.height - 1); val i = (y * w + x) * 3
            flat[i] = img.r(qx, qy).toByte(); flat[i + 1] = img.g(qx, qy).toByte(); flat[i + 2] = img.b(qx, qy).toByte()
            if (px in all.x1 until all.x2 && py in all.y1 until all.y2 && px - x0 in 0 until ink.width && py - y0 in 0 until ink.height && ink[px - x0, py - y0].toInt() != 0) { mask.data[y * w + x] = 1; count[y]++ }
        }
        val least = count.max() * 0.06f; val rows = ArrayList<Box>(); var from = -1
        for (y in 0..h) { val on = y < h && count[y] > least; if (on && from < 0) from = y; if (!on && from >= 0) { rows += Box(pad, from, w - pad, y); from = -1 } }
        val tall = rows.maxOfOrNull { it.h } ?: return null; val kept = rows.filter { it.h >= tall * 0.4f }
        val own = of(RgbImage(w, h, flat), mask, 0, 0, kept, paper, upright = true)
        val u = (u1 + u2) / 2; val v = (v1 + v2) / 2
        return LetterInk(own.fill, own.stroke, own.glow, own.slant, deg.toFloat(), own.heft, own.cap, own.paper, own.flat, own.fade, own.torn, shake = own.shake, beat = own.beat, tilted =
            LetterInk.Tilt(mx + u * c - v * s, my + u * s + v * c, (u2 - u1) / 2, (v2 - v1) / 2))
    }

    private class Points(val xs: IntArray, val ys: IntArray, val ls: IntArray, val n: Int)
    private fun sample(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, area: Int = ink.count()): Points {
        val xs = IntArray(MAX_POINTS); val ys = IntArray(MAX_POINTS); val ls = IntArray(MAX_POINTS)
        val step = max(1, ceil(area.toDouble() / MAX_POINTS).toInt()) or 1
        var n = 0; var k = 0
        for ((i, l) in lines.withIndex()) for (y in max(l.y1, y0) until min(l.y2, y0 + ink.height)) for (x in max(l.x1, x0) until min(l.x2, x0 + ink.width))
            if (ink[x - x0, y - y0].toInt() != 0 && k++ % step == 0 && n < MAX_POINTS) { xs[n] = x; ys[n] = y; ls[n] = i; n++ }
        return Points(xs, ys, ls, n)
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

    /** ميل الحروف: أعمدة أحدّ. أعلى مجموع مربعات بين زوايا قليلة على عيّنة نقاط. */
    private fun lean(ink: ByteMask, x0: Int, y0: Int, lines: List<Box>, area: Int): Float {
        val p = sample(ink, x0, y0, lines, area); val xs = p.xs; val ys = p.ys; val ls = p.ls; val n = p.n
        if (n < 60) return 0f
        val left = lines.minOf { it.x1 }; val right = lines.maxOf { it.x2 }; val tall = lines.maxOf { it.h }
        val stride = right - left + 2 * tall + 8; val cols = IntArray(stride * lines.size)
        fun score(deg: Int): Double {
            cols.fill(0); val t = tan(Math.toRadians(deg.toDouble()))
            for (i in 0 until n) { val l = lines[ls[i]]; val c = (xs[i] - left + tall + t * (ys[i] - (l.y1 + l.y2) / 2)).toInt(); if (c in 0 until stride) cols[ls[i] * stride + c]++ }
            var s = 0.0; for (v in cols) s += v.toDouble() * v; return s
        }
        val upright = score(0); var best = 0; var top = upright
        for (a in -8..24 step 2) { val s = score(a); if (s > top) { top = s; best = a } }
        return if (top > upright * 1.05) best.toFloat() else 0f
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
        fun median() = at(0.5f)
        fun at(part: Float): Int { if (n == 0) return WHITE
            val out = IntArray(3); for (c in 0..2) { var s = 0; for (v in 0..255) { s += h[c * 256 + v]; if (s >= n * part) { out[c] = v; break } } }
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
        return if (hi - lo > 38) c else if (hi < 58) BLACK else if (lo > 205) WHITE else c
    }

    private fun neutral(c: Int, by: Int = 38) = (0..2).maxOf { ch(c, it) } - (0..2).minOf { ch(c, it) } <= by

    fun luminance(c: Int): Double {
        fun f(v: Int): Double { val s = v / 255.0; return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4) }
        return 0.2126 * f(ch(c, 0)) + 0.7152 * f(ch(c, 1)) + 0.0722 * f(ch(c, 2))
    }
    fun contrast(a: Int, b: Int): Double { val x = luminance(a); val y = luminance(b); return (max(x, y) + 0.05) / (min(x, y) + 0.05) }

    /** الأسود أو الأبيض، أيهما أبعد عن اللون. */
    fun against(c: Int) = if (contrast(BLACK, c) >= contrast(WHITE, c)) BLACK else WHITE

    /**
     * لون الرسّام على خلفيته: يُدفع في جهته نفسها حتى يُقرأ، ولا يُقلب. أبيض فوق أزرق يبقى أبيض، وما نقصه من تباين يأتي به [rim].
     * كان الأبيض فوق السماوي يخرج رماديًا غامقًا (بطاقات «ENHANCEMENT SUCCESSFUL»، المالك 2 يناير 2027).
     */
    fun artist(fill: Int, on: Int, need: Double = 4.5): Int {
        if (contrast(fill, on) >= need) return fill
        val end = if (luminance(fill) >= luminance(on)) WHITE else BLACK
        // اللون المقصود يبقى لونًا: ثلث الطريق لا كله. والمحايد يأخذ طرفه
        val most = if (neutral(fill)) 10 else 3
        for (k in 1..most) { val c = blend(fill, end, k / 10.0); if (contrast(c, on) >= need) return c }
        return blend(fill, end, most / 10.0)
    }

    /** لون الحد من لون المكان نفسه، أغمق أو أفتح حتى يفصل الحرف عنه: كحلي حول الأبيض فوق الأزرق، لا أسود. */
    fun rim(fill: Int, on: Int, need: Double = 4.5): Int {
        val end = if (luminance(fill) > 0.25) 0x000000 else WHITE
        // فوق رسم محايد لا لون يُؤخذ منه: أسود أو أبيض صريح
        if (!neutral(on)) for (k in 1..9) { val c = blend(on, end, k / 10.0); if (contrast(c, fill) >= need) return c }
        return if (end == WHITE) WHITE else BLACK
    }

    private fun blend(a: Int, b: Int, t: Double) = rgb((ch(a, 0) + (ch(b, 0) - ch(a, 0)) * t).toInt(), (ch(a, 1) + (ch(b, 1) - ch(a, 1)) * t).toInt(), (ch(a, 2) + (ch(b, 2) - ch(a, 2)) * t).toInt())

    /** يغمّق اللون أو يفتّحه بصبغته نفسها حتى يُقرأ على خلفيته: التباين شرط لا يُتجاوز. */
    fun readable(fill: Int, on: Int, need: Double = 4.5): Int {
        if (contrast(fill, on) >= need) return fill
        val end = against(on)
        for (k in 1..10) { val t = k / 10.0; val c = rgb((ch(fill, 0) + (ch(end, 0) - ch(fill, 0)) * t).toInt(), (ch(fill, 1) + (ch(end, 1) - ch(fill, 1)) * t).toInt(), (ch(fill, 2) + (ch(end, 2) - ch(fill, 2)) * t).toInt())
            if (contrast(c, on) >= need) return c }
        return end
    }
}
