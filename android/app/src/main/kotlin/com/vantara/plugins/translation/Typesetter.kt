package com.vantara.plugins.translation

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.tan
import org.json.JSONObject

/** نبرة المشهد كما وصلت مع العربي. وسم مجهول = عادي، فنسخة أقدم لا تنكسر بوسم جديد. */
/** [force] قوة النبرة من `voiceOf` في lettering.js: 1 حين اتفق الأصل والقصة. */
class Tone(val mood: String? = null, val emphasis: List<String> = emptyList(), val recipe: Recipe? = null, val kind: String? = null, val force: Double = 1.0)

/**
 * وصفة المخرج (العقد 6): لحظة نادرة قررتها Luna من القصة. بيانات لا أوامر: ما خرج عن مداه يُقصّ، وما لا نعرفه يسقط وحده.
 * اللون والميل والحجم يرسمها التنضيد نفسه؛ و[edge] و[fx] يرسمها [InkPress] من قناع الحروف.
 */
class Recipe(val ink: List<Int>, val down: Boolean, val edge: String, val fx: List<Fx>, val grow: DoubleArray?, val hit: String?, val lean: Double, val rise: Double, val peak: Boolean = false) {
    class Fx(val k: String, val amt: Double, val color: Int?)
    val pressed get() = edge != "clean" || fx.any { it.k != "glow" }
    /** حروف تسيل بنفسها: لا يرسم الحبر قطراته فوقها ثانية. */
    fun dry() = Recipe(ink, down, edge, fx.filter { it.k != "drip" }, grow, hit, lean, rise, peak)

    companion object {
        private val EFFECTS = setOf("drip", "splatter", "crack", "frost", "flame", "lightning", "smoke", "glow")
        private fun hex(v: Any?) = (v as? String)?.takeIf { Regex("#[0-9a-fA-F]{6}").matches(it) }?.substring(1)?.toInt(16)
        private fun within(v: Any?, lo: Double, hi: Double, or: Double) = (v as? Number)?.toDouble()?.takeIf { it.isFinite() }?.coerceIn(lo, hi) ?: or

        fun from(o: JSONObject?): Recipe? {
            if (o == null) return null
            val inks = o.optJSONArray("ink"); val ink = if (inks == null) emptyList() else (0 until inks.length()).mapNotNull { hex(inks.opt(it)) }.take(2)
            val fx = ArrayList<Fx>(); val list = o.optJSONArray("fx")
            if (list != null) for (i in 0 until list.length()) { val f = list.optJSONObject(i) ?: continue; val k = f.optString("k"); if (k !in EFFECTS || fx.size >= 2 || fx.any { it.k == k }) continue
                val amt = within(f.opt("amt"), 0.0, 1.0, 0.4); if (amt > 0.02) fx.add(Fx(k, amt, hex(f.opt("color")))) }
            // أثر واحد قوي ونظيف: أولها، ويسقط ما معه والحافة. التوهج وحده يرافق غيره لأنه نور لا مادة
            val mark = fx.firstOrNull { it.k != "glow" }; fx.retainAll { it === mark || it.k == "glow" }
            val g = o.optJSONArray("grow"); val grow = if (g != null && g.length() == 2) doubleArrayOf(within(g.opt(0), 0.8, 1.5, 1.0), within(g.opt(1), 0.8, 1.5, 1.0)).takeIf { it[0] != it[1] } else null
            val edge = o.optString("edge").takeIf { mark == null && it == "worn" } ?: "clean"
            val hit = (o.opt("hit") as? String)?.takeIf { it.isNotBlank() }?.let(Typesetter::polish)
            val r = Recipe(ink, o.optString("flow") == "down", edge, fx, grow, hit, within(o.opt("lean"), -12.0, 12.0, 0.0), within(o.opt("rise"), -8.0, 8.0, 0.0), o.opt("peak") as? Boolean ?: (within(o.opt("weight"), 0.0, 10.0, 0.0) >= 8.0))
            return r.takeIf { ink.isNotEmpty() || fx.isNotEmpty() || edge != "clean" || grow != null || hit != null || r.lean != 0.0 || r.rise != 0.0 }
        }
    }
}

/** وجه من الحزم بقياساته المحسوبة عند البناء (نسب من حجم الخط). */
class Face(val id: String, val scale: Double, val asc: Double, val desc: Double, val lead: Double, val tatweel: Double, val gap: Double = 1.0, val bold: String = id, val cut: String? = null)

/** فقاعة منضّدة: كل ما يلزم لرسمها بوحدات الصورة. */
class LetterPlan(
    val size: Double, val fill: Int, val gradient: Gradient?, val stroke: Edge?, val glow: Edge?, val shadow: Shadow?,
    val slant: Double, val rotate: Double, val cx: Double, val cy: Double, val box: DoubleArray, val lines: List<Line>, val recipe: Recipe?, val paper: Int,
    /** جملة لم تدخل بحجم مريح: تنتظر صياغة أقصر. */
    var cramped: Boolean = false,
    val shake: Shake? = null,
) {
    /** نسخ باهتة من الحرف حوله: [reach] مداها بوحدات الصورة. */
    class Shake(val upright: Boolean, val reach: Double)
    /** كلمة في مكانها: مركزها وخط كتابتها. */
    class Word(val text: String, val face: String, val x: Double, val y: Double, val size: Double, val width: Double, val hit: Boolean)
    class Line(val text: String, val x: Double, val y: Double, val width: Double, val size: Double, val face: String, val rise: Double, val drop: Double, val words: List<Word>)
    class Gradient(val from: Int, val to: Int, val down: Boolean)
    class Edge(val color: Int, val width: Double, val strength: Double = 1.0, val dy: Double = 0.0)
    class Shadow(val dy: Double, val opacity: Double)
}

/**
 * التنضيد للصورة النهائية، سطرًا بسطر كما في `apps/web/lib/lettering.js`: الأعداد نفسها والأسطر نفسها، ويثبته
 * `TypesetterParityTest` على الحالات المشتركة. بلا أندرويد: عرض الكلمة عند حجم 1 يأتي من [measure].
 */
class Typesetter(private val faces: Map<String, Face>, private val packs: Map<String, Map<String, String>>, private val fallback: String, private val measure: (String, String) -> Extent) {
    /** الكلمة عند حجم 1: عرضها، وكم يصعد حبرها فوق السطر وينزل تحته (من الحبر نفسه: الرقعة تبدأ الكلمة من فوق السطر). */
    class Extent(val w: Double, val up: Double, val down: Double)

    private class Look(val face: String, val k: Double = 1.0, val slant: Double = 0.0, val gradient: Boolean = false, val shadow: Boolean = false, val haze: Boolean = false, val heavy: String = "", val shake: Double = 0.0, val aged: Boolean = false, val dim: Boolean = false) {
        fun with(face: String = this.face, k: Double = this.k, slant: Double = this.slant, heavy: String = this.heavy, shake: Double = this.shake) = Look(face, k, slant, gradient, shadow, haze, heavy, shake, aged, dim)
    }
    private class Word(val text: String, val i: Int, val heavy: Boolean, val scale: Double, val w: Double, val up: Double, val down: Double, val sticky: Boolean, val pause: Double)
    private class Set(val cost: Double, val cuts: List<IntArray>, val room: DoubleArray, val first: Double, val lead: Double, val across: Double, val down: Double, val full: Boolean)
    private class Row(var words: MutableList<Word>, var w: Double, val size: Double, val face: String, var y: Double, val space: Double)

    private val plain = HashMap<Map<String, String>, Map<String, String>>(); private val voiced = HashMap<Map<String, String>, Map<String, String>>()
    /** وجوه الحزمة لكل صوت. معرّف ينتهي بـ«~» عمل هادئ: كلها خط الحوار، والصراخ أثقله. */
    private fun book(pack: String?): Map<String, String> {
        val name = pack?.substringBefore('!'); val quiet = name?.endsWith("~") == true
        val bare = packs[name?.removeSuffix("~")] ?: packs[fallback]!!
        val own = synchronized(voiced) { voiced.getOrPut(bare) { val talk = bare["speech"]!!; COMMON.mapValues { (_, list) -> list.firstOrNull { it != talk && faces[talk]!!.bold != it } ?: list[0] } + bare } }; val mine = voices(pack)["speech"]?.face
        if (mine != null) {
            val loud = faces[mine]!!.bold; val talk = own["speech"]
            return if (quiet) own + (VOICES + COMMON.keys).associateWith { mine } + mapOf("speech" to mine, "roar" to loud, "blood" to loud, "shout" to loud, "scream" to loud, "rage" to loud) else own.mapValues { (voice, face) -> if (voice == "speech" || face == talk) mine else face }
        }
        if (!quiet) return own
        return synchronized(plain) { plain.getOrPut(own) { val talk = own["speech"]!!; val loud = faces[talk]!!.bold; own + (VOICES + COMMON.keys).associateWith { talk } + mapOf("roar" to loud, "blood" to loud, "shout" to loud, "scream" to loud, "rage" to loud) } }
    }

    private class Voice(val face: String?, val k: Double, val bold: Boolean)
    private val spoken = HashMap<String, Map<String, Voice>>()
    /** اختيار الشخص لكل صوت، من معرّف الحزمة نفسه: `murim~!shout=lalezar,120,b`. ما لا نعرفه يسقط وحده. نظيره `voicesOf` في lettering.js. */
    private fun voices(pack: String?): Map<String, Voice> {
        val text = pack?.substringAfter('!', "").orEmpty(); if (text.isEmpty()) return emptyMap()
        return synchronized(spoken) { spoken.getOrPut(text) { text.split(';').mapNotNull { part ->
            val (group, face, size, bold) = VOICE.matchEntire(part)?.destructured ?: return@mapNotNull null
            if (group !in GROUPS || (face.isNotEmpty() && face !in faces)) null else group to Voice(face.ifEmpty { null }, size.toInt().coerceIn(80, 130) / 100.0, bold == "b")
        }.toMap() } }
    }

    /** خطوط الذروة ومتى تأتي: نظير `peakOf` في lettering.js، والسبب مشروح هناك. */
    private fun peakOf(style: BubbleStyle, mood: String?, pack: String?, kind: String?, recipe: Recipe?): String? {
        val hushed = pack?.substringBefore('!')?.endsWith("~") == true
        if (hushed || kind == "thought" || style.role == "thought" || (mood in INWARD && !style.torn)) return null
        if (!style.torn && recipe?.peak != true) return null
        if (recipe != null && !recipe.fx.all { it.k in PLAIN_FX }) return null
        if (recipe != null && recipe.fx.any { it.k == "drip" }) return "bleed"
        return PEAKS[mood] ?: if (style.torn) "slash" else null
    }

    private fun lookOf(style: BubbleStyle, mood: String?, pack: String?, kind: String?, recipe: Recipe? = null): Look {
        val book = book(pack); val inner = if (kind == "thought" && style.slant >= 8f) "thought" else style.role; val role = if (inner == "thought" && !light(style.paper)) "speech" else inner // السبب في `lookOf` من lettering.js
        val cast = if (mood == "menace" && style.odd && !light(style.paper)) "dark" else mood
        val told = if (role == "thought" && (mood.isNullOrEmpty() || mood in INWARD)) null else LOOKS[cast]
        val base = told ?: if (mood == "calm" && role == "shout" && style.weight < 900) SPEECH else ROLES[role] ?: SPEECH
        val mine = voices(pack)[if (told != null) GROUP_OF[mood] else if (base === SPEECH) "speech" else ROLE_GROUP[role] ?: "speech"]
        val peak = if (mine?.face != null) null else peakOf(style, mood, pack, kind, recipe)
        if (peak != null) return Look(peak, max(1.14, base.k) * (mine?.k ?: 1.0), maxOf(base.slant, style.slant.toDouble(), 5.0), peak == "wrath" || peak == "bleed", base.shadow, base.haze, peak, base.shake, base.aged, base.dim)
        val light = mine?.face ?: book[base.face] ?: book["speech"]!!; val id = if (mine?.bold == true) faces[light]!!.bold else light
        // فقاعة واحدة عائلة واحدة: الكلمة المشدودة بأثقل ما في خط الصوت نفسه
        return base.with(id, if (mine != null && mine.k != 1.0) base.k * mine.k else base.k, max(base.slant, style.slant.toDouble()), faces[id]!!.bold)
    }

    fun fit(style: BubbleStyle, arabic: String, asked: Tone, pack: String?, pageWidth: Int): LetterPlan? {
        val text = polish(arabic); if (text.isEmpty()) return null
        val seen = lookOf(style, asked.mood, pack, asked.kind, asked.recipe)
        val tone = if (seen.face == "bleed" && asked.recipe != null) Tone(asked.mood, asked.emphasis, asked.recipe.dry(), asked.kind, asked.force) else asked; val lean = tone.recipe?.lean ?: 0.0
        val f = asked.force; val quiet = pack?.substringBefore('!')?.endsWith("~") == true
        val felt = seen.with(k = if (f < 1 && seen.k > 1) 1 + (seen.k - 1) * f else seen.k, slant = if (f < 1 && seen.slant > style.slant) Math.round(seen.slant * f).toDouble() else seen.slant, shake = if (quiet) 0.0 else seen.shake * f)
        val look = if (lean == 0.0) felt else felt.with(slant = lean); val plan = place(text, style, look, tone, pack, pageWidth); val talk = book(pack)["speech"]!!
        // صوت خطه أعرض من مكانه: القراءة أولى، فيعود إلى خط الحوار
        if (tone.mood == "title" || look.face == talk || (plan != null && !plan.cramped)) return plan
        val calm = place(text, style, look.with(face = talk, heavy = faces[talk]!!.bold), tone, pack, pageWidth)
        return if (calm != null && (plan == null || !calm.cramped || calm.size / faces[talk]!!.scale > plan.size / faces[look.face]!!.scale)) calm else plan
    }

    private fun place(text: String, style: BubbleStyle, look: Look, tone: Tone, pack: String?, pageWidth: Int): LetterPlan? {
        if (tone.mood == "title" && '\n' in text) return card(text.split("\n"), tone, style, look, pack, pageWidth)
        val plain = text.replace("\n", " "); val recipe = tone.recipe; val list = plain.split(" ")
        val marked = marks(tone.emphasis); val struck = marks(listOfNotNull(recipe?.hit))
        var big = 1.0
        val words = list.mapIndexed { i, w ->
            val b = bare(w); val hit = struck.isNotEmpty() && b in struck; val soft = marked.isNotEmpty() && b in marked; val pull = hit || soft
            val grow = recipe?.grow; val swell = (if (grow == null) 1.0 else grow[0] + (grow[1] - grow[0]) * (if (list.size > 1) i.toDouble() / (list.size - 1) else 1.0)) * (if (hit) HIT else if (soft) (if (look.heavy == look.face) SWELL else PULL) else 1.0)
            if (swell > big) big = swell
            val scale = swell * (if (pull) faces[look.heavy]!!.scale / faces[look.face]!!.scale else 1.0)
            val m = measure(w, if (pull) look.heavy else look.face)
            Word(w, i, pull, scale, m.w * scale, m.up * scale, m.down * scale, sticky(w), if (w.isEmpty()) 0.0 else if (w.last() in ".!؟…") 0.035 else if (w.last() in "،؛:") 0.012 else 0.0)
        }
        // كلمة كبرت في الجملة ترفع سطرها: الارتفاع والمسافة من أكبر كلمة
        val face = faces[look.face]!!.let { Face(it.id, it.scale, it.asc * big, it.desc, it.lead * (1 + (big - 1) * 0.75), it.tatweel, it.gap, it.bold) }
        val space = measure("\u00a0", look.face).w * face.gap
        val target = style.size * look.k * face.scale; val legible = min(target, pageWidth * LEGIBLE * face.scale); val rows = style.area
        val lean = abs(tan(look.slant * Math.PI / 180)) + abs(tan((recipe?.rise ?: 0.0) * Math.PI / 180)) * 0.5
        var set: Set? = null; var size = target
        // نظير `staged` و`fitsBlock` في lettering.js
        val block = style.block; val loud = tone.mood in LOUD; val staged = style.odd && !tone.mood.isNullOrEmpty() && tone.mood != "calm" && tone.mood !in SMALL_VOICE && block != null
        fun fitsBlock(next: Set, at: Double) = block == null || (next.cuts.size * next.lead <= block.second * (if (staged) 1.0 else if (loud) 1.7 else 1.2) + at * 0.35 && next.cuts.maxOf { (i, j) -> across(words.subList(i, j), space) * at } <= block.first * (if (staged) 1.1 else if (loud) 1.4 else 1.25))
        // الجملة القصيرة تأخذ راحتها: تكبر عن متن الصفحة ما بقي حولها ورق كما في فقاعات المراجع (العرض نحو 0.73 من الفقاعة والارتفاع نحو نصفها)
        if (tone.mood !in SMALL_VOICE && style.role != "whisper" || staged) for (g in if (staged) STAGED else ROOMY) {
            val next = setAt(words, space, target * g, face, rows, 1.0, lean) ?: continue
            if ((staged || next.across <= 0.82 && next.down <= 0.64) && !flawed(words, next.cuts) && fitsBlock(next, target * g)) { set = next; size = target * g; break }
        }
        val tries = listOf(1.0 to legible, 0.93 to legible, 0.87 to legible, 0.9 to min(legible, pageWidth * SMALLEST * face.scale))
        if (set == null) for ((tight, floor) in tries) {
            var spare = 0
            for (s in STEPS) {
                val at = max(floor, target * s); val next = setAt(words, space, at, face, rows, tight, lean); val held = set
                if (next != null && at > legible * 1.02 && !fitsBlock(next, at)) continue
                if (next != null && (held == null || next.cost + 0.02 * spare < held.cost)) { set = next; size = at }
                // دون الحد المريح لا ترف: أكبر ما يدخل، ولو انتهى سطر بحرف جر
                if (set != null && (floor < legible || (!set.full && !flawed(words, set.cuts)) || ++spare > 2)) break
                if (at == floor) break
            }
            if (set != null) break
        }
        val best = set ?: return null
        val lines = best.cuts.mapIndexed { i, (a, b) -> val own = words.subList(a, b).toMutableList(); Row(own, across(own, space) * size, size, look.face, best.first + i * best.lead, space) }
        if (recipe?.grow == null && tone.mood !in RIGID) stretch(lines, best.room, look, size, tone.mood in DRAWN)
        return dress(lines, style, look, size, recipe).also { it.cramped = size < legible * 0.995 }
    }

    private fun across(words: List<Word>, space: Double): Double { var w = -space; for (x in words) w = w + x.w + space; return w }

    private fun flawed(words: List<Word>, cuts: List<IntArray>) = cuts.any { (i, j) -> (j < words.size && words[j - 1].sticky) || (words.size > 3 && j - i == 1) }

    private fun half(rows: TextArea, from: Double, to: Double): Double {
        val a = floor((from - rows.top) / rows.step).toInt(); val b = floor((to - rows.top - 0.01) / rows.step).toInt()
        if (a < 0 || b >= rows.half.size) return 0.0
        var m = Double.POSITIVE_INFINITY; for (i in a..b) if (rows.half[i] < m) m = rows.half[i].toDouble()
        return m
    }

    private fun breakInto(words: List<Word>, space: Double, size: Double, n: Int, room: DoubleArray): Pair<Double, List<IntArray>>? {
        val count = words.size; var total = 0.0; for (w in words) total += w.w * size
        total += space * size * (count - n)
        var sum = 0.0; for (r in room) sum += r
        val fill = total / sum; if (!(fill <= 1)) return null
        val inf = Double.POSITIVE_INFINITY; var row = DoubleArray(count + 1) { inf }; row[0] = 0.0; val from = ArrayList<IntArray>()
        for (l in 0 until n) {
            val next = DoubleArray(count + 1) { inf }; val back = IntArray(count + 1) { -1 }
            for (j in l + 1..count - (n - 1 - l)) {
                var w = -space * size
                for (i in j - 1 downTo l) {
                    w += (words[i].w + space) * size
                    if (w > room[l]) break
                    if (row[i] == inf) continue
                    val gap = w / room[l] - fill; var cost = row[i] + gap * gap
                    if (j < count) { if (words[j - 1].sticky) cost += 0.09; cost -= words[j - 1].pause }
                    if (count > 3 && j - i == 1) cost += if (w < room[l] * 0.55) 0.16 else 0.07
                    if (cost < next[j]) { next[j] = cost; back[j] = i }
                }
            }
            row = next; from.add(back)
        }
        if (row[count] == inf) return null
        val cuts = ArrayList<IntArray>(); var j = count
        for (l in n - 1 downTo 0) { val i = from[l][j]; cuts.add(0, intArrayOf(i, j)); j = i }
        return row[count] / n to cuts
    }

    private class Span(val left: Double, val right: Double, val up: Double, val down: Double)
    /** كل كلمة في سطرها: من يمينها إلى يسارها حول المحور. */
    private fun spansOf(words: List<Word>, cut: IntArray, space: Double, size: Double): List<Span> {
        val own = words.subList(cut[0], cut[1]); var right = across(own, space) * size / 2
        return own.map { w -> Span(right - w.w * size, right, w.up * size, w.down * size).also { right -= (w.w + space) * size } }
    }
    /** المسافة التي لا يلمس فيها سطر الذي تحته: من كلمتين متقابلتين فعلًا، لا من أطول حرف في الخط. */
    private fun crowd(lines: List<List<Span>>): Double {
        var need = 0.0; for (l in 1 until lines.size) for (a in lines[l - 1]) for (b in lines[l]) if (a.left < b.right && b.left < a.right) need = max(need, (a.down + b.up) * 0.85)
        return need
    }
    /** يُجلس الكتلة بحبرها كله داخل المساحة: يزيحها قليلًا إن ضاق أعلاها أو أسفلها، أو null إن خرج حبر. */
    private fun seat(lines: List<List<Span>>, first: Double, lead: Double, size: Double, rows: TextArea, lean: Double): Double? {
        val ease = EASE_IN * size; val top = rows.top - ease; val bottom = rows.top + rows.half.size * rows.step + ease; var high = Double.POSITIVE_INFINITY; var low = Double.NEGATIVE_INFINITY
        for ((l, line) in lines.withIndex()) for (w in line) { high = min(high, first + l * lead - w.up); low = max(low, first + l * lead + w.down) }
        if (low - high > bottom - top) return null
        val shift = if (high < top) top - high else if (low > bottom) bottom - low else 0.0
        for ((l, line) in lines.withIndex()) for (w in line) {
            val base = first + shift + l * lead; val from = max(rows.top.toDouble(), base - w.up); val to = min(bottom - ease, base + w.down)
            val reach = max(w.right, -w.left) + lean * max(abs(base - w.up - rows.cy), abs(base + w.down - rows.cy))
            if (to > from && half(rows, from, to) + ease < reach) return null
        }
        return first + shift
    }

    private fun setAt(words: List<Word>, space: Double, size: Double, face: Face, rows: TextArea, tight: Double, lean: Double): Set? {
        val open = face.lead * size * tight; val tall = (rows.half.size * rows.step).toDouble(); val rise = face.asc * size; val drop = face.desc * size
        val peak = 2.0 * rows.half.max(); var best: Set? = null
        val most = min(words.size, floor((tall - rise - drop * 0.5) / open).toInt() + 1)
        for (n in 1..most) {
            var lead = open; var first = 0.0; var lines: Pair<Double, List<IntArray>>? = null; var spans: List<List<Span>> = emptyList(); var room = DoubleArray(0)
            for (pass in 0..1) {
                // الكتلة المرئية من رأس ألف السطر الأول إلى بطن آخر سطر، ومنتصفها منتصف المساحة
                first = rows.cy - ((n - 1) * lead + rise + drop * 0.35) / 2 + rise
                room = DoubleArray(n) { l -> val base = first + l * lead; 2 * (half(rows, base - rise * 0.92, base + drop * 0.30) - lean * abs(base - rise / 2 - rows.cy)) }
                lines = if (room.any { it < size * 0.6 }) null else breakInto(words, space, size, n, room)
                val cut = lines ?: break
                spans = cut.second.map { spansOf(words, it, space, size) }; val need = crowd(spans)
                if (need <= lead + 1e-9) break
                lead = need; if (pass == 1) { lines = null; break }
            }
            val (c, cuts) = lines ?: continue
            first = seat(spans, first, lead, size, rows, lean) ?: continue
            var wide = 0.0; for ((i, j) in cuts) { val w = across(words.subList(i, j), space); if (w * size > wide) wide = w * size }
            val across = wide / peak; val down = ((n - 1) * lead + rise + drop * 0.35) / tall
            val cost = c + (if (down > across) 0.16 else 0.07) * (across - down) * (across - down) + (if (across > 0.94) 0.02 else 0.0) + (if (down > FULL) 0.03 else 0.0) + 0.004 * n
            if (best == null || cost < best.cost) best = Set(cost, cuts, DoubleArray(n) { l -> val base = first + l * lead; min(room[l], 2 * half(rows, max(rows.top.toDouble(), base - spans[l].maxOf { it.up }), min(rows.top + tall, base + spans[l].maxOf { it.down }))) }, first, lead, across, down, down > FULL)
        }
        return best
    }

    private fun stretch(lines: List<Row>, room: DoubleArray, look: Look, size: Double, spoken: Boolean) {
        if (faces[look.face]!!.tatweel == 0.0 || lines.size < 3) return
        var top = 0.0; var pick: Row? = null; var at = 0; var k = 0; var gapOf = 0.0; var most = 1.2; var own = look.face; var unit = 1.0
        for ((i, line) in lines.withIndex()) {
            val beside = min(lines.getOrNull(i - 1)?.w ?: Double.POSITIVE_INFINITY, lines.getOrNull(i + 1)?.w ?: Double.POSITIVE_INFINITY)
            val gap = (min(beside * 0.96, room[i] * 0.92) - line.w) / size
            if (gap < 1.1) continue
            for ((n, word) in line.words.withIndex()) {
                // في الحوار العادي لا تُمد إلا كلمة شدّها المتكلم: مدّة بلا سبب تُقرأ خللًا
                if (!spoken && !word.heavy) continue
                // الكلمة المشدودة وجهها غير وجه السطر: مدّتها بمقاس خطها هي، وخط لا يقبل المد لا يُمد
                val id = if (word.heavy) look.heavy else look.face; val one = faces[id]!!.tatweel * word.scale; if (one == 0.0) continue
                val lead = word.i == 0 || word.heavy; val (place, base) = kashidaAt(word.text, if (lead) 3 else 4) ?: continue
                val score = base + gap * 2 + (if (n == line.words.size - 1) 1 else 0) + (if (lead) 3 else 0) - (if (sticky(word.text) && !lead) 2 else 0)
                if (pick == null || score > top) { top = score; pick = line; k = n; at = place; gapOf = gap; own = id; unit = one; most = if (lead) 1.9 else 1.2 }
            }
        }
        val line = pick ?: return; val n = floor(min(gapOf, most) / unit).toInt(); if (n < 1) return
        val w = line.words[k]; val text = w.text.substring(0, at) + "ـ".repeat(n) + w.text.substring(at); val m = measure(text, own)
        line.words[k] = Word(text, w.i, w.heavy, w.scale, m.w * w.scale, m.up * w.scale, m.down * w.scale, w.sticky, w.pause); line.w += (m.w * w.scale - w.w) * size
    }

    private fun card(parts: List<String>, tone: Tone, style: BubbleStyle, look: Look, pack: String?, pageWidth: Int): LetterPlan? {
        val book = book(pack); val marked = tone.emphasis.map(::polish); var name = parts.indexOfFirst { it in marked }; if (name < 0) name = if (parts.size > 2) 1 else 0
        val rows = style.area; val tall = rows.half.size * rows.step; val wide = 2.0 * rows.half.max() * 0.94
        for (s in STEPS) {
            val placed = ArrayList<Row>(); val rises = ArrayList<Double>(); val drops = ArrayList<Double>(); var y = 0.0; var fits = true
            for ((i, text) in parts.filter { it.isNotEmpty() }.withIndex()) {
                val id = if (i == name) book["honor"]!! else look.face; val face = faces[id]!!
                val size = style.size * (if (i == name) 1.45 else if (i < name) 0.92 else 0.78) * face.scale * s
                if (size < pageWidth * SMALLEST * face.scale * 0.9) return null
                val space = measure("\u00a0", id).w * face.gap; val words = text.split(" ").mapIndexed { n, it -> val m = measure(it, id); Word(it, n, false, 1.0, m.w, m.up, m.down, false, 0.0) }
                val all = across(words, space) * size
                val cut = if (all <= wide) listOf(intArrayOf(0, words.size)) else breakInto(words, space, size, 2, doubleArrayOf(wide, wide))?.second
                if (cut == null) { fits = false; break }
                for ((a, b) in cut) {
                    val own = words.subList(a, b).toMutableList()
                    val up = own.maxOf { it.up } * size; val down = own.maxOf { it.down } * size
                    if (placed.isNotEmpty()) y += up + style.size * s * 0.14
                    placed.add(Row(own, across(own, space) * size, size, id, y, space)); rises.add(up); drops.add(down); y += down
                }
            }
            if (!fits) continue
            val rise = rises[0]; if (y + rise > tall) continue
            val first = rows.cy - (y + rise) / 2 + rise; for (l in placed) l.y += first
            if (placed.indices.all { placed[it].w <= 2 * half(rows, placed[it].y - rises[it], placed[it].y + drops[it] - 0.01) + 2 * EASE_IN * placed[it].size }) return dress(placed, style, look, placed[0].size, tone.recipe)
        }
        return null
    }

    /** كلمات السطر على خط واحد مستقيم، كلٌّ في مكانها: تقريب الخط بين كلمتين عبر المسافة يختلف بين المحركين. */
    private fun settle(line: Row, cx: Double, heavy: String, turn: IntArray): List<LetterPlan.Word> {
        var right = cx + line.w / 2
        // قصّتا الخط الواحد تتناوبان على الكلمات (`cutOf` في lettering.js)
        fun cut(face: String) = faces[face]!!.cut?.let { if (turn[0]++ % 2 == 1) it else face } ?: face
        return line.words.map { word -> val w = word.w * line.size; val x = right - w / 2; right -= w + line.space * line.size; LetterPlan.Word(word.text, cut(if (word.heavy) heavy else line.face), x, line.y, line.size * word.scale, w, word.heavy) }
    }

    private fun dress(rows: List<Row>, style: BubbleStyle, look: Look, size: Double, recipe: Recipe?): LetterPlan {
        val box = doubleArrayOf(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY); val cx = style.area.cx.toDouble()
        val turn = intArrayOf(0)
        val lines = rows.map { r ->
            val rise = r.words.maxOf { it.up } * r.size; val drop = r.words.maxOf { it.down } * r.size
            box[0] = min(box[0], cx - r.w / 2); box[2] = max(box[2], cx + r.w / 2); box[1] = min(box[1], r.y - rise); box[3] = max(box[3], r.y + drop)
            LetterPlan.Line(r.words.joinToString(" ") { it.text }, cx, r.y, r.w, r.size, r.face, rise, drop, settle(r, cx, look.heavy, turn))
        }
        // اللون للرسام أولًا: حرف لوّنه الأصل يبقى بلونه، مهما كانت النبرة أو الوصفة
        val ground = style.stroke?.color ?: style.glow?.color ?: style.paper; val free = neutral(style.fill); var fill = style.fill; var gradient: LetterPlan.Gradient? = null
        if (free && look.aged && !light(fill)) fill = 0x2b1b10
        if (free && look.dim && !light(fill)) fill = 0x4d4d4d
        if (style.fade != null) gradient = LetterPlan.Gradient(style.fade.first, style.fade.second, true)
        else if (free && recipe != null && recipe.ink.isNotEmpty()) { val c = recipe.ink.map { LetterStyleProbe.readable(it, ground) }; if (c.size > 1) gradient = LetterPlan.Gradient(c[0], c[1], recipe.down) else fill = c[0] }
        else if (free && look.gradient && style.glow == null) gradient = if (light(style.fill)) LetterPlan.Gradient(0xff5a4d, 0xb3121a, false) else LetterPlan.Gradient(0xd80a12, 0x1c0204, false)
        // البرق نور: على ورق فاتح خيط باهت يعبر الحروف، فيصير توهجًا بلونه. وعلى السواد صاعقة
        val shines = { f: Recipe.Fx -> f.k == "glow" || (f.k == "lightning" && light(ground)) }; val halo = recipe?.fx?.firstOrNull(shines)
        return LetterPlan(size, fill, gradient,
            style.stroke?.let { LetterPlan.Edge(it.color, it.width * size * 2) },
            style.glow?.let { LetterPlan.Edge(it.color, it.width * size * 2) } ?: halo?.let { LetterPlan.Edge(it.color ?: recipe.ink.firstOrNull() ?: 0xffffff, (0.09 + 0.18 * it.amt) * size * 2, 0.55) } ?: if (look.haze && !light(fill)) LetterPlan.Edge(0, 0.30 * size * 2, 0.07, 0.10 * size) else null,
            if (look.shadow && light(fill)) LetterPlan.Shadow(0.05 * size, 0.35) else null,
            look.slant, style.rotate.toDouble() - (recipe?.rise ?: 0.0), cx, (box[1] + box[3]) / 2, box, lines, recipe?.takeIf { it.edge != "clean" || it.fx.any { f -> !shines(f) } }, ground,
            shake = style.shake?.let { LetterPlan.Shake(it.upright, min(0.17, it.reach.toDouble()) * size) } ?: if (look.shake > 0) LetterPlan.Shake(true, look.shake * size) else null)
    }

    companion object {
        private const val PULL = 1.12
        /** وحين لا أثقل في عائلة الصوت تكبر الكلمة أكثر قليلًا، ليُقرأ الشدّ قرارًا. */
        private const val SWELL = 1.2
        private const val HIT = 1.3
        private fun marks(parts: List<String>) = parts.flatMap { polish(it).split(Regex("\\s+")) }.filter { it.isNotEmpty() }.map(::bare).toSet()

        internal fun seedOf(text: String): Int { var h = -0x7ee3623b; for (c in text) h = (h xor c.code) * 0x01000193; return h }
        /** عدد مبذور في [-1, 1): حبر اللحظة النادرة نفسه كل مرة. */
        internal fun wobble(seed: Int, i: Int, k: Int): Double {
            val a = seed + i * 7919 + k * 104729 + 0x6d2b79f5
            var t = (a xor (a ushr 15)) * (1 or a); t = (t + (t xor (t ushr 7)) * (61 or t)) xor t
            return ((t xor (t ushr 14)).toLong() and 0xffffffffL) / 2147483648.0 - 1
        }
        /** أصغر حجم مريح على شاشة عرضها 360: 10.5 بكسل. ودونه لا يُنزل إلا لجملة لا تدخل أصلًا، وحتى 5. */
        private const val LEGIBLE = 0.0292
        private const val SMALLEST = 0.0138
        private val VOICES = listOf("inhuman", "lord", "memory", "thought", "playful", "system", "epic")
        private const val FULL = 0.92
        private val ROOMY = doubleArrayOf(1.5, 1.41, 1.32, 1.24, 1.16, 1.08)
        private val STAGED = doubleArrayOf(2.2, 1.9, 1.65, 1.45, 1.3, 1.15)
        private val LOUD = setOf("angry", "rage", "shout", "scream", "blood", "vow")
        /** أصوات لا تتغير بحزمة العمل: نظير `COMMON` في lettering.js. */
        private val COMMON = mapOf("roar" to listOf("roar"), "fear" to listOf("quake"), "hush" to listOf("harmattan", "markazi"), "page" to listOf("scheherazade", "mirza"), "screen" to listOf("plex", "estedad"), "cold" to listOf("kufam-heavy", "fustat"), "blood" to listOf("bleed"))
        private val SMALL_VOICE = setOf("whisper", "system", "title")
        /** فراغ الأمان حول المساحة (من هامش القياس نفسه): حرف أو حركة قد تدخله، ولا تتجاوزه إلى إطار الفقاعة. */
        private const val EASE_IN = 0.10
        private val STEPS: DoubleArray = (listOf(1.0, 0.94, 0.88, 0.82, 0.76, 0.70, 0.64, 0.58, 0.52, 0.46, 0.40, 0.34, 0.28) +
            // كما في lettering.js: لا قفزة من آخر درجة إلى أصغر حجم
            generateSequence(0.28 * 0.94) { it * 0.94 }.takeWhile { it > 0.01 } + 0.0).toDoubleArray()
        private val RIGID = setOf("system", "title", "whisper", "scream", "broken")
        /** نبرات يمد فيها الناس أصواتهم. */
        private val DRAWN = setOf("angry", "rage", "vow", "shout", "epic", "lord", "playful")
        private val INWARD = setOf("calm", "tender", "broken")
        private val SPEECH = Look("speech")
        private val PEAKS = mapOf("scream" to "slash", "shout" to "clash", "angry" to "clash", "rage" to "wrath", "vow" to "wrath", "menace" to "claw", "inhuman" to "claw", "lord" to "claw")
        private val PLAIN_FX = setOf("glow", "drip")
        private val VOICE = Regex("([a-z]+)=([a-z0-9-]*),(\\d{2,3}),(b?)")
        private val GROUPS = setOf("speech", "thought", "narration", "shout", "rage", "whisper", "fun", "dread")
        private val GROUP_OF = mapOf("fear" to "dread", "blood" to "rage", "page" to "narration", "screen" to "narration", "shout" to "shout", "scream" to "shout", "angry" to "rage", "rage" to "rage", "menace" to "rage", "tender" to "whisper", "broken" to "whisper", "whisper" to "whisper", "playful" to "fun",
            "inhuman" to "dread", "lord" to "dread", "epic" to "dread", "system" to "narration", "title" to "narration", "memory" to "thought", "vow" to "speech")
        private val ROLE_GROUP = mapOf("shout" to "shout", "whisper" to "whisper", "thought" to "thought", "narration" to "narration", "sign" to "narration")
        private val LOOKS = mapOf(
            "tender" to Look("speech"), "playful" to Look("playful"), "broken" to Look("hush", 1.02), "angry" to Look("roar", 1.1, 10.0, shake = 0.08), "rage" to Look("rage", 1.14, 8.0, gradient = true, shake = 0.13),
            "fear" to Look("fear", 1.02, shake = 0.05), "blood" to Look("blood", 1.14, gradient = true), "page" to Look("page", 1.08, aged = true), "screen" to Look("screen", 0.96),
            "vow" to Look("roar", 1.12, 6.0, gradient = true), "menace" to Look("cold", 1.02), "dark" to Look("roar", 1.12), "shout" to Look("shout", 1.14),
            "scream" to Look("scream", 1.42, 9.0, shake = 0.14), "whisper" to Look("hush", 0.92, dim = true), "inhuman" to Look("inhuman", 1.12),
            "system" to Look("system", shadow = true), "title" to Look("system"), "epic" to Look("epic", 1.08), "lord" to Look("lord", 1.3), "memory" to Look("memory", 1.08, haze = true),
        )
        private val ROLES = mapOf("shout" to LOOKS["shout"]!!, "whisper" to Look("speech"), "thought" to Look("thought", 1.24), "narration" to Look("speech"), "sign" to Look("speech"), "speech" to SPEECH)

        private val PAUSE = Regex("[،.؛:!؟…]$")
        private val STUCK = "في من إلى على عن مع يا لا لم لن ما أن إن أو ثم هل قد كي بل حتى كل أي غير بين هذا هذه ذلك تلك أيها أيتها سوف لكن إذا إلا".split(" ").toSet()
        private val HARAKAT = Regex("[\u064b-\u0652\u0670]")
        private val OPEN = Regex("^[«\"(\\[]+"); private val SHUT = Regex("[»\")\\],،.؛:!؟…]+$")
        internal fun bare(word: String) = word.replace(HARAKAT, "").replace(OPEN, "").replace(SHUT, "")
        internal fun sticky(word: String): Boolean { val w = bare(word); return !PAUSE.containsMatchIn(word) && (w in STUCK || (w.isNotEmpty() && w[0] in "وف" && w.substring(1) in STUCK)) }

        /** نظير `polish` في الويب: علامات عربية ملتصقة بما قبلها، ونقاط ثلاث حرف واحد، ولا كشيدة من خارجنا. */
        fun polish(text: String): String {
            var s = text.replace(Regex("[\u200e\u200f\u202a-\u202e\u2066-\u2069]"), "").replace(Regex("\u0640+"), "").replace(Regex("\\.{2,}|…+(?:\\s*…+)*"), "…")
            s = buildString { for (i in s.indices) append(if (s[i] == ',' && !((s.getOrNull(i - 1) ?: ' ') in '0'..'9' && (s.getOrNull(i + 1) ?: ' ') in '0'..'9')) '،' else s[i]) }
            return s.replace(';', '؛').replace('?', '؟').replace(Regex("!+؟+|؟+!+(?:؟*!*)*"), "؟!")
                .replace(Regex("[ \\t\\r\\f\u00a0]+([،؛؟!…:.»)\\]])"), "$1").replace(Regex("([«(\\[])[ \\t\\r\\f\u00a0]+"), "$1")
                .replace(Regex("[ \\t\\r\\f\u00a0]+"), " ").replace(Regex(" ?\\n ?"), "\n").trim()
        }

        private const val JOINS = "بتثجحخسشصضطظعغفقكلمنهيئـ"
        /** نظير `kashidaAt` في الويب: (موضع الإدخال، الدرجة) أو null. القواعد مشروحة هناك وفي دليل الخطّاط. */
        internal fun kashidaAt(word: String, shortest: Int = 4): Pair<Int, Int>? {
            val core = bare(word)
            if (core.length < shortest || PAUSE.containsMatchIn(word) || core.any { it !in '\u0621'..'\u064a' } || "الله" in core || "لله" in core) return null
            val letters = word.indices.filter { word[it] in '\u0621'..'\u064a' }
            var best: Pair<Int, Int>? = null
            for (k in 0 until letters.size - 1) {
                val a = word[letters[k]]; val b = word[letters[k + 1]]
                if (a !in JOINS || b == 'ء' || (a == 'ل' && b in "اأإآ")) continue
                if (k < 2 && core.startsWith("ال")) continue
                val last = k == letters.size - 2; var score = if (last) 3 else 0
                if (a in "سشصض") score += 4
                if (last && b in "ةردين") score += 2
                if (b in "مهجحخعغ" && !last) score -= 2
                if (k == 0) score -= 3
                if (best == null || score > best.second) { var at = letters[k] + 1; while (at < word.length && HARAKAT.matches(word[at].toString())) at++; best = at to score }
            }
            return best?.takeIf { it.second >= 3 }
        }

        private fun ch(c: Int, k: Int) = (c shr (16 - 8 * k)) and 255
        private fun light(c: Int) = 0.299 * ch(c, 0) + 0.587 * ch(c, 1) + 0.114 * ch(c, 2) > 140
        private fun neutral(c: Int) = (0..2).maxOf { ch(c, it) } - (0..2).minOf { ch(c, it) } <= 38
    }
}
