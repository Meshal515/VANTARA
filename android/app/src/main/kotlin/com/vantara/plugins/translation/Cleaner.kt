package com.vantara.plugins.translation

/**
 * التبييض الآمن — ترجمة حرفية لـ`vantara_worker/clean.py`:
 *   1. فقاعة مسطّحة: ملء بلونها الدقيق داخل حدّها المتآكل (الحروف + ما يخالف لونها قربها).
 *   2. فقاعة فيها رسم أو نص فوق الرسم: LaMa على الحروف موسَّعة بما يكفي لحدّ الحرف وهالته.
 *   3. لا عربي = لا مسح.
 * لا بكسل خارج `eraseMask` يتغير.
 */
object Cleaner {
    /** ما حدث فعلًا أثناء التبييض، لا مجرد «دخلنا الدالة». */
    data class EraseStats(
        var maskPixels: Int = 0,
        var changedPixels: Int = 0,
        var fillMaskPixels: Int = 0,
        var fillChangedPixels: Int = 0,
        var reconstructMaskPixels: Int = 0,
        var reconstructChangedPixels: Int = 0,
        var inpaintMaskPixels: Int = 0,
        var inpaintChangedPixels: Int = 0,
        var fillRegions: Int = 0,
        var reconstructRegions: Int = 0,
        var inpaintRegions: Int = 0,
        var noOpRegions: Int = 0,
        var scaledInpaintRegions: Int = 0,
        var smoothMaskPixels: Int = 0,
        var smoothChangedPixels: Int = 0,
        var smoothRegions: Int = 0,
        var smoothFailed: Int = 0,
        var textureRegions: Int = 0,
        var textureChangedPixels: Int = 0,
    )

    /** E2b switch (A/B on device; the report shows which tier each pixel took). */
    @Volatile var smoothEnabled: Boolean = true

    /** Try E2b; returns true and sets the region's mode when admitted. */
    private fun trySmooth(img: RgbImage, region: Region, mask: ByteMask, allowed: ByteMask?, forbidden: ByteMask?): Boolean {
        if (!smoothEnabled || !mask.any()) return false
        val support = SmoothFill.support(mask, allowed, forbidden) ?: return false
        val verdict = SmoothFill.admit(img, mask, support)
        if (!verdict.admitted) { region.eraseNote = "smooth:${verdict.reason}"; return false }
        region.eraseMask = mask
        region.cleanMode = "smooth"
        region.smooth = support
        region.reconstruction = null
        return true
    }

    /**
     * E2 reconstruction model. Coordinates are normalized around the sampled holder so
     * the least-squares fit stays numerically stable even on very tall webtoon pages.
     */
    data class Reconstruction(
        val cx: Double,
        val cy: Double,
        val scale: Double,
        val r: DoubleArray,
        val g: DoubleArray,
        val b: DoubleArray,
        val mae: Double,
    ) {
        fun colorAt(x: Double, y: Double): IntArray {
            val nx = (x - cx) / scale
            val ny = (y - cy) / scale
            fun channel(c: DoubleArray): Int = Math.round(c[0] + c[1] * nx + c[2] * ny).toInt().coerceIn(0, 255)
            return intArrayOf(channel(r), channel(g), channel(b))
        }
    }

    private fun solve3(m: DoubleArray, rhs: DoubleArray): DoubleArray? {
        val a = Array(3) { row -> DoubleArray(4) { col -> if (col < 3) m[row * 3 + col] else rhs[row] } }
        for (col in 0..2) {
            var pivot = col
            for (row in col + 1..2) if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row
            if (Math.abs(a[pivot][col]) < 1e-7) return null
            if (pivot != col) {
                val tmp = a[pivot]
                a[pivot] = a[col]
                a[col] = tmp
            }
            val div = a[col][col]
            for (j in col..3) a[col][j] /= div
            for (row in 0..2) {
                if (row == col) continue
                val f = a[row][col]
                for (j in col..3) a[row][j] -= f * a[col][j]
            }
        }
        return doubleArrayOf(a[0][3], a[1][3], a[2][3])
    }

    /**
     * Conservative E2 admission. It does not synthesize arbitrary art: only a locally
     * smooth RGB plane that predicts safe holder pixels with low error is accepted.
     * Anything more complex remains E3 LaMa.
     */
    private fun fitReconstruction(img: RgbImage, inner: ByteMask, exclude: ByteMask): Reconstruction? {
        val w = inner.scanWindow() ?: return null
        val ww = w[2] - w[0]
        val hh = w[3] - w[1]
        if (ww < 12 || hh < 12) return null
        val stride = maxOf(1, maxOf(ww, hh) / 72)
        val cx = (w[0] + w[2] - 1) / 2.0
        val cy = (w[1] + w[3] - 1) / 2.0
        val scale = maxOf(ww, hh).toDouble().coerceAtLeast(1.0)
        val normal = DoubleArray(9)
        val rr = DoubleArray(3)
        val gg = DoubleArray(3)
        val bb = DoubleArray(3)
        var trained = 0
        for (y in w[1] until w[3] step stride) for (x in w[0] until w[2] step stride) {
            if (inner[x, y].toInt() == 0 || exclude[x, y].toInt() != 0) continue
            // Deterministic spatial hold-out: validation pixels never influence the fit.
            if (((x - w[0]) / stride + (y - w[1]) / stride) % 3 == 0) continue
            val f = doubleArrayOf(1.0, (x - cx) / scale, (y - cy) / scale)
            for (i in 0..2) {
                for (j in 0..2) normal[i * 3 + j] += f[i] * f[j]
                rr[i] += f[i] * img.r(x, y)
                gg[i] += f[i] * img.g(x, y)
                bb[i] += f[i] * img.b(x, y)
            }
            trained++
        }
        if (trained < 60) return null
        val rc = solve3(normal, rr) ?: return null
        val gc = solve3(normal, gg) ?: return null
        val bc = solve3(normal, bb) ?: return null
        val model = Reconstruction(cx, cy, scale, rc, gc, bc, 0.0)
        var error = 0.0
        var checked = 0
        var outliers = 0
        for (y in w[1] until w[3] step stride) for (x in w[0] until w[2] step stride) {
            if (inner[x, y].toInt() == 0 || exclude[x, y].toInt() != 0) continue
            if (((x - w[0]) / stride + (y - w[1]) / stride) % 3 != 0) continue
            val p = model.colorAt(x.toDouble(), y.toDouble())
            val e = (Math.abs(img.r(x, y) - p[0]) + Math.abs(img.g(x, y) - p[1]) + Math.abs(img.b(x, y) - p[2])) / 3.0
            error += e
            if (e > 12.0) outliers++
            checked++
        }
        if (checked < 30) return null
        val mae = error / checked
        if (mae > 4.75 || outliers > maxOf(2, checked / 20)) return null
        return Reconstruction(cx, cy, scale, rc, gc, bc, mae)
    }

    fun glyphHeight(glyph: ByteMask, box: Box): Int {
        val runs = ArrayList<Int>()
        var n = 0
        for (y in maxOf(0, box.y1) until minOf(glyph.height, box.y2)) {
            var any = false
            for (x in maxOf(0, box.x1) until minOf(glyph.width, box.x2)) if (glyph[x, y].toInt() != 0) { any = true; break }
            if (any) n++ else if (n > 0) { runs.add(n); n = 0 }
        }
        if (n > 0) runs.add(n)
        if (runs.isEmpty()) return 12
        runs.sort()
        return runs[runs.size / 2]
    }

    /** لون الفقاعة حول النص ومدى تجانسه (متوسط البعد عن الوسيط). */
    private fun flatColor(img: RgbImage, inner: ByteMask, nearText: ByteMask): Pair<IntArray?, Double> {
        val rs = ArrayList<Int>(); val gs = ArrayList<Int>(); val bs = ArrayList<Int>()
        val w = inner.scanWindow() ?: return null to 999.0
        for (y in w[1] until w[3]) for (x in w[0] until w[2]) {
            if (inner[x, y].toInt() == 0 || nearText[x, y].toInt() != 0) continue
            rs.add(img.r(x, y)); gs.add(img.g(x, y)); bs.add(img.b(x, y))
        }
        if (rs.size < 50) return null to 999.0
        rs.sort(); gs.sort(); bs.sort()
        val med = intArrayOf(rs[rs.size / 2], gs[gs.size / 2], bs[bs.size / 2])
        var spread = 0.0
        for (i in rs.indices) spread += (Math.abs(rs[i] - med[0]) + Math.abs(gs[i] - med[1]) + Math.abs(bs[i] - med[2])) / 3.0
        return med to spread / rs.size
    }

    /**
     * حروف إنجليزية فاتها قناع الحروف ومضلّع الفقاعة (عند حافة الفقاعة، أو حيث يقصر
     * المضلّع): الداخل الحقيقي للفقاعة يُؤخذ من الصورة نفسها — ورق بلونها متصل بما
     * حول النص ومحبوس بإطارها — وكل علامة محاطة بالورق كليًّا على أسطر النص وبحجم
     * حرف تُمسح. الإطار والذيل والرسم خارجه لا يُحاطون بالورق فلا يُلمسون.
     */
    internal fun enclosedInk(img: RgbImage, color: IntArray, bubbleMask: ByteMask, seeds: ByteMask, box: Box, gh: Int, others: ByteMask): ByteMask {
        val out = ByteMask(img.width, img.height)
        // نافذة واسعة حول الفقاعة والنص: الإطار الأسود هو الحدّ لا المضلّع المكتشف
        val bb = bubbleMask.bounds() ?: return out
        // المضلّع قد يقصر عن الفقاعة الحقيقية: نافذة بقدر الفقاعة نفسها من كل جهة
        val span = maxOf(gh * 8, bb[2] - bb[0], bb[3] - bb[1])
        val x0 = maxOf(0, minOf(bb[0], box.x1) - span); val y0 = maxOf(0, minOf(bb[1], box.y1) - span)
        val x1 = minOf(img.width, maxOf(bb[2], box.x2) + span); val y1 = minOf(img.height, maxOf(bb[3], box.y2) + span)
        val ww = x1 - x0; val wh = y1 - y0
        fun paper(x: Int, y: Int): Boolean =
            maxOf(Math.abs(img.r(x, y) - color[0]), Math.abs(img.g(x, y) - color[1]), Math.abs(img.b(x, y) - color[2])) <= 40
        // ١. الورق: متصل (4 جوار) ببكسلات ورق حول النص
        val inside = ByteArray(ww * wh)
        val queue = java.util.ArrayDeque<Int>()
        for (y in y0 until y1) for (x in x0 until x1) {
            if (seeds[x, y].toInt() != 0 && paper(x, y)) { inside[(y - y0) * ww + (x - x0)] = 1; queue.add((y - y0) * ww + (x - x0)) }
        }
        if (queue.isEmpty()) return out
        var leaked = false
        while (queue.isNotEmpty()) {
            val p = queue.poll()
            val lx = p % ww; val ly = p / ww
            if (lx == 0 || ly == 0 || lx == ww - 1 || ly == wh - 1) leaked = true
            for ((dx, dy) in NEIGHBOURS) {
                val nx = lx + dx; val ny = ly + dy
                if (nx < 0 || ny < 0 || nx >= ww || ny >= wh) continue
                val q = ny * ww + nx
                if (inside[q].toInt() == 0 && paper(x0 + nx, y0 + ny)) { inside[q] = 1; queue.add(q) }
            }
        }
        // الورق يسيل خارج الفقاعة (إطار مفتوح، فقاعة ملتحمة بخلفية بلونها): لا شيء زائد
        if (leaked) return out
        // ٢. ما ليس ورقًا ويصل حافة النافذة دون عبور الورق: خارج (إطار، ذيل، رسم)
        val outside = ByteArray(ww * wh)
        fun seedOut(q: Int) { if (inside[q].toInt() == 0 && outside[q].toInt() == 0) { outside[q] = 1; queue.add(q) } }
        for (x in 0 until ww) { seedOut(x); seedOut((wh - 1) * ww + x) }
        for (y in 0 until wh) { seedOut(y * ww); seedOut(y * ww + ww - 1) }
        while (queue.isNotEmpty()) {
            val p = queue.poll()
            val lx = p % ww; val ly = p / ww
            for ((dx, dy) in NEIGHBOURS) {
                val nx = lx + dx; val ny = ly + dy
                if (nx < 0 || ny < 0 || nx >= ww || ny >= wh) continue
                seedOut(ny * ww + nx)
            }
        }
        // ٣. المحاط بالورق: مكوّنات بحجم حرف على أسطر النص، لا نص فقاعة شقيقة
        val enclosed = ByteMask(img.width, img.height)
        for (ly in 0 until wh) for (lx in 0 until ww) {
            val q = ly * ww + lx
            if (inside[q].toInt() == 0 && outside[q].toInt() == 0) enclosed[x0 + lx, y0 + ly] = 1
        }
        val sib = others.dilate(maxOf(3, gh / 3))
        val rowTop = box.y1 - gh / 2; val rowBottom = box.y2 + gh / 2
        val (labels, comps) = enclosed.components(true)
        for (c in comps) {
            val cy = (c.y0 + c.y1) / 2
            // كلمة بخط عريض تلتحم حروفها («MEAN») فتصير مكوّنًا واحدًا أعرض من حرف:
            // الطول بقدر سطر هو الحدّ، والعرض بقدر الفقاعة (محاطة بالورق كليًّا أصلًا)
            if (c.y1 - c.y0 > gh * 2 || c.x1 - c.x0 > maxOf(gh * 3, bb[2] - bb[0]) || cy < rowTop || cy > rowBottom) continue
            var touchesSibling = false
            for (y in c.y0 until c.y1) for (x in c.x0 until c.x1) if (labels[y * img.width + x] == c.label && sib[x, y].toInt() != 0) touchesSibling = true
            if (touchesSibling) continue
            // بكسل حوله يغطي الحافة الناعمة للحرف
            for (y in maxOf(0, c.y0 - 1) until minOf(img.height, c.y1 + 1)) for (x in maxOf(0, c.x0 - 1) until minOf(img.width, c.x1 + 1)) {
                var hit = false
                for (dy in -1..1) for (dx in -1..1) {
                    val nx = x + dx; val ny = y + dy
                    if (nx in 0 until img.width && ny in 0 until img.height && labels[ny * img.width + nx] == c.label) hit = true
                }
                if (hit) out[x, y] = 1
            }
        }
        return out
    }

    private val NEIGHBOURS = arrayOf(1 to 0, -1 to 0, 0 to 1, 0 to -1)

    /**
     * داخل الفقاعة بعيدًا عن إطارها. فقاعة يقطعها طرف الصورة (الويبتون مقسوم صورًا،
     * والفقاعة تكمل في التالية) لا إطار لها هناك: التآكل من طرف الصورة كان يترك
     * آخر سطر ملاصق للحافة بلا مسح. حيث تصل الفقاعة الحافة يبقى داخلها كما هو.
     */
    internal fun innerOf(bubbleMask: ByteMask, erode: Int): ByteMask {
        val inner = bubbleMask.erode(erode)
        val w = bubbleMask.width; val h = bubbleMask.height
        val e = minOf(erode, w, h)
        for (x in 0 until w) {
            if (bubbleMask[x, h - 1].toInt() != 0) for (y in h - e until h) if (bubbleMask[x, y].toInt() != 0) inner[x, y] = 1
            if (bubbleMask[x, 0].toInt() != 0) for (y in 0 until e) if (bubbleMask[x, y].toInt() != 0) inner[x, y] = 1
        }
        for (y in 0 until h) {
            if (bubbleMask[w - 1, y].toInt() != 0) for (x in w - e until w) if (bubbleMask[x, y].toInt() != 0) inner[x, y] = 1
            if (bubbleMask[0, y].toInt() != 0) for (x in 0 until e) if (bubbleMask[x, y].toInt() != 0) inner[x, y] = 1
        }
        return inner
    }

    fun planErase(img: RgbImage, region: Region, siblings: List<Region>?) {
        region.smooth = null
        region.texture = null
        region.eraseNote = null
        val gh = glyphHeight(region.glyph, region.box)
        val core = region.glyph.close(2)
        var others = ByteMask(img.width, img.height)
        siblings?.forEach { others = others.or(it.glyph) }

        // كلام فوق رسم ملوّن فيه خطوط (دم على سواد، أغصان، زخرفة، حافة لوحة): الترميم وحده يكمل ما تحته. التدرّج يغبّش الحافة، والنسخ من
        // الجوار يلصق مربعات. قورنا على 16 لوحة من فصل رسمي واحد: الترميم أفضل أو مساوٍ في كلها (المالك، 2 يناير 2027)
        if (region.bubble == null || region.veil != null) {
            val letters = LetterMask.only(region.glyph, gh); val size = letters.height; val mask = LetterMask.of(img, letters.mask.close(2), size, if (region.veil != null) maxOf(2, gh / 7, region.veilRim) else -1)
            region.wash?.let { LetterMask.stain(mask, it, size) }
            // حرف ضخم يقطعه طرف الصورة: لا شيء تحته يكمل الترميم منه، فيعيد رسم الحرف نفسه. التدرّج أسلم هناك
            val cut = (region.box.y2 >= img.height - 3 || region.box.y1 <= 3) && size > img.width / 12
            val glow = if (cut) null else LetterStyleProbe.glowOf(img, letters.mask, size)
            if (glow != null && glow.reach > 0) { val lit = letters.mask.dilate(glow.reach); for (i in lit.data.indices) if (lit.data[i].toInt() != 0) mask.data[i] = 1 }
            if (!cut && (overDrawing(img, mask) || glow?.overArt == true)) {
                rows(img, mask, region.box)
                if (others.any()) { val keep = others.dilate(2); for (i in mask.data.indices) if (keep.data[i].toInt() != 0) mask.data[i] = 0 }
                region.veil = null; region.eraseMask = mask; region.cleanMode = "lama"; region.reconstruction = null; return
            }
        }

        // ما رآه القارئ تحت عربي الطبقة هو ما تراه الصورة النهائية: لا قفزة، ولا CTD ولا LaMa
        if (region.veil != null) {
            region.eraseMask = LetterMask.of(img, core, gh, maxOf(2, gh / 7, region.veilRim)).also { m ->
                // ما يُمسح داخل الفقاعة: إطارها قرب حرف طرفي ليس منه
                val inside = region.bubble?.mask?.let { innerOf(it, 2) }
                for (i in m.data.indices) if (others.data[i].toInt() != 0 || inside != null && inside.data[i].toInt() == 0) m.data[i] = 0
            }
            region.reconstruction = null
            // الغطاء قيس بين الحروف: توهّج أوسع مما حُسب يعطيه لونه هو، فيرسم لطخة مكان الكلام. ما حول القناع كله هو الشاهد
            val glow = LetterMask.halo(img, core, gh)
            if (glow > maxOf(3, region.veilRim) || drifts(img, region.eraseMask!!, region.veil!!)) {
                val mask = region.eraseMask!!
                if (!trySmooth(img, region, mask, null, others.dilate(maxOf(3, gh / 4)))) restore(img, region, mask, others, gh)
                return
            }
            region.cleanMode = "veil"
            region.texture = TextureFill.plan(img, region.eraseMask!!, others.takeIf { it.any() }?.dilate(3), gh) { x, y, c -> region.veil!!.at(x, y, c) }
            // التدرّج لا يصدق على ما حول الكلام (إطار لوحة يمر تحته، رسم دقيق خلفه) ولا مثيل له: للترميم، لا لطخة بلونين
            if (region.texture!!.rest.any() && (strays(img, region.texture!!.rest, region.veil!!) || crossed(img, region.texture!!.rest))) region.cleanMode = "lama"
            return
        }

        var bubbleMask: ByteMask? = region.bubble?.mask
        if (bubbleMask == null && region.bubbleBox != null) bubbleMask = Regions.flatBoxMask(img, region.bubbleBox, region.box)
        // ورق لا يحوي الكلام كله ليس فقاعته (مربع من شبكة نافذة، لوحة يعبر الكلام إطارها): القصّ عليه كان يمسح نصف الجملة ويترك نصفها
        if (bubbleMask != null) { var held = 0; var all = 0; for (i in core.data.indices) if (core.data[i].toInt() != 0) { all++; if (bubbleMask!!.data[i].toInt() != 0) held++ }; if (held < all * 0.93f) bubbleMask = null }

        if (bubbleMask != null) {
            val erode = maxOf(3, (gh * 0.25).toInt())
            val inner = innerOf(bubbleMask, erode)
            val grow = maxOf(7, (gh * 0.45).toInt())
            val near = core.dilate(grow)
            val (color, spread) = flatColor(img, inner, core.or(others).dilate((grow * 3) / 2))
            if (color != null && spread < 7.0) {
                val halo = core.dilate(grow * 2)
                val mask = ByteMask(img.width, img.height)
                val w = inner.scanWindow()
                if (w != null) for (y in w[1] until w[3]) for (x in w[0] until w[2]) {
                    if (inner[x, y].toInt() == 0) continue
                    val deviant = maxOf(Math.abs(img.r(x, y) - color[0]), Math.abs(img.g(x, y) - color[1]), Math.abs(img.b(x, y) - color[2])) > 12
                    if (near[x, y].toInt() != 0 || (deviant && halo[x, y].toInt() != 0)) mask[x, y] = 1
                }
                // فقاعة مسطّحة: الكاشف قد يقصّ صندوق النص قبل ظلّ/طرف حرف ببضعة بكسلات.
                // ±2 الثابتة تركت بقايا سوداء فعلية في صفحات الجهاز. بما أن الخلفية هنا
                // اجتازت اختبار التجانس (spread < 7)، نوسّع شريط الصندوق بنسبة من ارتفاع
                // الحرف، لكن لا نخرج أبدًا من داخل الفقاعة المتآكل.
                val box = ByteMask(img.width, img.height)
                val boxPad = maxOf(2, (gh * 0.60).toInt())
                box.fillRect(region.box.x1 - boxPad, region.box.y1 - boxPad, region.box.x2 + boxPad, region.box.y2 + boxPad)
                region.eraseMask = mask.open(1).or(near.and(inner)).or(box.and(inner)).or(enclosedInk(img, color, bubbleMask, near.and(inner), region.box, gh, others))
                own(region.eraseMask!!, core)
                if (siblings != null) { val keep = others.dilate(2); val m = region.eraseMask!!; for (i in m.data.indices) if (keep.data[i].toInt() != 0) m.data[i] = 0 }
                region.cleanMode = "fill"
                region.fillColor = color
                region.reconstruction = null
                return
            }
            val localMask = own(near.and(inner), core)
            val reconstruction = fitReconstruction(img, inner, core.or(others).dilate(grow * 2))
            if (reconstruction != null && localMask.any()) {
                region.eraseMask = localMask
                region.cleanMode = "reconstruct"
                region.reconstruction = reconstruction
                return
            }
            if (trySmooth(img, region, localMask, inner, others.dilate(maxOf(3, grow / 2)))) return
            restore(img, region, localMask, others, gh)
            return
        }
        // على قدّ الحرف وحدّه. نصف طول الحرف كان يطمس شعرًا ووجهًا وحافة جوال حول كل سطر
        val letters = LetterMask.only(region.glyph, gh); val size = letters.height
        val m = maxOf(9, maxOf(gh, size) / 2) + 4; val allow = ByteMask(img.width, img.height)
        allow.fillRect(region.box.x1 - m, region.box.y1 - m, region.box.x2 + m, region.box.y2 + m)
        val shape = letters.mask.close(2); val near = others.dilate(maxOf(3, size / 4))
        val tight = LetterMask.of(img, shape, size).also { region.wash?.let { w -> LetterMask.stain(it, w, size) } }.and(allow)
        // توهّج يذوب في خلفيته لا يُعرف له حدّ: يُوسَّع القناع حيث لا شيء يضيع، خلفية ناعمة أو نقش يكمل نفسه. فوق الرسم يبقى ضيقًا
        val wide = shape.or(tight).dilate(maxOf(6, size / 3)).and(allow)
        for (mask in listOf(tight, wide)) {
            // ما يزيده التوسيع فيه خط مرسوم (حافة لصقة، إطار): ليس توهّجًا، فلا يُمسح
            if (mask === wide && drawnIn(img, wide, tight)) return
            // حدّ حادّ يدخل تحت الكلام (إطار لوحة، حافة جدار) يكمل خطًا، لا يذوب تدرّجًا
            val hard = crossed(img, mask)
            if (!hard && trySmooth(img, region, mask, null, near)) { region.texture = null; return }
            val plan = TextureFill.plan(img, mask, others.takeIf { it.any() }?.dilate(3), size)
            if (!plan.rest.any() || mask === tight) { region.eraseMask = mask; region.cleanMode = "lama"; region.reconstruction = null; region.texture = plan; if (!plan.rest.any()) return }
            if (hard && trySmooth(img, region, mask, null, near)) { region.texture = null; return }
        }
    }

    /** لون الغطاء في محيط القناع غير لون الصفحة فيه، في أغلبه. */
    private fun drifts(img: RgbImage, mask: ByteMask, veil: Veil): Boolean {
        val b = mask.bounds() ?: return false; val w = img.width; val a = mask.dilate(1); val ring = mask.dilate(4); val hist = IntArray(256); var n = 0
        for (y in maxOf(0, b[1] - 4) until minOf(img.height, b[3] + 4)) for (x in maxOf(0, b[0] - 4) until minOf(w, b[2] + 4)) { val i = y * w + x; if (ring.data[i].toInt() == 0 || a.data[i].toInt() != 0) continue
            n++; hist[(0..2).maxOf { Math.abs((img.data[i * 3 + it].toInt() and 255) - veil.at(x, y, it)) }.coerceAtMost(255)]++ }
        var left = n / 2; var v = 0; while (v < 255) { left -= hist[v]; if (left < 0) break; v++ }
        return n > 0 && v > 12
    }

    /** نسبة ما يخطئه التدرّج بوضوح في محيط القناع. */
    private fun strays(img: RgbImage, mask: ByteMask, veil: Veil): Boolean {
        val b = mask.bounds() ?: return false; val w = img.width; val a = mask.dilate(1); val ring = mask.dilate(4); var n = 0; var off = 0
        for (y in maxOf(0, b[1] - 4) until minOf(img.height, b[3] + 4)) for (x in maxOf(0, b[0] - 4) until minOf(w, b[2] + 4)) { val i = y * w + x; if (ring.data[i].toInt() == 0 || a.data[i].toInt() != 0) continue
            n++; if ((0..2).any { Math.abs((img.data[i * 3 + it].toInt() and 255) - veil.at(x, y, it)) > 40 }) off++ }
        return n > 0 && off > n * 0.05f
    }

    private fun drawnIn(img: RgbImage, wide: ByteMask, tight: ByteMask): Boolean {
        val w = img.width; var n = 0; var hard = 0; val b = wide.bounds() ?: return false; val near = tight.dilate(1)
        for (y in b[1] until minOf(b[3], img.height - 1)) for (x in b[0] until minOf(b[2], w - 1)) { val i = y * w + x; if (wide.data[i].toInt() == 0 || near.data[i].toInt() != 0) continue; n++
            for (j in intArrayOf(i + 1, i + w)) if (near.data[j].toInt() == 0 && (0..2).any { Math.abs((img.data[i * 3 + it].toInt() and 255) - (img.data[j * 3 + it].toInt() and 255)) > 22 }) { hard++; break } }
        return hard > maxOf(3, n / 150)
    }

    /** في محيط القناع مباشرة انتقال حادّ. */
    private fun crossed(img: RgbImage, mask: ByteMask): Boolean {
        val b = mask.bounds() ?: return false; val w = img.width; val a = mask.dilate(1); val ring = mask.dilate(3); var hard = 0
        for (y in maxOf(1, b[1] - 3) until minOf(img.height - 1, b[3] + 3)) for (x in maxOf(1, b[0] - 3) until minOf(w - 1, b[2] + 3)) { val i = y * w + x; if (ring.data[i].toInt() == 0 || a.data[i].toInt() != 0) continue
            for (j in intArrayOf(i + 1, i + w)) if (a.data[j].toInt() == 0 && (0..2).any { Math.abs((img.data[i * 3 + it].toInt() and 255) - (img.data[j * 3 + it].toInt() and 255)) > 45 }) { hard++; break } }
        return hard >= 4
    }

    /**
     * صفوف الحروف كما تُرى لا كما أخذها الكاشف. فوق زخرفة («A GRAND MAGE.») أخذ خطوط الرسم وترك نصف الحروف، فبقيت قطعها تحت العربي،
     * وسقطت «THE» كلها من «THE NINTH CIRCLE: DEMIGOD». الحرف أغمق ما في
     * صندوقه أو أفتحه، وأربعة فأكثر بطول واحد على سطر واحد كلام لا رسم: تُضاف كلها إلى القناع بحدّها. ولا يُنقص منه شيء.
     */
    private fun rows(img: RgbImage, mask: ByteMask, box: Box) {
        val w = img.width; val g = 6; val x0 = maxOf(0, box.x1 - g); val x1 = minOf(w, box.x2 + g); val y0 = maxOf(0, box.y1 - g); val y1 = minOf(img.height, box.y2 + g); if (x1 - x0 < 60 || y1 - y0 < 24) return
        fun lum(i: Int) = ((img.data[i * 3].toInt() and 255) * 54 + (img.data[i * 3 + 1].toInt() and 255) * 183 + (img.data[i * 3 + 2].toInt() and 255) * 19) shr 8
        var best: ByteMask? = null; var most = 0; var tall = 0
        for (cut in intArrayOf(40, 60, 80, -232, -214, -196)) {
            val side = ByteMask(w, img.height); for (y in y0 until y1) for (x in x0 until x1) { val v = lum(y * w + x); if (if (cut > 0) v <= cut else v >= -cut) side.data[y * w + x] = 1 }
            val (lab, all) = side.components(true); val whole = all.filter { it.x0 > x0 && it.y0 > y0 && it.x1 < x1 && it.y1 < y1 }
            val body = whole.filter { c -> val h = c.y1 - c.y0; val l = c.x1 - c.x0; h >= 14 && l <= h * 2.2f && c.area >= h * l * 0.16f }; if (body.size < 4) continue
            val keep = BooleanArray(all.size + 1); var got = 0; var high = 0
            for (one in body) { val h = one.y1 - one.y0; val line = body.filter { Math.abs((it.y1 - it.y0) - h) <= h * 0.22f && Math.abs(it.y1 - one.y1) <= h * 0.16f }
                if (line.size < 4 || line.maxOf { it.x1 } - line.minOf { it.x0 } < h * 3) continue
                // وما بينها على السطر نفسه: نقطة وفاصلة وعلامة
                for (c in whole) if (!keep[c.label] && c.y0 >= one.y0 - h / 5 && c.y1 <= one.y1 + h / 3 && c.area >= 8 && c.x1 - c.x0 <= h * 2.2f) { keep[c.label] = true; if (c in line) got++ }
                high = maxOf(high, h) }
            if (got <= most) continue; most = got; tall = high
            best = ByteMask(w, img.height).also { m -> for (i in lab.indices) if (lab[i] != 0 && keep[lab[i]]) m.data[i] = 1 }
        }
        val found = best ?: return; var n = 0; var gone = 0; for (i in found.data.indices) if (found.data[i].toInt() != 0) { n++; if (mask.data[i].toInt() != 0) gone++ }
        // ممسوحة كلها أصلًا، أو لم يمسّ القناع منها ما يكفي ليُعرف أنها كلامه
        if (gone >= n * 0.97f || gone < n * 0.3f) return
        // كل حرف بحدّه، وما لم يكن ممسوحًا منها يذهب معه نوره أيضًا
        val fresh = ByteMask(w, img.height); val (lab, all) = found.components(true); val had = IntArray(all.size + 1); for (i in lab.indices) if (lab[i] != 0 && mask.data[i].toInt() != 0) had[lab[i]]++
        val late = BooleanArray(all.size + 1); for (c in all) late[c.label] = had[c.label] < c.area * 0.97f; for (i in lab.indices) if (lab[i] != 0 && late[lab[i]]) fresh.data[i] = 1
        val rim = maxOf(4, tall / 8); val light = LetterStyleProbe.glowOf(img, found, tall)?.light ?: 0; val grown = found.dilate(rim); if (light > rim) { val lit = fresh.dilate(light); for (i in lit.data.indices) if (lit.data[i].toInt() != 0) grown.data[i] = 1 }
        for (i in grown.data.indices) if (grown.data[i].toInt() != 0) mask.data[i] = 1
    }

    /**
     * محيط القناع رسم ملوّن تعبره خطوط حادة. التنقيط والأحبار بلا لون تبقى لـ[TextureFill]: نقطته تكمل نقطة، وهو أسرع. وما حوله أملس يبقى
     * للتدرّج.
     */
    private fun overDrawing(img: RgbImage, mask: ByteMask): Boolean {
        val b = mask.bounds() ?: return false; val w = img.width; val a = mask.dilate(1); val ring = mask.dilate(5); var n = 0; var hard = 0
        fun tint(i: Int): Int { val r = img.data[i * 3].toInt() and 255; val g = img.data[i * 3 + 1].toInt() and 255; val c = img.data[i * 3 + 2].toInt() and 255; return maxOf(r, g, c) - minOf(r, g, c) }
        for (y in maxOf(1, b[1] - 5) until minOf(img.height - 1, b[3] + 5)) for (x in maxOf(1, b[0] - 5) until minOf(w - 1, b[2] + 5)) { val i = y * w + x; if (ring.data[i].toInt() == 0 || a.data[i].toInt() != 0) continue
            n++
            for (j in intArrayOf(i + 1, i + w)) if (a.data[j].toInt() == 0 && maxOf(tint(i), tint(j)) > 36 && (0..2).any { Math.abs((img.data[i * 3 + it].toInt() and 255) - (img.data[j * 3 + it].toInt() and 255)) > 26 }) { hard++; break } }
        return n > 200 && hard >= maxOf(10, n / 260)
    }

    /** كل حبر الجملة في قناعها، ولو لامس إطار الفقاعة: لا يبقى حرف أو نصفه. */
    private fun own(mask: ByteMask, core: ByteMask): ByteMask { val ink = core.dilate(1); for (i in mask.data.indices) if (ink.data[i].toInt() != 0) mask.data[i] = 1; return mask }

    /** رسم أو نقش تحت الحروف: ما يتكرر يكمل من جواره، وما لا مثيل له وحده للترميم. */
    private fun restore(img: RgbImage, region: Region, mask: ByteMask, others: ByteMask, gh: Int) {
        region.eraseMask = mask
        region.cleanMode = "lama"
        region.reconstruction = null
        region.texture = TextureFill.plan(img, mask, others.takeIf { it.any() }?.dilate(3), gh)
    }

    /** E3 only: LaMa is a rescue engine, never the default for an unknown mode. */
    fun needsInpaint(regions: List<Region>): Boolean =
        regions.any { it.status == "translated" && it.cleanMode == "lama" && (it.texture?.rest ?: it.eraseMask)?.any() == true }

    /**
     * ينفّذ المسح المخطَّط على `img` في مكانها. `inpainter` لازم متى [needsInpaint].
     * ويرجع قياسًا من البكسلات نفسها؛ بهذا نعرف إن كان التبييض فعليًا أم no-op.
     */
    fun applyErase(img: RgbImage, regions: List<Region>, inpainter: Inpainter?): EraseStats {
        val stats = EraseStats()
        for (r in regions) {
            if (r.status != "translated") continue
            val mask = r.eraseMask
            if (mask == null || !mask.any()) { r.status = "skipped:no_erase"; stats.noOpRegions++; continue }
            if (r.cleanMode == "fill") {
                val color = r.fillColor
                if (color == null) { r.status = "skipped:no_erase"; stats.noOpRegions++; continue }
                val w = mask.scanWindow() ?: continue
                stats.fillRegions++
                var regionChanged = 0
                for (y in w[1] until w[3]) for (x in w[0] until w[2]) if (mask[x, y].toInt() != 0) {
                    stats.maskPixels++
                    stats.fillMaskPixels++
                    val i = (y * img.width + x) * 3
                    if ((img.data[i].toInt() and 0xff) != color[0] || (img.data[i + 1].toInt() and 0xff) != color[1] || (img.data[i + 2].toInt() and 0xff) != color[2]) {
                        stats.changedPixels++
                        stats.fillChangedPixels++
                        regionChanged++
                    }
                    img.data[i] = color[0].toByte(); img.data[i + 1] = color[1].toByte(); img.data[i + 2] = color[2].toByte()
                }
                if (regionChanged == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
            } else if (r.cleanMode == "reconstruct") {
                val model = r.reconstruction
                if (model == null) { r.status = "skipped:no_erase"; stats.noOpRegions++; continue }
                val w = mask.scanWindow() ?: continue
                stats.reconstructRegions++
                var regionChanged = 0
                for (y in w[1] until w[3]) for (x in w[0] until w[2]) if (mask[x, y].toInt() != 0) {
                    stats.maskPixels++
                    stats.reconstructMaskPixels++
                    val color = model.colorAt(x.toDouble(), y.toDouble())
                    val i = (y * img.width + x) * 3
                    if ((img.data[i].toInt() and 0xff) != color[0] || (img.data[i + 1].toInt() and 0xff) != color[1] || (img.data[i + 2].toInt() and 0xff) != color[2]) {
                        stats.changedPixels++
                        stats.reconstructChangedPixels++
                        regionChanged++
                    }
                    img.data[i] = color[0].toByte()
                    img.data[i + 1] = color[1].toByte()
                    img.data[i + 2] = color[2].toByte()
                }
                if (regionChanged == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
            } else if (r.cleanMode == "veil") {
                val veil = r.veil!!
                val w = mask.scanWindow() ?: continue
                var changed = r.texture?.let { TextureFill.apply(img, it) } ?: 0
                if (changed > 0) { stats.textureRegions++; stats.textureChangedPixels += changed; stats.changedPixels += changed }
                val veiled = r.texture?.rest ?: mask
                for (y in w[1] until w[3]) for (x in w[0] until w[2]) if (veiled[x, y].toInt() != 0) {
                    val i = (y * img.width + x) * 3; var moved = false
                    for (q in 0..2) { val v = veil.at(x, y, q).toByte(); if (img.data[i + q] != v) { img.data[i + q] = v; moved = true } }
                    stats.maskPixels++
                    if (moved) { stats.changedPixels++; changed++ }
                }
                if (changed == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
            } else if (r.cleanMode == "smooth") {
                val support = r.smooth
                val px = mask.count()
                val changed = if (support == null) -1 else SmoothFill.apply(img, mask, support)
                if (changed < 0) {
                    // Never leave a half-cleaned region: fall back to LaMa when loaded, else keep source.
                    stats.smoothFailed++
                    if (inpainter != null) {
                        val b = mask.bounds() ?: continue
                        stats.inpaintRegions++
                        val s = inpainter.inpaint(img, mask, Box(b[0], b[1], b[2], b[3]))
                        stats.maskPixels += s.maskPixels; stats.inpaintMaskPixels += s.maskPixels
                        stats.changedPixels += s.changedPixels; stats.inpaintChangedPixels += s.changedPixels
                        if (s.changedPixels == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
                    } else { r.status = "skipped:no_erase"; stats.noOpRegions++ }
                    continue
                }
                stats.smoothRegions++
                stats.maskPixels += px
                stats.smoothMaskPixels += px
                stats.changedPixels += changed
                stats.smoothChangedPixels += changed
                if (changed == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
            } else if (r.cleanMode == "lama") {
                val own = r.texture
                val copied = own?.let { TextureFill.apply(img, it) } ?: 0
                val left = own?.rest ?: mask
                if (copied > 0) { stats.textureRegions++; stats.textureChangedPixels += copied; stats.maskPixels += own!!.patches.sumOf { it.pixels.size }; stats.changedPixels += copied }
                val b = left.bounds() ?: run { if (copied == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }; null } ?: continue
                stats.inpaintRegions++
                val s = (inpainter ?: error("lama not loaded")).inpaint(img, left, Box(b[0], b[1], b[2], b[3]))
                stats.maskPixels += s.maskPixels
                stats.inpaintMaskPixels += s.maskPixels
                stats.changedPixels += s.changedPixels
                stats.inpaintChangedPixels += s.changedPixels
                if (s.changedPixels + copied == 0) { stats.noOpRegions++; r.status = "skipped:no_erase" }
                if (s.scaled) stats.scaledInpaintRegions++
            } else {
                r.status = "skipped:no_erase"
                stats.noOpRegions++
            }
        }
        return stats
    }
}
