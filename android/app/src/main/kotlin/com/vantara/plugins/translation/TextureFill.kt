package com.vantara.plugins.translation

/**
 * E2t: ما تحت الحرف من الصورة نفسها. تنقيط المانجا وخشب الجدار وورق اللافتة وخطوط النافذة تتكرر قرب الحرف، فتُكمل بلاطةً بلاطة من حافة القناع إلى
 * داخله: كل بلاطة تُنسخ من موضع قريب يطابق ما حولها بكسلًا ببكسل، وما فيه خط يُكمل قبل السادة. فالنقطة تكمل نقطة والخط يكمل خطًا، بلا طمس ولا نموذج.
 *
 * كله أو لا شيء: قطعة في محيطها ما لا مثيل له (شعر، وجه) تبقى كلها للترميم. لو مُلئ سهلها وحده لزحف البياض على ما يجب أن يعبر خلف الكلام.
 */
internal object TextureFill {
    /** متوسط فرق البلاطة المقبول لكل قناة. تنقيط بطوره الصحيح 3 إلى 8، ورسم لا يطابق 25 فأكثر. */
    const val MATCH = 9f
    /** مطابقة يُكتفى بها دون بحث أوسع، وتقدير يصدق على محيطه. */
    private const val TRUE = 4f
    private const val NEAR = 64
    /** قطعة أكبر من هذا لا تُجرَّب: الترميم أسرع منها. */
    private const val MOST = 160_000

    /** [pixels] مواضعها في الصورة، و[colors] ثلاثة لكل موضع. */
    class Patch(val pixels: IntArray, val colors: ByteArray, val error: Float)
    class Plan(val patches: List<Patch>, /** ما لم يوجد له مثيل. */ val rest: ByteMask)

    /** [avoid]: حروف لا تُمسح الآن، لا يُنسخ منها. [guess]: تقدير أنعم لما تحت الحروف (تدرّج الفقاعة الشفافة): يُؤخذ به حيث يصدق على محيطه. */
    fun plan(img: RgbImage, mask: ByteMask, avoid: ByteMask?, gh: Int, guess: ((Int, Int, Int) -> Int)? = null): Plan {
        val w = img.width; val rest = ByteMask(w, img.height); val out = ArrayList<Patch>(); val (labels, comps) = mask.components(true)
        // حرف في وسط السطر مصدره أبعد من مدى البحث وكل ما حوله حروف: يكمل مما امتلأ قبله. فالقطع دورات، وكل دورة ترى ما أُنجز
        val canvas = img.copy(); val done = ByteMask(w, img.height); var left = comps.toList()
        for (pass in 0 until 4) {
            val next = ArrayList<ByteMask.Component>()
            for (c in left) {
                val patch = if (c.area > MOST) null else Piece(canvas, mask, done, avoid, labels, c, gh, guess).fill()
                if (patch == null) { next.add(c); continue }
                out.add(patch); for (k in patch.pixels.indices) { val p = patch.pixels[k]; done.data[p] = 1; for (q in 0..2) canvas.data[p * 3 + q] = patch.colors[k * 3 + q] }
            }
            if (next.size == left.size || next.isEmpty()) { left = next; break }; left = next
        }
        for (c in left) for (y in c.y0 until c.y1) for (x in c.x0 until c.x1) if (labels[y * w + x] == c.label) rest.data[y * w + x] = 1
        return Plan(out, rest)
    }

    private class Piece(img: RgbImage, mask: ByteMask, done: ByteMask, avoid: ByteMask?, private val labels: IntArray, private val c: ByteMask.Component, gh: Int, private val guess: ((Int, Int, Int) -> Int)?) {
        private val r = (gh / 7).coerceIn(4, 7); private val side = 2 * r + 1; private val pad = NEAR + side
        private val x0 = maxOf(0, c.x0 - pad); private val y0 = maxOf(0, c.y0 - pad); private val w = minOf(img.width, c.x1 + pad) - x0; private val h = minOf(img.height, c.y1 + pad) - y0
        private val full = img.width; private val px = ByteArray(w * h * 3)
        /** 1 أصل يُنسخ منه، 2 مُلئ الآن، 3 أصل لا يُنسخ منه، 0 مجهول. */
        private val state = ByteArray(w * h); private val bad = IntArray((w + 1) * (h + 1)); private val from = IntArray(w * h)
        init {
            for (y in 0 until h) { System.arraycopy(img.data, ((y + y0) * full + x0) * 3, px, y * w * 3, w * 3); for (x in 0 until w) { val j = (y + y0) * full + x + x0
                state[y * w + x] = if (labels[j] == c.label) 0 else if (done.data[j].toInt() != 0) 2 else if (mask.data[j].toInt() != 0 || avoid != null && avoid.data[j].toInt() != 0) 3 else 1 } }
            for (y in 0 until h) for (x in 0 until w) bad[(y + 1) * (w + 1) + x + 1] = (if (state[y * w + x].toInt() == 1) 0 else 1) + bad[y * (w + 1) + x + 1] + bad[(y + 1) * (w + 1) + x] - bad[y * (w + 1) + x]
        }
        private fun clean(x: Int, y: Int): Boolean { val a = x - r; val b = y - r; val e = x + r + 1; val f = y + r + 1; return a >= 0 && b >= 0 && e <= w && f <= h && bad[f * (w + 1) + e] - bad[b * (w + 1) + e] - bad[f * (w + 1) + a] + bad[b * (w + 1) + a] == 0 }

        private val know = IntArray(side * side); private var n = 0
        private var best = 0f; private var bd = 0
        private fun error(d: Int, stop: Float): Float {
            var s = 0; val limit = (stop * n * 3).toInt()
            for (k in 0 until n) { val p = know[k] * 3; val q = (know[k] + d) * 3
                s += Math.abs((px[p].toInt() and 255) - (px[q].toInt() and 255)) + Math.abs((px[p + 1].toInt() and 255) - (px[q + 1].toInt() and 255)) + Math.abs((px[p + 2].toInt() and 255) - (px[q + 2].toInt() and 255)); if (s > limit) return Float.MAX_VALUE }
            return s / 3f / n
        }
        /** مصدر معلوم كله، ولو مما مُلئ: سطر أطول من مدى البحث يكمل خطه من طرفه إلى وسطه. */
        private fun settled(x: Int, y: Int): Boolean { if (x - r < 0 || y - r < 0 || x + r >= w || y + r >= h) return false; for (b in y - r..y + r) for (a in x - r..x + r) if (!known(b * w + a)) return false; return true }
        private fun consider(cx: Int, cy: Int, dx: Int, dy: Int, filled: Boolean = false) { if (dx == 0 && dy == 0 || !(clean(cx + dx, cy + dy) || filled && settled(cx + dx, cy + dy))) return; val e = error(dy * w + dx, best); if (e < best) { best = e; bd = dy * w + dx } }

        /** متى تغيّر ما حول الموضع: بلاطة لم تجد مثيلًا لا تُعاد إلا إن امتلأ شيء قربها. */
        private val touched = IntArray(w * h); private val failed = IntArray(w * h) { -1 }; private var clock = 0

        fun fill(): Patch? {
            var left = c.area; val queue = ArrayList<Int>(); var tries = 0; var miss = 0; var sum = 0.0; var tiles = 0; val most = c.area / (side * side) * 5 + 160; var first = true
            while (left > 0) {
                // الواجهة: مجهول يجاور معلومًا. ما في محيطه خط أو حافة أولًا
                queue.clear()
                for (y in maxOf(1, c.y0 - y0) until minOf(h - 1, c.y1 - y0)) for (x in maxOf(1, c.x0 - x0) until minOf(w - 1, c.x1 - x0)) { val i = y * w + x; if (state[i].toInt() == 0 && (known(i - 1) || known(i + 1) || known(i - w) || known(i + w)) && touched[i] > failed[i]) queue.add(i) }
                if (queue.isEmpty()) return null // ما بقي لا مثيل له: شعر أو خط لا يكمله جواره
                val order = queue.map { it to edge(it) }.sortedByDescending { it.second }
                for ((i, _) in order) {
                    if (state[i].toInt() != 0) continue
                    val cx = i % w; val cy = i / w; n = 0
                    for (y in maxOf(0, cy - r)..minOf(h - 1, cy + r)) for (x in maxOf(0, cx - r)..minOf(w - 1, cx + r)) if (known(y * w + x)) know[n++] = y * w + x
                    if (n < side * side * 0.3f) { failed[i] = clock; continue }
                    if (++tries > most) return null
                    val soft = guess?.let { g -> var s = 0f; var far = 0; for (k in 0 until n) { val j = know[k]; val e = (0..2).sumOf { q -> Math.abs((px[j * 3 + q].toInt() and 255) - g(j % w + x0, j / w + y0, q)) } / 3f; s += e; if (e > 28) far++ }; (s + far * 40f) / n } ?: Float.MAX_VALUE
                    best = MATCH; bd = 0
                    if (soft > TRUE) {
                        // ما استعملته البلاطات المجاورة أولًا: النقش يكمل بطوره
                        for (k in 0 until n step 7) { val d = from[know[k]]; if (d != 0) { val dy = Math.round(d / w.toFloat()); consider(cx, cy, d - dy * w, dy, true) } }
                        // ثم على امتداد السطر والعمود ولو مما امتلأ: خط يكمل نفسه
                        if (best > TRUE) for (t in r + 1..NEAR) { consider(cx, cy, -t, 0, true); consider(cx, cy, t, 0, true); consider(cx, cy, 0, -t, true); consider(cx, cy, 0, t, true) }
                        if (best > TRUE) { var q = 2; while (q <= NEAR && best > 1f) { for (t in -q..q) { consider(cx, cy, t, -q); consider(cx, cy, t, q); if (t > -q && t < q) { consider(cx, cy, -q, t); consider(cx, cy, q, t) } }; q++ } }
                    }
                    val smooth = soft <= TRUE || soft < best * 1.2f && soft <= MATCH
                    if (!smooth && bd == 0) { failed[i] = clock; miss++; if (first && miss > 40 && miss > tries * 0.7f) return null; continue }
                    clock++
                    for (y in maxOf(0, cy - r)..minOf(h - 1, cy + r)) for (x in maxOf(0, cx - r)..minOf(w - 1, cx + r)) { val j = y * w + x; if (state[j].toInt() != 0) continue
                        if (smooth) for (q in 0..2) px[j * 3 + q] = guess!!(x + x0, y + y0, q).toByte() else { val s = j + bd; px[j * 3] = px[s * 3]; px[j * 3 + 1] = px[s * 3 + 1]; px[j * 3 + 2] = px[s * 3 + 2]; from[j] = bd }
                        state[j] = 2; left-- }
                    for (y in maxOf(0, cy - 2 * r)..minOf(h - 1, cy + 2 * r)) for (x in maxOf(0, cx - 2 * r)..minOf(w - 1, cx + 2 * r)) touched[y * w + x] = clock
                    sum += if (smooth) soft else best; tiles++
                }
                first = false
            }
            val at = IntArray(c.area); val col = ByteArray(c.area * 3); var k = 0
            for (i in state.indices) if (state[i].toInt() == 2 && labels[(i / w + y0) * full + i % w + x0] == c.label) { at[k] = (i / w + y0) * full + i % w + x0; for (q in 0..2) col[k * 3 + q] = px[i * 3 + q]; k++ }
            return Patch(at, col, (sum / maxOf(1, tiles)).toFloat())
        }
        private fun known(i: Int) = state[i].toInt() != 0 && state[i].toInt() != 3
        private fun edge(i: Int): Int { var a = 255; var b = 0; val x = i % w; val y = i / w
            for (yy in maxOf(0, y - 3)..minOf(h - 1, y + 3)) for (xx in maxOf(0, x - 3)..minOf(w - 1, x + 3)) { val j = yy * w + xx; if (!known(j)) continue; val v = px[j * 3 + 1].toInt() and 255; if (v < a) a = v; if (v > b) b = v }; return b - a }
    }

    /** يرجع كم بكسل تغيّر. */
    fun apply(img: RgbImage, plan: Plan): Int {
        var changed = 0
        for (p in plan.patches) for (k in p.pixels.indices) { val i = p.pixels[k]; var moved = false; for (q in 0..2) { val v = p.colors[k * 3 + q]; if (img.data[i * 3 + q] != v) { img.data[i * 3 + q] = v; moved = true } }; if (moved) changed++ }
        return changed
    }
}
