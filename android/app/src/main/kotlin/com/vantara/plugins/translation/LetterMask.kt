package com.vantara.plugins.translation

/** ما يُمسح من كلام فوق رسم: الحرف، وحدّه المرسوم حوله مهما كان عرضه، ولا شيء غيرهما. */
internal object LetterMask {
    /** نصف عرض الحدّ الأعرض الممكن من طول الحرف. أعرض من ذلك ورق أو سماء لا حدّ. */
    private const val HALF = 0.42f
    private const val TONE = 30
    private const val FINE = 12

    class Letters(val mask: ByteMask, val height: Int)

    /**
     * الحروف وحدها من قناع فوق رسم. الحرف خطّ له سماكة: كتلة أعرض وأطول من حرف (جسم، لوحة بيضاء) التحمت به لا تُمسح معه. وحروف فاتحة التحم حدّها الغامق
     * بالرسم تظهر ثقوبًا في القناع: هي الحروف، لا ما حولها.
     */
    fun only(glyph: ByteMask, gh: Int): Letters {
        val (marks, every) = glyph.components(true); if (every.isEmpty()) return Letters(glyph, gh)
        // طول الحرف من وزن الحبر لا من عدد قطعه: نقاط التنقيط بين الحروف أكثر منها، فكان الطول خمسة بكسلات والقناع أضيق من حدّ الحروف
        var half = every.sumOf { it.area } / 2; val heavy = every.sortedBy { it.y1 - it.y0 }.first { half -= it.area; half <= 0 }.let { it.y1 - it.y0 }
        // وطول يتكرر في حروف عدة: كتلة وحيدة ثقيلة ليست سطرًا
        if (heavy >= gh * 1.8f && every.count { it.y1 - it.y0 >= heavy * 0.7f && it.y1 - it.y0 <= heavy * 1.3f } >= 3) {
            val small = every.filter { it.y1 - it.y0 < heavy * 0.45f }
            if (small.size < 12) return shaped(glyph, heavy)
            val dot = small.map { it.area }.sorted()[small.size / 2]; val drop = BooleanArray(every.size + 1); for (c in small) if (c.area < dot * 3) drop[c.label] = true
            val out = glyph.copy(); for (i in marks.indices) if (marks[i] != 0 && drop[marks[i]]) out.data[i] = 0
            return shaped(out, heavy)
        }
        return shaped(glyph, gh)
    }

    private fun shaped(glyph: ByteMask, gh: Int): Letters {
        val same = Letters(glyph, gh); val total = glyph.count(); if (gh < 8 || total < 40) return same
        val w = glyph.width; val (_, own) = glyph.components(true); val big = own.maxBy { it.area }
        if (big.area >= total * 0.5f) {
            val inside = glyph.filledHoles(); for (i in inside.data.indices) if (glyph.data[i].toInt() != 0) inside.data[i] = 0
            val (lab, comps) = inside.components(true); val some = comps.filter { it.area >= 24 && it.y1 - it.y0 >= 9 && it.x1 - it.x0 <= (it.y1 - it.y0) * 2.5f }
            val tall = some.map { it.y1 - it.y0 }.sorted(); val mid = if (tall.isEmpty()) 0 else tall[tall.size * 2 / 3]
            val row = some.filter { it.y1 - it.y0 >= mid * 0.7f && it.y1 - it.y0 <= mid * 1.35f }
            // سطر من ثقوب بطول واحد داخل كتلة أكبر من أن تكون كلامًا. فراغ «O» و«A» قليل وحروفه حوله ليست كتلة
            if (row.size >= 6 && (big.y1 - big.y0 >= mid * 2.5f || big.x1 - big.x0 >= mid * 4) && big.area > row.sumOf { it.area } * 1.2f && own.count { it.y1 - it.y0 in mid..mid * 2 } < 5) {
                val out = ByteMask(w, glyph.height); val keep = BooleanArray(comps.size + 1); for (c in some) if (c.y1 - c.y0 <= mid * 1.35f) keep[c.label] = true
                for (i in lab.indices) if (lab[i] != 0 && keep[lab[i]]) out.data[i] = 1
                return Letters(out, mid)
            }
        }
        // إطار لوحة أو خط حركة التُقط مع الكلام: أطول من كلمة وأرفع من أن يملأ مكانه
        val (marks, lines) = glyph.components(true); val line = BooleanArray(lines.size + 1); var ruled = false
        for (c in lines) { val cw = c.x1 - c.x0; val ch = c.y1 - c.y0; if (maxOf(cw, ch) >= gh * 2.2f && c.area <= maxOf(cw, ch) * maxOf(3f, gh * 0.16f)) { line[c.label] = true; ruled = true } }
        if (ruled) { val out = glyph.copy(); for (i in marks.indices) if (marks[i] != 0 && line[marks[i]]) out.data[i] = 0; if (out.count() >= total * 0.4f) return blocks(out, gh) }
        return blocks(glyph, gh)
    }

    private fun blocks(glyph: ByteMask, gh: Int): Letters {
        val same = Letters(glyph, gh); val total = glyph.count(); val w = glyph.width
        val (lab, comps) = glyph.open(maxOf(3, (gh * 0.28f).toInt())).components(true); val solid = BooleanArray(comps.size + 1); var any = false
        for (c in comps) if (minOf(c.y1 - c.y0, c.x1 - c.x0) >= gh * 1.5f) { solid[c.label] = true; any = true }
        if (!any) return same
        val block = ByteMask(w, glyph.height); for (i in lab.indices) if (lab[i] != 0 && solid[lab[i]]) block.data[i] = 1
        val near = block.dilate(3); val out = glyph.copy(); for (i in out.data.indices) if (near.data[i].toInt() != 0) out.data[i] = 0
        return if (out.count() < total * 0.25f) same else Letters(out, gh)
    }

    /** ما في القناع الخام [wash] من حرف لم يبلغه [mask]: باطن بلون آخر، نقطة في آخر السطر. هامشه الرفيع حول الحروف ليس منه. */
    fun stain(mask: ByteMask, wash: ByteMask, gh: Int) {
        val left = ByteMask(mask.width, mask.height); for (i in left.data.indices) if (wash.data[i].toInt() != 0 && mask.data[i].toInt() == 0) left.data[i] = 1
        val (lab, comps) = left.open(1).components(true); val keep = BooleanArray(comps.size + 1); val least = maxOf(14, gh * gh / 40); var any = false
        for (c in comps) if (c.area >= least) { keep[c.label] = true; any = true }
        if (!any) return
        val add = ByteMask(mask.width, mask.height); for (i in lab.indices) if (lab[i] != 0 && keep[lab[i]]) add.data[i] = 1
        val grown = add.dilate(3); for (i in grown.data.indices) if (grown.data[i].toInt() != 0) mask.data[i] = 1
    }

    /** [letters] بحجم [img]. [rim]: عرض الحدّ كما قيس إن عُرف. */
    fun of(img: RgbImage, letters: ByteMask, gh: Int, rim: Int = -1): ByteMask {
        val snug = (maxOf(rim - 1, halo(img, letters, gh)) + 2).coerceIn(3, maxOf(9, minOf(gh * 3 / 5, 24)))
        val out = letters.dilate(snug)
        outline(img, letters, out, gh)
        rims(img, letters, out, gh)
        return out
    }

    /**
     * كم يمتد أثر الحرف حوله: حدّ مرسوم أو توهّج يذوب. كل بكسل يُقارن بما وراءه على امتداد الخط نفسه من الحرف، فخلفية بلونين (إطار لوحة تحت السطر) لا
     * تُحسب أثرًا؛ والأوسط لا يتأثر بشعر يمر قرب سطر. حيث يستوي الفرق بفرق الخلفية عن نفسها انتهى أثره.
     */
    fun halo(img: RgbImage, letters: ByteMask, gh: Int): Int {
        val most = minOf((gh * 0.6f).toInt(), 22); if (most < 3) return 1
        val b = letters.bounds() ?: return 1; val w = img.width; val h = img.height; val far = most + maxOf(3, gh / 6)
        val x0 = maxOf(0, b[0] - far - 1); val y0 = maxOf(0, b[1] - far - 1); val x1 = minOf(w, b[2] + far + 1); val y1 = minOf(h, b[3] + far + 1)
        val cw = x1 - x0; val ch = y1 - y0; val dist = IntArray(cw * ch) { -1 }; val from = IntArray(cw * ch); val queue = IntArray(cw * ch); var head = 0; var tail = 0
        for (i in dist.indices) if (letters.data[(i / cw + y0) * w + i % cw + x0].toInt() != 0) { dist[i] = 0; from[i] = i; queue[tail++] = i }
        while (head < tail) { val i = queue[head++]; if (dist[i] >= far) continue; val x = i % cw; val y = i / cw; for (dy in -1..1) for (dx in -1..1) { val nx = x + dx; val ny = y + dy; if (nx !in 0 until cw || ny !in 0 until ch) continue; val k = ny * cw + nx; if (dist[k] < 0) { dist[k] = dist[i] + 1; from[k] = from[i]; queue[tail++] = k } } }
        val hist = Array(most + 1) { IntArray(256) }; val n = IntArray(most + 1)
        for (i in dist.indices) { val r = dist[i]; if (r !in 1..most) continue; val f = from[i]; val dx = i % cw - f % cw; val dy = i / cw - f / cw; val reach = maxOf(Math.abs(dx), Math.abs(dy)); if (reach == 0) continue
            val qx = f % cw + dx * far / reach; val qy = f / cw + dy * far / reach; if (qx !in 0 until cw || qy !in 0 until ch) continue
            // ما وراءه حرف آخر لا خلفية
            val q = qy * cw + qx; if (dist[q] in 0 until most) continue
            val p = ((i / cw + y0) * w + i % cw + x0) * 3; val t = ((qy + y0) * w + qx + x0) * 3; hist[r][(0..2).maxOf { Math.abs((img.data[p + it].toInt() and 255) - (img.data[t + it].toInt() and 255)) }]++; n[r]++ }
        fun median(r: Int): Int { var left = n[r] / 2; var v = 0; while (v < 255) { left -= hist[r][v]; if (left < 0) break; v++ }; return v }
        if (n[1] < 30 || n[most] < 30) return QuickInk.edge(img, Box(0, 0, w, h), letters, gh)
        val calm = median(most) + 8
        for (r in 1 until most) if (n[r + 1] < 20 || median(r + 1) <= calm) return r
        return most
    }

    /**
     * حدّ مرسوم يظهر حول بعض الحروف دون بعض: سطر نصفه فوق شعر أو وردي ونصفه فوق بياض الصفحة، وحدّه بلون ذلك البياض. الأوسط يرى بياضًا وراء بياض
     * فيقول لا حدّ، وتبقى بقع بيضاء على الشعر. فمن حافة كل حرف خطّ إلى الخارج حتى ينتهي لون الحدّ، ولا يُصدَّق العرض إلا إن اتفقت عليه ثلاث جهات:
     * حافة لصقة أو شريط تبعد عن أعلى الحروف غير ما تبعد عن أسفلها.
     */
    private fun rims(img: RgbImage, letters: ByteMask, mask: ByteMask, gh: Int) {
        val b = letters.bounds() ?: return; val w = img.width; val h = img.height; val d = img.data
        val far = maxOf(6, minOf(gh * 0.5f, 6 + gh * 0.2f).toInt() + 2).coerceAtMost(16); val most = far + 2
        val x0 = maxOf(0, b[0] - most - 1); val y0 = maxOf(0, b[1] - most - 1); val x1 = minOf(w, b[2] + most + 1); val y1 = minOf(h, b[3] + most + 1); val cw = x1 - x0; val ch = y1 - y0
        val dist = IntArray(cw * ch) { -1 }; val from = IntArray(cw * ch); val queue = IntArray(cw * ch); var head = 0; var tail = 0
        for (i in dist.indices) if (letters.data[(i / cw + y0) * w + i % cw + x0].toInt() != 0) { dist[i] = 0; from[i] = i; queue[tail++] = i }
        while (head < tail) { val i = queue[head++]; if (dist[i] >= most) continue; val x = i % cw; val y = i / cw; for (dy in -1..1) for (dx in -1..1) { val nx = x + dx; val ny = y + dy; if (nx !in 0 until cw || ny !in 0 until ch) continue; val k = ny * cw + nx; if (dist[k] < 0) { dist[k] = dist[i] + 1; from[k] = from[i]; queue[tail++] = k } } }
        val hist = Array(3) { IntArray(256) }; val starts = ArrayList<Int>()
        for (i in dist.indices) if (dist[i] == 3) { starts.add(i); val p = ((i / cw + y0) * w + i % cw + x0) * 3; for (c in 0..2) hist[c][d[p + c].toInt() and 255]++ }
        if (starts.size < 40) return
        val tone = IntArray(3) { c -> var left = starts.size / 2; var v = 0; while (v < 255) { left -= hist[c][v]; if (left < 0) break; v++ }; v }
        fun step(i: Int, r: Int): Int { val f = from[i]; val dx = i % cw - f % cw; val dy = i / cw - f / cw; val x = f % cw + Math.round(dx * r / 3f); val y = f / cw + Math.round(dy * r / 3f); return if (x !in 0 until cw || y !in 0 until ch) -1 else y * cw + x }
        fun same(i: Int): Boolean { val p = ((i / cw + y0) * w + i % cw + x0) * 3; return (0..2).all { Math.abs((d[p + it].toInt() and 255) - tone[it]) <= FINE } }
        // أين ينتهي اللون على كل خطّ. 0: بلغ حرفًا آخر أو لم ينته، فلا يشهد
        val run = IntArray(starts.size); val votes = Array(4) { IntArray(most + 2) }
        for ((k, i) in starts.withIndex()) { if (!same(i)) continue
            for (r in 4..most) { val q = step(i, r); if (q < 0 || dist[q] in 0 until r - 1) break; if (!same(q)) { run[k] = r - 1; break } }
            if (run[k] == 0) continue
            val f = from[i]; val dx = i % cw - f % cw; val dy = i / cw - f / cw; votes[if (Math.abs(dx) >= Math.abs(dy)) (if (dx > 0) 0 else 1) else if (dy > 0) 2 else 3][run[k]]++ }
        fun near(v: IntArray, r: Int) = v[r - 1] + v[r] + v[r + 1]
        val rim = (3..far).maxByOrNull { r -> votes.sumOf { near(it, r) } } ?: return
        if (votes.count { it.sum() >= 12 && near(it, rim) >= it.sum() * 0.5f } < 3) return
        // ثبت الحدّ بعرضه: هو حول حروف الكلام كلها بالعرض نفسه، ولو لم يُرَ فوق بياض الصفحة أو بين حرفين متلاصقين
        val all = letters.dilate(rim + 2); for (i in all.data.indices) if (all.data[i].toInt() != 0) mask.data[i] = 1
    }

    /**
     * ما بقي من الحدّ خارج القناع الضيق: لون واحد يلاصق الحروف، رفيع، **وراءه لون آخر**. أبيض حول حروف سوداء على سواد أو على تنقيط يُضم؛ والبياض بين
     * حروف على ورق أبيض ليس حدًّا، ويبقى معلومًا يهتدي به الترميم: ضمّه كان يجعل الجملة ثقبًا واحدًا يُملأ خيالًا.
     */
    private fun outline(img: RgbImage, letters: ByteMask, mask: ByteMask, gh: Int) {
        val w = img.width; val h = img.height; val d = img.data; val b = letters.bounds() ?: return
        // الحدّ المرسوم لا يبعد عن الحرف أكثر من هذا؛ وما بعده بياض اللوحة ولو ضاق بين الكلام وإطارها
        val far = maxOf(6, minOf(gh * 0.5f, 6 + gh * 0.2f).toInt() + 2); val view = far * 2 + gh / 2; val x0 = maxOf(0, b[0] - view); val y0 = maxOf(0, b[1] - view); val x1 = minOf(w, b[2] + view); val y1 = minOf(h, b[3] + view); val cw = x1 - x0; val ch = y1 - y0
        val a = letters.dilate(2); val z = letters.dilate(3); val ring = ArrayList<Int>()
        for (y in y0 until y1) for (x in x0 until x1) { val i = y * w + x; if (z.data[i].toInt() != 0 && a.data[i].toInt() == 0) ring.add(i) }
        if (ring.size < 24) return
        val tone = IntArray(3) { c -> ring.map { d[it * 3 + c].toInt() and 255 }.sorted()[ring.size / 2] }
        fun same(i: Int) = (0..2).all { Math.abs((d[i * 3 + it].toInt() and 255) - tone[it]) <= TONE }
        if (ring.count { same(it) } < ring.size * 0.6f) return
        val color = ByteMask(cw, ch); for (y in 0 until ch) for (x in 0 until cw) if (same((y + y0) * w + x + x0)) color.data[y * cw + x] = 1
        // فراغات التنقيط بلون الحدّ وتتصل به: أرفع من بكسلين فتسقط، وزوايا الحدّ الرفيعة تعود بجواره. وما بقي عريضًا بعد الحفّ ورق لا حدّ
        val body = color.open(2).dilate(3).and(color); val wide = color.erode(maxOf(2, (gh * HALF).toInt())).let { it.dilate(maxOf(2, (gh * HALF).toInt()) + 1) }
        val reach = letters.dilate(far); val left = ByteMask(cw, ch)
        val paper = hugs(letters, color.open(2), x0, y0, w, far) ?: return
        for (y in 0 until ch) for (x in 0 until cw) { val i = y * cw + x; val j = (y + y0) * w + x + x0; if (body.data[i].toInt() != 0 && wide.data[i].toInt() == 0 && mask.data[j].toInt() == 0 && reach.data[j].toInt() != 0) left.data[i] = 1 }
        if (!left.any()) return
        // كل بكسل من الحدّ بأقرب خلفية إليه: ورق عريض بلونه فهو منه ويبقى، ورسم أو سواد فهو حدّ الحرف ويُمسح
        val kind = ByteArray(cw * ch); val queue = IntArray(cw * ch); var head = 0; var tail = 0
        for (i in kind.indices) { val j = (i / cw + y0) * w + i % cw + x0; if (left.data[i].toInt() != 0 || mask.data[j].toInt() != 0) continue
            // لونه لون الحدّ وليس عريضًا: لا يشهد لهذا ولا لذاك
            kind[i] = if (wide.data[i].toInt() != 0 || paper.data[i].toInt() != 0) 1 else if (body.data[i].toInt() == 0) 2 else continue; queue[tail++] = i }
        while (head < tail) { val i = queue[head++]; val x = i % cw; val y = i / cw
            for ((dx, dy) in STEPS) { val nx = x + dx; val ny = y + dy; if (nx !in 0 until cw || ny !in 0 until ch) continue; val k = ny * cw + nx; if (kind[k].toInt() == 0) { kind[k] = kind[i]; queue[tail++] = k } } }
        val add = ByteMask(cw, ch); for (i in kind.indices) if (left.data[i].toInt() != 0 && kind[i].toInt() == 2) add.data[i] = 1
        val grown = add.dilate(2)
        for (i in kind.indices) if (grown.data[i].toInt() != 0) mask.data[(i / cw + y0) * w + i % cw + x0] = 1
    }
    /**
     * حدّ أم ورقة؟ الحدّ يحيط بالحروف بعرض واحد فأطرافه كلها قربها. لصقة أو صفحة بلون ما يلاصق الحروف أطرافها بعيدة: هي ورق الكلام ويبقى (لافتة
     * «上门维修» كانت تُمسح كلها مع كلامها). null: ورقة. وإلا ما بَعُد من اللون نفسه عن الحروف: سطر نصفه بحدّ على شعر ونصفه على بياض الصفحة.
     */
    private fun hugs(letters: ByteMask, body: ByteMask, x0: Int, y0: Int, w: Int, far: Int): ByteMask? {
        val cw = body.width; val ch = body.height; val dist = IntArray(cw * ch) { -1 }; val queue = IntArray(cw * ch); var head = 0; var tail = 0; val paper = ByteMask(cw, ch)
        for (i in dist.indices) if (letters.data[(i / cw + y0) * w + i % cw + x0].toInt() != 0) { dist[i] = 0; queue[tail++] = i }
        var near = 0; var apart = 0
        // من الحرف عبر لونه الملاصق إلى أن ينتهي. ما بلغ حافة ما ننظر فيه لم ينته
        while (head < tail) { val i = queue[head++]; val x = i % cw; val y = i / cw; var end = false
            for (dy in -1..1) for (dx in -1..1) { val nx = x + dx; val ny = y + dy; if (nx !in 0 until cw || ny !in 0 until ch) { end = true; continue }; val k = ny * cw + nx; if (dist[k] >= 0) continue
                // حافة الحرف المموّهة بين لونه ولون ما يلاصقه
                if (body.data[k].toInt() != 0 || dist[i] < 3) { dist[k] = dist[i] + 1; queue[tail++] = k } else end = true }
            if (dist[i] > far) paper.data[i] = 1
            if (end && dist[i] > 3) { if (dist[i] <= far) near++ else apart++ } }
        return if (near == 0 || near < (near + apart) * 0.4f) null else paper
    }
    private val STEPS = arrayOf(1 to 0, -1 to 0, 0 to 1, 0 to -1)
}
