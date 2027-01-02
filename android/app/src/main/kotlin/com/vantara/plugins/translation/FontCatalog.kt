package com.vantara.plugins.translation

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import org.json.JSONObject
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.tan

/** أسلوب منطقة بإحداثيات الصورة التي تُرسم فيها: من الأصل ([style])، ونبرة المشهد، وحزمة العمل. */
class Letters(val style: BubbleStyle, val tone: Tone, val pack: String?, val pageWidth: Int)

/** ما يصل مع نداء الرسم: الحزمة للصفحة، وأسلوب كل منطقة كما خرج من المرحلة السريعة، ونبرتها. */
class Lettering(val pack: String? = null, val styles: Map<String, BubbleStyle> = emptyMap(), val tones: Map<String, Tone> = emptyMap())

/**
 * حزم الخطوط المرفقة (`manifest.json` من tools/translation/fonts) ورسمها. الوجوه تُفتح عند أول حاجة، والأسماء من الملف
 * المرفق وحده: لا شبكة، ولا مسار يأتي من نموذج أو من JS (حزمة مجهولة = الافتراضية).
 */
class FontCatalog(private val assets: AssetManager) {
    private val manifest = JSONObject(assets.open("fonts/translation-v2/manifest.json").use { it.readBytes().toString(Charsets.UTF_8) })
    private val typefaces = HashMap<String, Typeface>()
    private val widths = HashMap<String, Typesetter.Extent>()
    private val ink = android.graphics.Rect()
    // LINEAR_TEXT: عرض الحرف لا يُقرَّب إلى بكسلات الحجم، فالأسطر هي نفسها عند كل حجم وفي الطبقة
    // وأندرويد يرجع العرض ببكسل صحيح: بمسطرة 1000 يصير الفرق عن الطبقة عُشر جزء من مئة، لا درجة حجم كاملة
    private val ruler = Paint(FLAGS).apply { textSize = 1000f }

    val faces: Map<String, Face> = readFaces(manifest.getJSONObject("faces"))
    val packs: Map<String, Map<String, String>> = readPacks(manifest.getJSONObject("packs"))
    private val setter = Typesetter(faces, packs, manifest.getString("fallback")) { word, face -> width(word, face) }

    fun typeface(face: String): Typeface = typefaces.getOrPut(face) { require(face in faces); Typeface.createFromAsset(assets, "fonts/translation-v2/$face.ttf") }

    @Synchronized
    private fun width(word: String, face: String): Typesetter.Extent {
        val key = "$face|$word"; widths[key]?.let { return it }
        if (widths.size > 4000) widths.clear()
        ruler.typeface = typeface(face)
        ruler.getTextBounds(word, 0, word.length, ink)
        return Typesetter.Extent(ruler.measureText(word) / 1000.0, max(0, -ink.top) / 1000.0, max(0, ink.bottom) / 1000.0).also { widths[key] = it }
    }

    /** null = لا يدخل بحجم يُقرأ: لا مسح ولا رسم، تبقى المنطقة على أصلها. */
    fun fit(letters: Letters, arabic: String): TextLayout? {
        val p = setter.fit(letters.style, arabic, letters.tone, letters.pack, letters.pageWidth) ?: return null
        val skew = kotlin.math.abs(tan(Math.toRadians(p.slant))); val turn = kotlin.math.abs(kotlin.math.sin(Math.toRadians(p.rotate)))
        val w = p.box[2] - p.box[0]; val h = p.box[3] - p.box[1]
        // ما يُسمح بتغييره حول النص: الميل والدوران والتوهج، والباقي من هامش نصف الحجم عند المستدعي
        val x = maxOf(0.0, (p.glow?.width ?: 0.0) / 2 - p.size / 2) + h / 2 * skew + h / 2 * turn; val y = maxOf(0.0, (p.glow?.width ?: 0.0) / 2 - p.size / 2) + w / 2 * turn
        return TextLayout(p.size.toFloat(), p.lines.map { it.text }, p.lines.map { floatArrayOf(it.x.toFloat(), it.y.toFloat()) },
            Box(floor(p.box[0] - x).toInt(), floor(p.box[1] - y).toInt(), ceil(p.box[2] + x).toInt(), ceil(p.box[3] + y).toInt()),
            p.lines.map { Box((it.x - it.width / 2).toInt(), (it.y - it.rise).toInt(), (it.x + it.width / 2).toInt(), (it.y + it.drop * 0.5).toInt()) }, p, letters.style)
    }

    /** نظير `letterSvg` في الويب بالترتيب نفسه: توهج، ظل، حدّ، حرف. [light] يخالف لون الخطة إن كان سيختفي في خلفيته. */
    fun draw(canvas: Canvas, layout: TextLayout, light: Boolean) {
        val p = layout.plan ?: return
        val kept = isLight(p.fill) == light
        val fill = if (kept) p.fill else if (light) LetterStyleProbe.WHITE else LetterStyleProbe.BLACK
        val art = if (kept && p.recipe != null) pressed(layout) else null
        canvas.save(); turn(canvas, p)
        val ink = Paint(FLAGS).apply { color = solid(fill) }
        if (kept) p.gradient?.let { g -> val end = 0.9; ink.shader = if (g.down) LinearGradient(0f, p.box[1].toFloat(), 0f, (p.box[1] + (p.box[3] - p.box[1]) * end).toFloat(), solid(g.from), solid(g.to), Shader.TileMode.CLAMP)
            else LinearGradient(p.box[2].toFloat(), 0f, (p.box[2] + (p.box[0] - p.box[2]) * end).toFloat(), 0f, solid(g.from), solid(g.to), Shader.TileMode.CLAMP) }
        if (kept) p.glow?.let { g -> for ((k, o) in GLOW) veil(canvas, layout, o * g.strength, 0.0, g.dy, edge(g.color, g.width * k)) }
        if (kept) p.shadow?.let { s -> veil(canvas, layout, s.opacity, 0.0, s.dy, Paint(FLAGS).apply { color = solid(0) }) }
        if (kept) p.stroke?.let { text(canvas, p, edge(it.color, it.width)) }
        if (kept && art == null) p.shake?.let { s -> for ((k, o) in SHAKE) for (side in SIDES) { val d = side * k * s.reach; veil(canvas, layout, o, if (s.upright) 0.0 else d, if (s.upright) d else 0.0, ink) } }
        if (art == null) text(canvas, p, ink)
        canvas.restore()
        if (art != null) { canvas.drawBitmap(art.image, null, RectF(art.x, art.y, art.x + art.width, art.y + art.height), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)) }
    }

    private fun turn(canvas: Canvas, p: LetterPlan) {
        if (p.rotate != 0.0) canvas.rotate(p.rotate.toFloat(), p.cx.toFloat(), p.cy.toFloat())
        if (p.slant != 0.0) { canvas.translate(p.cx.toFloat(), p.cy.toFloat()); canvas.skew(-tan(Math.toRadians(p.slant)).toFloat(), 0f); canvas.translate(-p.cx.toFloat(), -p.cy.toFloat()) }
    }

    /** حبر اللحظة النادرة صورةً شفافة بوحدات الصفحة: يرسمها الأصلي مرة، وتضعها الطبقة والصورة النهائية كما هي. */
    class Art(val image: Bitmap, val x: Float, val y: Float, val width: Float, val height: Float)
    private var last: Pair<LetterPlan, Art?>? = null

    /** null = الأثر أضر بالقراءة فسقط، ويبقى النص بلونه وحجمه. */
    @Synchronized
    fun pressed(layout: TextLayout): Art? {
        val p = layout.plan ?: return null; val recipe = p.recipe ?: return null
        last?.let { if (it.first === p) return it.second }
        // هامش لما ينزل ويصعد ويتناثر، ورسم مضاعف ثم تصغير: حافة ناعمة بلا سنّ
        val em = p.lines.maxOf { l -> l.words.maxOf { it.size } }; val x0 = floor(layout.bounds.x1 - em * 1.1).toInt(); val y0 = floor(layout.bounds.y1 - em * 1.1).toInt()
        val pw = ceil(layout.bounds.x2 + em * 1.1).toInt() - x0; val ph = ceil(layout.bounds.y2 + em * 1.7).toInt() - y0
        val k = min(2.0, kotlin.math.sqrt(MAX_ART / (pw.toDouble() * ph))); val w = ceil(pw * k).toInt(); val h = ceil(ph * k).toInt()
        val plate = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val c = Canvas(plate); c.scale(k.toFloat(), k.toFloat()); c.translate(-x0.toFloat(), -y0.toFloat()); turn(c, p); text(c, p, Paint(FLAGS).apply { color = solid(0) })
        val px = IntArray(w * h); plate.getPixels(px, 0, w, 0, 0, w, h); val mask = FloatArray(w * h) { (px[it] ushr 24) / 255f }
        val from = p.gradient?.from ?: p.fill; val to = p.gradient?.to ?: p.fill; val box = DoubleArray(4) { (p.box[it] - (if (it % 2 == 0) x0 else y0)) * k }
        val done = InkPress(w, h, mask, em * k, DoubleArray(p.lines.size) { (p.lines[it].y - y0) * k }, Typesetter.seedOf(p.lines.joinToString(" ") { it.text }), field(layout.style, x0, y0, k, w, h), p.lines.flatMap { l -> l.words.filter { it.hit }.map { doubleArrayOf((it.x - it.width / 2 - x0) * k, (it.x + it.width / 2 - x0) * k, (it.y - y0) * k) } }).press(recipe, from, to, p.gradient?.down == true, p.paper, box)
        val art = done?.let { plate.setPixels(it.argb, 0, w, 0, 0, w, h); Art(if (k > 1.01) Bitmap.createScaledBitmap(plate, pw, ph, true) else plate, x0.toFloat(), y0.toFloat(), pw.toFloat(), ph.toFloat()) }
        last = p to art; return art
    }

    /** منطقة النص في لوح الرسم: ورق الفقاعة، أو مكان الأصل فوق الرسم. لا حبر خارجها. */
    private fun field(style: BubbleStyle?, x0: Int, y0: Int, k: Double, w: Int, h: Int): BooleanArray? {
        if (style == null) return null
        val a = style.area; val slack = style.size * 0.20; val out = BooleanArray(w * h); val spare = (slack / a.step).toInt()
        for (y in 0 until h) { val row = floor((y0 + y / k - a.top) / a.step).toInt(); if (row < -spare || row >= a.half.size + spare) continue
            val half = a.half[row.coerceIn(0, a.half.size - 1)] + slack; val from = ((a.cx - half - x0) * k).toInt().coerceIn(0, w); val to = ((a.cx + half - x0) * k).toInt().coerceIn(0, w); java.util.Arrays.fill(out, y * w + from, y * w + to, true) }
        return out
    }

    /** طبقة شفافة واحدة: وصلات العربي المتراكبة لا تغمق داخلها. */
    private fun veil(canvas: Canvas, l: TextLayout, opacity: Double, dx: Double, dy: Double, paint: Paint) {
        val pad = l.size * 1.2f
        canvas.saveLayerAlpha(l.bounds.x1 - pad, l.bounds.y1 - pad, l.bounds.x2 + pad, l.bounds.y2 + pad, Math.round(opacity * 255).toInt())
        canvas.translate(dx.toFloat(), dy.toFloat()); text(canvas, l.plan!!, paint); canvas.restore()
    }

    /** علامة اتجاه في أول كل قطعة: ما يبدأ برقم أو لاتيني يبقى عربي الاتجاه. */
    private fun text(canvas: Canvas, p: LetterPlan, paint: Paint) {
        paint.textAlign = Paint.Align.CENTER
        for (line in p.lines) for (w in line.words) { paint.typeface = typeface(w.face); paint.textSize = w.size.toFloat(); canvas.drawText("\u200f" + w.text, w.x.toFloat(), w.y.toFloat(), paint) }
    }

    private fun edge(color: Int, width: Double) = Paint(FLAGS).apply { this.color = solid(color); style = Paint.Style.STROKE; strokeWidth = width.toFloat(); strokeJoin = Paint.Join.ROUND }

    companion object {
        private const val FLAGS = Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG
        private const val MAX_ART = 2_200_000.0
        /** نسخ الاهتزاز كما في `SHAKE` من lettering.js. */
        private val SHAKE = listOf(1.0 to 0.07, 0.7 to 0.11, 0.4 to 0.17); private val SIDES = doubleArrayOf(-1.0, 1.0)
        private val GLOW = listOf(1.0 to 0.05, 0.88 to 0.08, 0.76 to 0.12, 0.64 to 0.17, 0.52 to 0.24, 0.4 to 0.33, 0.28 to 0.45, 0.16 to 0.6)
        internal fun readFaces(all: JSONObject): Map<String, Face> {
            val out = HashMap<String, Face>()
            for (id in all.keys()) { val f = all.getJSONObject(id); out[id] = Face(id, f.getDouble("scale"), f.getDouble("asc"), f.getDouble("desc"), f.getDouble("lead"), f.getDouble("tatweel"), f.getDouble("gap"), f.optString("bold", id), f.optString("cut").ifEmpty { null }) }
            return out
        }
        internal fun readPacks(all: JSONObject): Map<String, Map<String, String>> {
            val out = HashMap<String, Map<String, String>>()
            for (id in all.keys()) { val p = all.getJSONObject(id); val one = HashMap<String, String>(); for (k in p.keys()) one[k] = p.getString(k); out[id] = one }
            return out
        }
        private fun solid(c: Int) = c or (0xff shl 24)
        fun isLight(c: Int) = 0.299 * ((c shr 16) and 255) + 0.587 * ((c shr 8) and 255) + 0.114 * (c and 255) > 140
    }
}
