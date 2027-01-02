package com.vantara.plugins.translation

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * المساحة التي يعيش فيها النص: محور رأسي واحد [cx]، ومنتصف [cy]، ونصف العرض الآمن عند كل صف
 * (كل [step] بكسل من [top]). الأسطر كلها على محور واحد، والعرض متماثل حوله: هكذا يُنضّد الخطّاط
 * داخل البيضاوي والمستطيل والغيمة بلا معرفة أيها هو. [jag]: كم تتكسر حافة الفقاعة (0 ملساء).
 */
class TextArea(val cx: Float, val cy: Float, val top: Int, val step: Int, val half: IntArray, val jag: Float = 0f) {
    val bottom get() = top + step * half.size
}

/** أسلوب فقاعة كامل من الأصل: يُحسب مرة واحدة، ترسمه الطبقة السريعة والصورة النهائية معًا (العقد 5). */
class BubbleStyle(
    val role: String, val size: Float, val fill: Int, val stroke: LetterInk.Edge?, val glow: LetterInk.Edge?,
    val slant: Float, val rotate: Float, val weight: Int, val paper: Int, val flat: Boolean, val area: TextArea, val fade: Pair<Int, Int>? = null, val torn: Boolean = false,
    /** اهتزاز الأصل، وسماكة حرفه (من ارتفاعه)، وخشونة فقاعته: يسمعها `voiceOf` في lettering.js مع نبرة المشهد. */
    val shake: LetterInk.Shake? = null, val heft: Float = 0f, val jag: Float = 0f,
    /** الخطّاط غيّر خطه هنا عن خط صفحته: لحظة خاصة، والقصة تقول أيّها. */
    val odd: Boolean = false, val beat: Float = 0f,
    /** عرض كتلة الأصل وارتفاعها: العربي لا يكبر عنها كثيرًا. */
    val block: Pair<Int, Int>? = null,
) {
    fun json(): JSONObject = JSONObject().put("role", role).put("size", round(size)).put("fill", hex(fill))
        .put("stroke", stroke?.let { JSONObject().put("color", hex(it.color)).put("width", round(it.width)) } ?: JSONObject.NULL)
        .put("glow", glow?.let { JSONObject().put("color", hex(it.color)).put("size", round(it.width)) } ?: JSONObject.NULL)
        .put("slant", round(slant)).put("rotate", round(rotate)).put("weight", weight).put("align", "center").put("heft", round(heft)).put("beat", round(beat)).put("jag", round(jag)).apply { if (odd) put("odd", true) }.apply { block?.let { put("block", JSONArray(listOf(it.first, it.second))) } }
        .also { o -> shake?.let { o.put("shake", JSONObject().put("upright", it.upright).put("reach", round(it.reach))) } }
        .put("paper", hex(paper)).put("flat", flat).apply { fade?.let { put("fade", JSONArray(listOf(hex(it.first), hex(it.second)))) }; if (torn) put("torn", true) }
        .put("rows", JSONObject().put("cx", round(area.cx)).put("cy", round(area.cy)).put("top", area.top).put("step", area.step).put("half", JSONArray(area.half.toList())))

    /** الأسلوب نفسه بإحداثيات نافذة أو شريحة مزاحة. */
    fun shift(dx: Int, dy: Int) = if (dx == 0 && dy == 0) this else BubbleStyle(role, size, fill, stroke, glow, slant, rotate, weight, paper, flat, TextArea(area.cx + dx, area.cy + dy, area.top + dy, area.step, area.half, area.jag), fade, torn, shake, heft, jag, odd, beat, block)

    companion object {
        val ROLES = listOf("speech", "thought", "narration", "shout", "whisper", "sign")
        private fun round(v: Float) = (v * 100).roundToInt() / 100.0
        fun hex(c: Int) = "#%06x".format(c and 0xFFFFFF)
        private fun color(s: String): Int { require(Regex("#[0-9a-fA-F]{6}").matches(s)); return s.substring(1).toInt(16) }

        /** ما عاد من JS بيانات لا أوامر: أي قيمة خارج مداها تُسقط الأسلوب كله، فيُقاس من جديد. */
        fun from(o: JSONObject?, width: Int, height: Int): BubbleStyle? = runCatching {
            if (o == null) return null
            fun num(j: JSONObject, k: String, lo: Double, hi: Double): Float { val v = j.getDouble(k); require(v in lo..hi); return v.toFloat() }
            fun edge(k: String, w: String, hi: Double) = o.optJSONObject(k)?.let { LetterInk.Edge(color(it.getString("color")), num(it, w, 0.0, hi)) }
            val r = o.getJSONObject("rows"); val halves = r.getJSONArray("half"); require(halves.length() in 1..600)
            BubbleStyle(o.getString("role").also { require(it in ROLES) }, num(o, "size", 6.0, 600.0), color(o.getString("fill")),
                edge("stroke", "width", 0.5), edge("glow", "size", 1.0), num(o, "slant", -30.0, 30.0), num(o, "rotate", -45.0, 45.0),
                o.getInt("weight").also { require(it in 100..900) }, color(o.getString("paper")), o.getBoolean("flat"),
                TextArea(num(r, "cx", 0.0, width.toDouble()), num(r, "cy", 0.0, height.toDouble()), r.getInt("top").also { require(it in -height..height) },
                    r.getInt("step").also { require(it in 1..height) }, IntArray(halves.length()) { halves.getInt(it).also { v -> require(v in 0..width) } }),
                o.optJSONArray("fade")?.let { color(it.getString(0)) to color(it.getString(1)) }, o.optBoolean("torn"),
                o.optJSONObject("shake")?.let { LetterInk.Shake(it.getBoolean("upright"), num(it, "reach", 0.0, 2.0)) }, o.optDouble("heft", 0.0).toFloat(), o.optDouble("jag", 0.0).toFloat(), o.optBoolean("odd"), o.optDouble("beat", 0.0).toFloat(),
                o.optJSONArray("block")?.let { it.getInt(0) to it.getInt(1) })
        }.getOrNull()
    }
}

/**
 * الصفحة كلها بعين خطّاط واحد: حجم متن واحد من وسيط حروف الأصل وسعة الفقاعات، ثم ما خالفه الأصل عمدًا
 * (كلمة أكبر، حرف أثقل، سطر مائل) يخالفه العربي بالقدر نفسه. لا ينتظر الترجمة ولا يتغير بوصولها.
 */
object PageLettering {
    class Item(val id: String, val kind: String, val source: String, val box: Box, val lines: List<Box>, val ink: LetterInk) {
        val x1 = lines.minOfOrNull { it.x1 } ?: box.x1; val x2 = lines.maxOfOrNull { it.x2 } ?: box.x2
        val y1 = lines.minOfOrNull { it.y1 } ?: box.y1; val y2 = lines.maxOfOrNull { it.y2 } ?: box.y2
    }

    fun styles(img: RgbImage, items: List<Item>): Map<String, BubbleStyle> {
        if (items.isEmpty()) return emptyMap()
        val talk = items.filter { it.source.count(Char::isLetter) >= 2 }.ifEmpty { items }
        // متن الصفحة من حوارها: مؤثر بعرض نصف الصفحة قُرئ منه حرفان ليس حرف حوار. كان يرفع المتن إلى مئات البكسلات فيصغر كلام الصفحة كله
        val plain = talk.filter { it.ink.cap <= img.width * LARGEST }.ifEmpty { talk }
        val cap = min(median(plain.map { it.ink.cap.toFloat() }), img.width * LARGEST)
        val heft = median(plain.map { it.ink.heft })
        val lean = median(plain.map { it.ink.slant })
        val areas = items.associate { it.id to area(img, it, items) }
        // المتن: حجم يتسع له معظم الفقاعات، بين مرة ونصف من حرف الأصل ومرتين وثلاثة أرباع، ومقروء على شاشة 360
        val rooms = plain.map { min(room(it, areas[it.id]!!), it.ink.cap * 3.2f) }.sorted()
        // والأدنى بمقاس شاشة عرضها 360 لا بحرف الأصل: 13.7 بكسل عليها
        val body = rooms[(rooms.size - 1) * 2 / 5].coerceIn(cap * 1.6f, cap * 3.2f)
            .coerceIn(img.width * BODY, max(img.width * 0.070f, cap * 1.25f))
        // خط الصفحة من أربعة نصوص فأكثر. ودونها لا نعرف ما العادي عند هذا الخطّاط
        val beat = median(plain.map { it.ink.beat })
        fun odd(i: LetterInk) = plain.size >= 4 && (i.heft !in heft * 0.72f..heft * 1.34f || i.beat > 0f && beat > 0f && i.beat !in beat * 0.74f..beat * 1.38f || kotlin.math.abs(i.slant - lean) >= 8f)
        // «THEY WILL REGRET FORSAKING ME!»: جملة قصيرة بحرف كبير مضيء من السواد، أو بعلامة تعجب، هي ذروة الصفحة ولو كانت وحدها فيها فلا متن
        // تُقاس إليه. الحجم وحده لا يكفي: 11 نصًا عاديًا من 811 حرفها كبير لأن صفحتها صغيرة
        fun big(it: Item) = (it.ink.glow != null && LetterStyleProbe.luminance(it.ink.fill) > LetterStyleProbe.luminance(it.ink.paper) || it.source.trimEnd('"', '”', ' ').endsWith("!")) && it.ink.cap in (img.width * 0.055f).toInt()..(img.width * 0.16f).toInt() && it.source.trim().split(Regex("\\s+")).size in 2..8
        return items.associate { it.id to style(it, areas[it.id]!!, body, cap, heft, lean, odd(it.ink), big(it)) }
    }

    /** المسار الذي لا يعرف إلا قناع الحروف: الأسطر من القناع، والباقي كما في المرحلة السريعة. */
    internal fun of(img: RgbImage, regions: List<Region>): Map<String, BubbleStyle> = styles(img, regions.filter { it.glyphPixels > 0 }.map { r ->
        val lines = linesOf(r.glyph, r.box); Item(r.id, r.kind, r.source, r.box, lines, LetterStyleProbe.of(img, r.glyph, 0, 0, lines)) })

    /** سماكة لا يبلغها حرف حوار مطبوع: أثقل 5% من 800 نص في 18 عملًا. */
    private const val LOUD = 0.25f
    private const val BODY = 0.038f
    /** أكبر حرف حوار من عرض الصفحة. ما فوقه عنوان أو مؤثر مرسوم. */
    private const val LARGEST = 0.09f

    private fun style(it: Item, area: TextArea, body: Float, cap: Float, heft: Float, lean: Float, odd: Boolean, big: Boolean): BubbleStyle {
        val i = it.ink
        val rel = i.cap / cap; val heavy = i.heft / max(0.01f, heft)
        val role = role(it, rel, heavy, area.jag).let { r -> if (big && (r == "narration" || r == "speech")) "shout" else r }
        val size = body * (if (rel >= 1.28f) min(rel, 2.2f).pow(0.9f) else if (rel <= 0.74f) 0.82f else 1f)
        // حدّ الأصل يفصل حرفه عن مكانه، فلا يُمس لونه. وبلا حد يُدفع اللون في جهته، وما بقي ناقصًا أو كان فوق رسم يأخذ حدًا من لون مكانه
        val edge = i.stroke?.takeIf { LetterStyleProbe.contrast(it.color, i.fill) >= 2.0 }
        // حرف بلون ورقه تمامًا بلا حد: القياس لم يره، فلونه ما يُقرأ
        val fill = if (edge != null) i.fill else if (LetterStyleProbe.contrast(i.fill, i.paper) < 1.35) LetterStyleProbe.against(i.paper) else LetterStyleProbe.artist(i.fill, i.paper)
        val lit = i.glow != null && LetterStyleProbe.contrast(i.glow.color, fill) >= 3.0
        val stroke = edge?.let { s -> LetterInk.Edge(s.color, (s.width * 1.05f).coerceIn(0.09f, 0.24f)) }
            ?: if (lit) null else if (i.flat && LetterStyleProbe.contrast(fill, i.paper) < 4.5) LetterInk.Edge(LetterStyleProbe.rim(fill, i.paper, 3.6), 0.065f)
            else if (!i.flat) LetterInk.Edge(LetterStyleProbe.rim(fill, i.paper, 7.0), 0.11f) else null
        // غيمة بيضاء خلف حرف أسود تفصله عن الرسم فتتسع، وهالة ملوّنة حول الأبيض تلتصق به كما رسمها الخطّاط
        val glow = i.glow?.let { g -> val cloud = LetterStyleProbe.luminance(g.color) > LetterStyleProbe.luminance(fill); LetterInk.Edge(g.color, (g.width * 1.05f).coerceIn(if (cloud) 0.24f else 0.16f, if (cloud) 0.60f else 0.30f)) }
        // ميل يخالف ميل الصفحة وحده مقصود؛ خط كله مائل طابعُه لا نبرته
        val slant = if (i.slant - lean >= 8f) 8f else if (i.slant >= 8f && i.heft >= LOUD) 8f else 0f
        // علامة تعجب وحافة مسننة ظن لا وزن: الوزن مما ثقّله الأصل أو كبّره، وبه وحده تُكذَّب نبرة هادئة من المترجم
        val weight = if (heavy >= 1.3f || big || (role == "shout" && (heavy >= 1.22f || rel >= 1.18f))) 900 else if (heavy <= 0.70f || role == "whisper") 500 else 700
        return BubbleStyle(role, size, fill, stroke, glow, slant, i.rotate, weight, i.paper, i.flat, area, i.fade?.let { (a, z) -> LetterStyleProbe.readable(a, i.paper) to LetterStyleProbe.readable(z, i.paper) }, i.torn, i.shake, i.heft, area.jag, odd, i.beat, i.tilted?.let { t -> (2 * t.half).toInt() to (2 * t.tall).toInt() } ?: ((it.x2 - it.x1) to (it.y2 - it.y1)))
    }

    /** الدور من الأصل لا من الظن: نوع المنطقة وعلاماتها، ثم كِبر حرفها وثقله وحافة فقاعتها. */
    internal fun role(it: Item, rel: Float, heavy: Float, jag: Float): String {
        val s = it.source.trim(); val end = s.trimEnd('"', '”', '’', '\'', ')')
        val loud = end.endsWith("!") || end.endsWith("！") || end.endsWith("!?")
        return when {
            it.kind == "sign" -> "sign"
            it.kind == "thought" || (s.startsWith("(") && s.endsWith(")")) -> "thought"
            Regex("[!！?？]*[!！][!！?？]+$").containsMatchIn(end) -> "shout"
            loud && (rel >= 1.18f || heavy >= 1.22f || jag >= 0.12f) -> "shout"
            rel <= 0.74f -> "whisper"
            it.kind == "narration" || it.kind == "free" -> "narration"
            else -> "speech"
        }
    }

    /** الحجم الذي تتسع له الفقاعة تقديرًا: العربي أقصر من الإنجليزي بنحو السُّبع. */
    private fun room(it: Item, a: TextArea): Float {
        // ما تقرؤه Luna من صورته لا نعرف حروفه بعد: عددها من أطوال أسطره
        val seen = it.source.count { c -> !c.isWhitespace() }.takeIf { c -> c > 0 } ?: (it.ink.tilted?.let { t -> (4 * t.half * t.tall / (it.ink.cap * it.ink.cap * 1.5f)) } ?: it.lines.sumOf { l -> l.w }.toFloat() / (it.ink.cap * 0.72f)).roundToInt()
        val n = max(5f, seen * 0.86f + 2f)
        val surface = a.half.sumOf { h -> 2.0 * h * a.step }
        return sqrt(surface * 0.48 / (n * 0.44 * 1.42)).toFloat()
    }

    /**
     * حدود الورق حول النص من البكسلات نفسها: من طرفي كل سطر إلى أول ما ليس ورقًا، ثم إلى أعلى وأسفل ما بقي
     * المحور على الورق. تُقصّ بهامش، وعند منتصف المسافة من الفقاعة الشقيقة. فوق الرسم: مستطيل الأصل نفسه.
     */
    internal fun area(img: RgbImage, it: Item, all: List<Item>): TextArea {
        val x1 = it.x1; val x2 = it.x2; val y1 = it.y1; val y2 = it.y2
        val cap = it.ink.cap; val textW = x2 - x1; val textH = y2 - y1
        // لوحة مائلة: مساحة النص كتلته في اتجاه ميله، لا صندوقها القائم الذي يعبر إطارها
        it.ink.tilted?.let { t -> val step = max(2, cap / 5); val tall = t.tall * 1.12f; val rows = max(1, (2 * tall / step).toInt())
            return TextArea(t.cx, t.cy, (t.cy - tall).toInt(), step, IntArray(rows) { (t.half * 1.06f).toInt() }) }
        val mid = (x1 + x2) / 2f; val margin = max(6, img.width / 60); val step = max(2, cap / 5)
        val paper = it.ink.paper
        fun paperAt(x: Int, y: Int): Boolean = LetterStyleProbe.far(img, x, y, paper) <= 44
        // صندوق نص تلامس زاويته الرسم ليس «فوق رسم»: ما دام أكثر ما تحت أسطره ورقًا فله فقاعة تُقاس
        var seen = 0; var white = 0
        for (l in it.lines) for (y in max(0, l.y1) until min(img.height, l.y2) step step) for (x in max(0, l.x1) until min(img.width, l.x2) step step) { seen++; if (paperAt(x, y)) white++ }
        if (!it.ink.flat && white < seen * 0.56f) {
            // `far`: أبعد ما يُبحث عن حدّ الفقاعة المنقوشة. وبلا حدّ وُجد تبقى المساحة حول الأصل وحده
            val far = (textH * 0.8f + cap * 2f).toInt()
            var half = min(textW / 2f * 1.25f + cap, min(mid, img.width - mid) - margin); var top = max(margin, y1 - far); var end = min(img.height - margin, y2 + far)
            // نص آخر قريب: لا نعبر منتصف ما بيننا
            for (o in all) if (o !== it) { val beside = min(o.y2, y2) - max(o.y1, y1) >= min(o.y2 - o.y1, textH) / 2
                if (beside) half = min(half, max(textW / 2f, if (o.x1 >= x2) (x2 + o.x1) / 2f - mid else if (o.x2 <= x1) mid - (o.x2 + x1) / 2f else half))
                else if (o.x1 < mid + half && o.x2 > mid - half) { if (o.y1 >= y2) end = min(end, (y2 + o.y1) / 2) else if (o.y2 <= y1) top = max(top, (o.y2 + y1) / 2) } }
            if (it.kind != "free") veiled(img, it, half, top, end, step, cap)?.let { a -> return a }
            top = max(top, y1 - cap); end = min(end, y2 + cap)
            val rows = max(1, (end - top) / step)
            return TextArea(mid, (y1 + y2) / 2f, top, step, IntArray(rows) { max(half.toInt(), cap) })
        }
        // نقطة شبك أو غبار لا توقف الصف: يوقفه بكسلان متتاليان ليسا ورقًا
        fun reach(from: Int, dir: Int, y: Int, stop: Int): Int { var x = from; var miss = 0
            while (x != stop) { if (paperAt(x, y)) miss = 0 else if (++miss >= 2) return x - dir; x += dir }; return x }
        // فقاعة لها حد تُعطى كلها ولو كان نص الأصل صغيرًا فيها. وورق بلا حد (بياض هامش، فراغ لوحة) لا دليل على سعته: لا نبتعد عن الأصل
        val softX = (textW * 0.35f + cap * 1.8f).toInt(); val softY = (textH * 0.5f + cap * 2f).toInt()
        val reachX = max(softX, img.width / 4); val reachY = max(softY, img.width / 5)
        val x0 = max(0, x1 - reachX); val x9 = min(img.width - 1, x2 + reachX); val y0 = max(0, y1 - reachY); val y9 = min(img.height, y2 + reachY)
        val n = max(1, (y9 - y0) / step); val left = IntArray(n) { -1 }; val right = IntArray(n) { -1 }; val openL = BooleanArray(n); val openR = BooleanArray(n)
        val hub0 = mid.toInt(); val near = cap / 3
        fun scan(k: Int): Boolean {
            val y = y0 + k * step + step / 2; if (y >= img.height) return false
            // صف من صفوف الأصل: ما بين طرفي أقرب سطر نص مؤكد. وفوقه وتحته يبدأ من المحور ما دام ورقًا متصلًا حتى الصف الذي
            // قبله: خط الفقاعة أرفع من خطوة الصفوف فلا يُقفز فوقه، ورأس حرف مموّه يلاصق السطر ليس خطًا
            val line = if (y in y1 - near..y2 + near) it.lines.minByOrNull { l -> if (y < l.y1) l.y1 - y else if (y > l.y2) y - l.y2 else 0 } else null
            if (line == null) { val back = if (y < y1) y + step else y - step; for (v in min(y, back)..max(y, back)) if ((v < y1 - near || v > y2 + near) && (v >= img.height || !paperAt(hub0, v))) return false }
            val l = reach(max(x0 + 1, min(hub0, (line?.x1 ?: hub0) - 2)), -1, y, x0); val r = reach(min(x9 - 1, max(hub0, (line?.x2 ?: hub0) + 2)), 1, y, x9)
            // طرف الصورة القريب من النص حد (فقاعة يقطعها طرف الصفحة)، والبعيد هامش أبيض لا دليل فيه
            openL[k] = l <= x0 && (x0 > 0 || x1 - l > softX); openR[k] = r >= x9 && (x9 < img.width - 1 || r - x2 > softX)
            left[k] = l; right[k] = r
            return right[k] > left[k]
        }
        val start = (((y1 + y2) / 2 - y0) / step).coerceIn(0, n - 1); var a = start; var b = start
        for (k in start downTo 0) if (scan(k)) a = k else break
        for (k in start + 1 until n) if (scan(k)) b = k else break
        if (left[start] < 0) { left[start] = x1; right[start] = x2 }
        // نص آخر في الورق نفسه (فقاعتان ملتصقتان): كل نقطة لأقرب النصين، فالحد بينهما مائل حين يميل موضعهما. وما كان في فقاعة أخرى لا يقصّنا
        fun off(b: Item, x: Int, y: Int): Int { val dx = max(0, max(b.x1 - x, x - b.x2)); val dy = max(0, max(b.y1 - y, y - b.y2)); return dx * dx + dy * dy }
        for (o in all) if (o !== it && o.x1 - cap < x9 && o.x2 + cap > x0 && o.y1 - cap < y9 && o.y2 + cap > y0) {
            if ((a..b).none { k -> val y = y0 + k * step; y in o.y1 - cap..o.y2 + cap && right[k] > o.x1 - cap && left[k] < o.x2 + cap }) continue
            for (k in a..b) { val y = y0 + k * step + step / 2; val own = min(right[k], max(left[k], hub0))
                if (off(o, own, y) < off(it, own, y)) { right[k] = left[k]; continue }
                var x = own; while (x < right[k] && off(it, x, y) <= off(o, x, y)) x += 2; right[k] = min(right[k], x)
                x = own; while (x > left[k] && off(it, x, y) <= off(o, x, y)) x -= 2; left[k] = max(left[k], x) }
            var k = start; while (k > a && right[k - 1] > left[k - 1]) k--; a = k; k = start; while (k < b && right[k + 1] > left[k + 1]) k++; b = k
            if (right[start] <= left[start]) { left[start] = x1; right[start] = x2 }
        }
        // جانب مفتوح لم يحدّه نص آخر: لا يسحب المحور إلى الهامش
        val loose = BooleanArray(n) { k -> k in a..b && left[k] <= x0 && right[k] >= x9 }
        for (k in a..b) { val give = if (loose[k]) softX else cap; if (openL[k] && left[k] <= x0) left[k] = x1 - give; if (openR[k] && right[k] >= x9) right[k] = x2 + give }
        // صفوف بلا حد من الجانبين: فقاعة مفتوحة على الهامش لا يخرج نصها منها، ونص بلا فقاعة يبقى حول مكانه
        val spare = if ((a..b).any { k -> !loose[k] }) cap / 4 else cap * 3 / 2
        while (a < start && loose[a] && y0 + a * step < y1 - spare) a++
        while (b > start && loose[b] && y0 + (b + 1) * step > y2 + spare) b--
        // عنق: الورق ضاق ثم اتسع فجأة، فما بعده مكان آخر (هامش الصفحة، فقاعة ملتصقة) لا هذه الفقاعة
        fun neck(dir: Int): Int { var slim = Int.MAX_VALUE; var at = start; var k = start
            while (k in a..b) { val w = right[k] - left[k]; val y = y0 + k * step; if (y in y1..y2) { slim = w; at = k } else { if (w > slim * 1.3f + cap * 1.5f) return at; if (w <= slim) { slim = w; at = k } }; k += dir }
            return if (dir < 0) a else b }
        a = neck(-1); b = neck(1)
        val wide = (a..b).maxOf { k -> right[k] - left[k] }
        // حافة مسننة: الوتر يقفز ذهابًا وإيابًا بين الصفوف، والبيضاوي يتغير باتجاه واحد
        var jump = 0; var move = 0
        for (k in a + 2..b) { val p = right[k - 1] - right[k - 2]; val q = right[k] - right[k - 1]; val r = left[k - 1] - left[k - 2]; val s = left[k] - left[k - 1]
            if (abs(p) + abs(q) < reachX && p * q < 0) jump += min(abs(p), abs(q)); if (abs(r) + abs(s) < reachX && r * s < 0) jump += min(abs(r), abs(s)); move++ }
        val jag = if (move < 6) 0f else jump.toFloat() / wide
        // محور يعطي أوسع أسطر متماثلة حوله، قريبًا من محور الأصل: فقاعة مائلة أو مقصوصة محورها غير منتصفها
        val far = min(wide * 0.22f, textW * 0.35f + cap * 1.5f); var cx = mid; var most = -1.0
        for (c in -6..6) { val x = mid + far * c / 6; val sum = (a..b).sumOf { k -> max(0f, min(x - left[k], right[k] - x)).toDouble() } * (1 - 0.12 * abs(c) / 6); if (sum > most) { most = sum; cx = x } }
        val inset = max(4, (cap * 0.42f).roundToInt()); val shift = max(1, inset / step)
        val cut = IntArray(b - a + 1) { k -> max(0, min(cx - left[a + k], right[a + k] - cx).toInt()) }
        // صف أو صفان انقطعا وحدهما (رأس حرف، خيط مطر) ليسا حافة: ما حولهما أعرض منهما
        val raw = IntArray(cut.size) { k -> val up = max(cut.getOrElse(k - 1) { 0 }, cut.getOrElse(k - 2) { 0 }); val down = max(cut.getOrElse(k + 1) { 0 }, cut.getOrElse(k + 2) { 0 }); max(cut[k], min(up, down)) }
        val safe = IntArray(raw.size) { k -> var m = Int.MAX_VALUE; for (j in k - shift..k + shift) m = min(m, if (j in raw.indices) raw[j] else 0); max(0, m - inset) }
        val peak = safe.maxOrNull() ?: 0; val hubRow = safe.indices.maxByOrNull { safe[it] } ?: 0; var s = hubRow; var e = hubRow
        while (s > 0 && safe[s - 1] >= peak * 0.30f) s--
        while (e < safe.size - 1 && safe[e + 1] >= peak * 0.30f) e++
        // فقاعة ضاقت علينا: مكان الأصل نفسه
        if (peak < cap || (e - s + 1) * step < cap) return TextArea(mid, (y1 + y2) / 2f, y1, step, IntArray(max(1, textH / step)) { textW / 2 }, jag)
        val top = y0 + (a + s) * step; val rows = safe.copyOfRange(s, e + 1)
        var mass = 0.0; var at = 0.0; for (k in rows.indices) { mass += rows[k]; at += rows[k] * (top + (k + 0.5) * step) }
        // فقاعة مغلقة: الكتلة في وسطها. ومفتوحة من جانب: وسطها ظن، فلا نبتعد عن سطر الأصل
        val drift = if ((a..b).any { k -> openL[k] || openR[k] }) textH * 0.12f + cap * 0.5f else textH * 0.15f + cap * 0.6f
        val centre = (at / mass).toFloat(); val textY = (y1 + y2) / 2f
        return TextArea(cx, textY + (centre - textY).coerceIn(-drift, drift), top, step, rows, jag)
    }

    /** فقاعة شفافة يظهر الرسم من ورائها: داخلها ليس ورقًا، وحدّها خط حاد. يُمشى من أطراف الأسطر إليه، فلا يعبره العربي. */
    private fun veiled(img: RgbImage, it: Item, half: Float, top: Int, end: Int, step: Int, cap: Int): TextArea? {
        val mid = (it.x1 + it.x2) / 2f; val hub = mid.toInt()
        fun light(x: Int, y: Int) = (img.r(x, y) * 3 + img.g(x, y) * 6 + img.b(x, y)) / 10
        fun walk(x: Int, y: Int, dx: Int, dy: Int, most: Int): Int {
            if (x !in 0 until img.width || y !in 0 until img.height) return 0
            var mean = light(x, y).toFloat(); var n = 0
            while (n < most) { val px = x + dx * (n + 1); val py = y + dy * (n + 1); if (px !in 0 until img.width || py !in 0 until img.height) return n; val v = light(px, py); if (abs(v - mean) > 84) return n; mean += (v - mean) * 0.2f; n++ }
            return n
        }
        val inset = max(4, (cap * 0.35f).roundToInt())
        // الحدّ الذي وُجد يُؤخذ كله: فقاعة سوداء منقوشة بإطار أبيض كانت تُعطى ارتفاع نصها وحده فيصغر حرفها. وذيل الفقاعة
        // ينزل تحت النص فلا يوقفه شيء: يأخذ ما وجدته الجهة الأخرى. وبلا حدّ في الجهتين لا سعة نعرفها
        val above = it.y1 - 2 - top; val below = end - it.y2 - 2; val u = walk(hub, it.y1 - 2, 0, -1, above); val d = walk(hub, it.y2 + 2, 0, 1, below)
        val up = if (u < above) u else if (d < below) min(u, d) else min(u, cap); val down = if (d < below) d else if (u < above) min(d, u) else min(d, cap)
        val from = max(top, it.y1 - up + inset); val to = min(end, it.y2 + down - inset)
        val n = (to - from) / step; if (n < 2) return null
        val raw = IntArray(n) { k -> val y = (from + k * step + step / 2).coerceIn(0, img.height - 1)
            val line = it.lines.minByOrNull { l -> if (y < l.y1) l.y1 - y else if (y > l.y2) y - l.y2 else 0 }!!; val on = y in line.y1..line.y2
            val l = if (on) line.x1 - 3 else hub; val r = if (on) line.x2 + 3 else hub
            min(mid - (l - walk(l, y, -1, 0, half.toInt())), r + walk(r, y, 1, 0, half.toInt()) - mid).toInt().coerceAtMost(half.toInt()) }
        // خيط رسم عابر يقطع صفًا وحده، والحدّ يقطع ما حوله معه
        val calm = IntArray(n) { k -> max(raw[k], min(raw.getOrElse(k - 1) { raw[k] }, raw.getOrElse(k + 1) { raw[k] })) }
        val near = max(1, inset / step); val safe = IntArray(n) { k -> var m = Int.MAX_VALUE; for (j in max(0, k - near)..min(n - 1, k + near)) m = min(m, calm[j]); max(0, m - inset) }
        // ضاق عن نصف عرض الأصل: خطوط رسم لا فقاعة
        if (safe.max() < (it.x2 - it.x1) * 0.38f) return null
        return TextArea(mid, (from + to) / 2f, from, step, safe)
    }

    /** أسطر الحبر من القناع، لمن ليس عنده صناديقها (المسار النهائي يعرف القناع وحده). */
    fun linesOf(ink: ByteMask, box: Box): List<Box> {
        val out = ArrayList<Box>(); var from = -1; val xa = max(0, box.x1); val xb = min(ink.width, box.x2)
        val counts = IntArray(max(0, box.h)) { y -> var n = 0; val yy = box.y1 + y; if (yy in 0 until ink.height) for (x in xa until xb) if (ink[x, yy].toInt() != 0) n++; n }
        val floor = max(1, (counts.maxOrNull() ?: 0) / 14)
        fun close(to: Int) {
            if (from < 0) return
            var a = Int.MAX_VALUE; var b = -1
            for (y in from until to) for (x in xa until xb) if (ink[x, box.y1 + y].toInt() != 0) { if (x < a) a = x; if (x > b) b = x }
            if (b >= a) out.add(Box(a, box.y1 + from, b + 1, box.y1 + to)); from = -1
        }
        for (y in counts.indices) if (counts[y] >= floor) { if (from < 0) from = y } else close(y)
        close(counts.size)
        // فتات بين الأسطر (نقطة، ذيل فاصلة) ليس سطرًا
        val tall = out.map { it.h }.sorted().getOrNull(out.size / 2) ?: return listOf(box)
        return out.filter { it.h * 2 >= tall }
    }

    private fun median(v: List<Float>): Float = if (v.isEmpty()) 0f else v.sorted()[v.size / 2]
}
