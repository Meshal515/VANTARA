package com.vantara.anime.player

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * عدّة واجهة المشغّل: ألوان قسم الأنمي نفسها في الواجهة (anime.css)، أيقونات
 * خطّية مرسومة (لا صور)، وأوراق سفلية بتصميم VANTARA بدل نوافذ أندرويد.
 */
object Tone {
    var BG = 0xFF05070D.toInt(); private set
    var SURFACE = 0xFF0D111B.toInt(); private set
    var SURFACE_2 = 0xFF131826.toInt(); private set
    var SURFACE_3 = 0xFF1B2233.toInt(); private set
    var LINE = 0x1FA0BEFF; private set
    var TEXT = 0xFFF3F6FC.toInt(); private set
    var TEXT_2 = 0xFFB4BDD0.toInt(); private set
    var TEXT_3 = 0xFF7D879D.toInt(); private set
    var TEXT_4 = 0xFF4E576B.toInt(); private set
    var ACCENT = 0xFF3B82F6.toInt(); private set
    var ACCENT_TEXT = 0xFF8FB8FF.toInt(); private set
    var ACCENT_SOFT = 0x293B82F6; private set
    /** حدّ العنصر المختار (الحلقة الحالية، السيرفر المختار). */
    var ACCENT_LINE = 0x6B3B82F6; private set
    /** نص وأيقونة فوق زر بلون القسم: أبيض على الغامق وأسود على الفاتح (WCAG 4.5:1، نفس onAccent في الويب). */
    var ON_ACCENT = 0xFFFFFFFF.toInt(); private set
    const val OK = 0xFF34D399.toInt()
    const val WARN = 0xFFFBBF24.toInt()
    const val BAD = 0xFFF87171.toInt()
    const val SCRIM = 0xB3000000.toInt()

    /** لون القسم: نفس المشغّل بنفس تصميمه، والسينما بالأحمر الدموي (cinema.css). */
    fun use(section: String, accent: String? = null) {
        if (section == "cinema") {
            BG = 0xFF0A0707.toInt(); SURFACE = 0xFF141010.toInt(); SURFACE_2 = 0xFF1B1515.toInt(); SURFACE_3 = 0xFF251C1C.toInt()
            LINE = 0x1FFFC8C8; TEXT = 0xFFF7F2F2.toInt(); TEXT_2 = 0xFFCBBDBD.toInt(); TEXT_3 = 0xFF978787.toInt(); TEXT_4 = 0xFF5E5252.toInt()
            ACCENT = 0xFFC1121F.toInt(); ACCENT_TEXT = 0xFFF26B6B.toInt(); ACCENT_SOFT = 0x29C1121F; ACCENT_LINE = 0x73C1121F; ON_ACCENT = onAccent(ACCENT)
        } else {
            BG = 0xFF05070D.toInt(); SURFACE = 0xFF0D111B.toInt(); SURFACE_2 = 0xFF131826.toInt(); SURFACE_3 = 0xFF1B2233.toInt()
            LINE = 0x1FA0BEFF; TEXT = 0xFFF3F6FC.toInt(); TEXT_2 = 0xFFB4BDD0.toInt(); TEXT_3 = 0xFF7D879D.toInt(); TEXT_4 = 0xFF4E576B.toInt()
            ACCENT = 0xFF3B82F6.toInt(); ACCENT_TEXT = 0xFF8FB8FF.toInt(); ACCENT_SOFT = 0x293B82F6; ACCENT_LINE = 0x6B3B82F6; ON_ACCENT = onAccent(ACCENT)
        }
        // لون الواجهة (الويب يمرّره دائمًا: المختار أو البنفسجي الأساسي، ومع التوحيد لون الموحد) يغلب المصمّم،
        // والأسطح تأخذ لمسة منه بنسب paletteVars في appearance.js نفسها: المشغّل «نوع من اللون» لا أحمر ثابت
        val rgb = accent?.removePrefix("#")?.toIntOrNull(16) ?: return
        ACCENT = (0xFF shl 24) or rgb
        val r = (rgb shr 16) and 0xFF; val g = (rgb shr 8) and 0xFF; val b = rgb and 0xFF
        fun lift(c: Int) = c + ((255 - c) * 38) / 100
        ACCENT_TEXT = (0xFF shl 24) or (lift(r) shl 16) or (lift(g) shl 8) or lift(b)
        ACCENT_SOFT = (0x29 shl 24) or rgb
        ACCENT_LINE = (0x6B shl 24) or rgb
        ON_ACCENT = onAccent(ACCENT)
        BG = mix(rgb, 4, 0x050508); SURFACE = mix(rgb, 6, 0x0C0C11); SURFACE_2 = mix(rgb, 7, 0x131319); SURFACE_3 = mix(rgb, 8, 0x1B1B23)
        LINE = (0x1F shl 24) or (mix(rgb, 30, 0xFFFFFF) and 0x00FFFFFF)
        TEXT = 0xFFF3F3F6.toInt(); TEXT_2 = mix(rgb, 6, 0xBAB8C4); TEXT_3 = mix(rgb, 6, 0x87849A); TEXT_4 = mix(rgb, 6, 0x56536A)
    }

    private fun luminance(c: Int): Double {
        fun ch(v: Int): Double { val x = v / 255.0; return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4) }
        return 0.2126 * ch((c shr 16) and 0xFF) + 0.7152 * ch((c shr 8) and 0xFF) + 0.0722 * ch(c and 0xFF)
    }
    private fun contrast(a: Int, b: Int): Double { val x = luminance(a); val y = luminance(b); return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05) }
    /** لون النص فوق [bg]: أبيض إن قرأ بوضوح، وإلا أسود. */
    fun onAccent(bg: Int): Int = if (contrast(bg, 0xFFFFFFFF.toInt()) >= 4.5) 0xFFFFFFFF.toInt() else if (contrast(bg, 0xFF0B0B0F.toInt()) >= 4.5) 0xFF0B0B0F.toInt() else 0xFF000000.toInt()

    /** color-mix(in srgb, accent p%, base): نفس خلط الويب، معتمًا. */
    private fun mix(accent: Int, p: Int, base: Int): Int {
        fun ch(a: Int, b: Int) = (a * p + b * (100 - p)) / 100
        val r = ch((accent shr 16) and 0xFF, (base shr 16) and 0xFF)
        val g = ch((accent shr 8) and 0xFF, (base shr 8) and 0xFF)
        val bl = ch(accent and 0xFF, base and 0xFF)
        return (0xFF shl 24) or (r shl 16) or (g shl 8) or bl
    }

    /** اللون نفسه بشفافية أخرى (0..255). */
    fun alpha(color: Int, a: Int) = (color and 0x00FFFFFF) or (a shl 24)
}

fun Context.dp(v: Number): Int = (v.toFloat() * resources.displayMetrics.density + 0.5f).toInt()
fun View.dp(v: Number): Int = context.dp(v)

fun rounded(color: Int, radius: Float, stroke: Int = 0, strokeColor: Int = 0) = GradientDrawable().apply {
    cornerRadius = radius
    setColor(color)
    if (stroke > 0) setStroke(stroke, strokeColor)
}

/** خلفية قابلة للضغط بموجة خفيفة. */
fun pressable(color: Int, radius: Float, stroke: Int = 0, strokeColor: Int = 0): Drawable =
    RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), rounded(color, radius, stroke, strokeColor), rounded(Color.WHITE, radius))

fun Context.label(text: String, sp: Float, color: Int = Tone.TEXT, bold: Boolean = false): TextView = TextView(this).apply {
    this.text = text
    setTextColor(color)
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    if (bold) typeface = Typeface.DEFAULT_BOLD
    includeFontPadding = false
    // المحاذاة باتجاه الواجهة (يمين في العربية) حتى لنص لاتيني مثل «HGC» أو اسم الأنمي
    textAlignment = View.TEXT_ALIGNMENT_VIEW_START
}

/**
 * أيقونات خطّية على شبكة 24×24 مثل أيقونات الواجهة (icons.js): خط 1.8،
 * أطراف دائرية. مرسومة بالكود، فتتلوّن وتتحجّم بلا ملفات.
 */
class Glyph(private val kind: Kind, private var color: Int = Color.WHITE, private val sizePx: Int = 0) : Drawable() {
    enum class Kind {
        BACK, PLAY, PAUSE, REWIND10, FORWARD10, CAMERA, MORE, EPISODES, SERVERS, QUALITY, SUBTITLES,
        SPEED, FIT, FILL, NEXT, CHECK, CLOSE, VOLUME, BRIGHTNESS, SHARE, SAVE, SEND, LOCK, UNLOCK, RETRY, SPARK, AUDIO,
    }

    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.DEFAULT_BOLD
    }

    private companion object {
        val seekRewind by lazy { SeekArrows.path(SeekArrows.REWIND) }
        val seekForward by lazy { SeekArrows.path(SeekArrows.FORWARD) }
    }

    fun tint(c: Int) {
        color = c
        invalidateSelf()
    }

    override fun getIntrinsicWidth() = sizePx.takeIf { it > 0 } ?: -1
    override fun getIntrinsicHeight() = sizePx.takeIf { it > 0 } ?: -1

    override fun draw(canvas: Canvas) {
        val b = bounds
        val s = minOf(b.width(), b.height()) / 24f
        canvas.save()
        canvas.translate(b.left + (b.width() - 24 * s) / 2, b.top + (b.height() - 24 * s) / 2)
        canvas.scale(s, s)
        stroke.color = color
        stroke.strokeWidth = 1.8f
        fill.color = color
        text.color = color
        val p = Path()
        when (kind) {
            // الرجوع في واجهة عربية يشير لليمين
            Kind.BACK -> { p.moveTo(5f, 12f); p.lineTo(19f, 12f); p.moveTo(13f, 6f); p.lineTo(19f, 12f); p.lineTo(13f, 18f); canvas.drawPath(p, stroke) }
            Kind.PLAY -> { p.moveTo(8f, 5.5f); p.lineTo(19f, 12f); p.lineTo(8f, 18.5f); p.close(); canvas.drawPath(p, fill) }
            Kind.PAUSE -> { canvas.drawRoundRect(RectF(6.5f, 5f, 10f, 19f), 1.2f, 1.2f, fill); canvas.drawRoundRect(RectF(14f, 5f, 17.5f, 19f), 1.2f, 1.2f, fill) }
            // رسمة الهوية «ب» معكوسة بطلب المالك (SeekArrows)، والرقم داخل الحلقة
            Kind.REWIND10, Kind.FORWARD10 -> {
                val fwd = kind == Kind.FORWARD10
                canvas.drawPath(if (fwd) seekForward else seekRewind, fill)
                text.textSize = 6.6f
                canvas.drawText("10", if (fwd) SeekArrows.FORWARD_RING_X else SeekArrows.REWIND_RING_X, 15.4f, text)
            }
            Kind.CAMERA -> {
                canvas.drawRoundRect(RectF(2.5f, 6.5f, 15.5f, 17.5f), 2.5f, 2.5f, stroke)
                p.moveTo(15.5f, 10.5f); p.lineTo(21.5f, 7f); p.lineTo(21.5f, 17f); p.lineTo(15.5f, 13.5f)
                canvas.drawPath(p, stroke)
                canvas.drawCircle(6.5f, 10.5f, 1.2f, fill)
            }
            Kind.MORE -> { for (y in listOf(5f, 12f, 19f)) canvas.drawCircle(12f, y, 1.7f, fill) }
            Kind.EPISODES -> {
                canvas.drawRoundRect(RectF(3f, 4f, 21f, 15f), 2.5f, 2.5f, stroke)
                p.moveTo(10.5f, 7.5f); p.lineTo(14.5f, 9.5f); p.lineTo(10.5f, 11.5f); p.close(); canvas.drawPath(p, fill)
                canvas.drawLine(5f, 19f, 19f, 19f, stroke)
            }
            Kind.SERVERS -> {
                canvas.drawRoundRect(RectF(3.5f, 4f, 20.5f, 10.5f), 2f, 2f, stroke)
                canvas.drawRoundRect(RectF(3.5f, 13.5f, 20.5f, 20f), 2f, 2f, stroke)
                canvas.drawCircle(7.5f, 7.25f, 1.1f, fill); canvas.drawCircle(7.5f, 16.75f, 1.1f, fill)
                canvas.drawLine(12f, 7.25f, 17f, 7.25f, stroke); canvas.drawLine(12f, 16.75f, 17f, 16.75f, stroke)
            }
            Kind.QUALITY -> {
                canvas.drawRoundRect(RectF(2.5f, 5.5f, 21.5f, 18.5f), 3f, 3f, stroke)
                text.textSize = 7.8f
                canvas.drawText("HD", 12f, 14.8f, text)
            }
            Kind.SUBTITLES -> {
                canvas.drawRoundRect(RectF(2.5f, 5f, 21.5f, 19f), 3f, 3f, stroke)
                canvas.drawLine(6f, 11.5f, 11f, 11.5f, stroke); canvas.drawLine(13.5f, 11.5f, 18f, 11.5f, stroke)
                canvas.drawLine(6f, 15f, 14f, 15f, stroke); canvas.drawLine(16.5f, 15f, 18f, 15f, stroke)
            }
            Kind.AUDIO -> {
                // موجة صوت: أعمدة متفاوتة الطول
                val bars = floatArrayOf(4f, 9f, 14f, 9f, 5f, 11f, 4f)
                for ((i, h) in bars.withIndex()) { val x = 3f + i * 3f; canvas.drawLine(x, 12f - h / 2f, x, 12f + h / 2f, stroke) }
            }
            Kind.SPEED -> {
                canvas.drawArc(RectF(3f, 5f, 21f, 23f), 180f, 180f, false, stroke)
                canvas.drawLine(12f, 14f, 16.5f, 9f, stroke)
                canvas.drawCircle(12f, 14f, 1.6f, fill)
                canvas.drawLine(3f, 14f, 3f, 18f, stroke); canvas.drawLine(21f, 14f, 21f, 18f, stroke)
            }
            Kind.FIT -> {
                // أسهم للداخل: «ملاءمة»
                canvas.drawRoundRect(RectF(2.5f, 5f, 21.5f, 19f), 2.5f, 2.5f, stroke)
                canvas.drawRoundRect(RectF(7.5f, 9f, 16.5f, 15f), 1.5f, 1.5f, stroke)
            }
            Kind.FILL -> {
                // زوايا للخارج: «ملء»
                p.moveTo(3f, 9f); p.lineTo(3f, 5f); p.lineTo(7f, 5f)
                p.moveTo(17f, 5f); p.lineTo(21f, 5f); p.lineTo(21f, 9f)
                p.moveTo(21f, 15f); p.lineTo(21f, 19f); p.lineTo(17f, 19f)
                p.moveTo(7f, 19f); p.lineTo(3f, 19f); p.lineTo(3f, 15f)
                canvas.drawPath(p, stroke)
            }
            Kind.NEXT -> {
                p.moveTo(5f, 5.5f); p.lineTo(15f, 12f); p.lineTo(5f, 18.5f); p.close(); canvas.drawPath(p, fill)
                canvas.drawRoundRect(RectF(16.5f, 5.5f, 19f, 18.5f), 1f, 1f, fill)
            }
            Kind.CHECK -> { p.moveTo(5f, 12.5f); p.lineTo(10f, 17.5f); p.lineTo(19f, 7f); canvas.drawPath(p, stroke) }
            Kind.CLOSE -> { canvas.drawLine(6f, 6f, 18f, 18f, stroke); canvas.drawLine(18f, 6f, 6f, 18f, stroke) }
            Kind.VOLUME -> {
                p.moveTo(3.5f, 9.5f); p.lineTo(7f, 9.5f); p.lineTo(11.5f, 5.5f); p.lineTo(11.5f, 18.5f); p.lineTo(7f, 14.5f); p.lineTo(3.5f, 14.5f); p.close()
                canvas.drawPath(p, stroke)
                canvas.drawArc(RectF(10f, 8f, 18f, 16f), -50f, 100f, false, stroke)
                canvas.drawArc(RectF(9f, 4.5f, 22f, 19.5f), -50f, 100f, false, stroke)
            }
            Kind.BRIGHTNESS -> {
                canvas.drawCircle(12f, 12f, 4f, stroke)
                for (i in 0 until 8) {
                    val a = Math.toRadians(i * 45.0)
                    canvas.drawLine(12f + 7f * Math.cos(a).toFloat(), 12f + 7f * Math.sin(a).toFloat(), 12f + 9.5f * Math.cos(a).toFloat(), 12f + 9.5f * Math.sin(a).toFloat(), stroke)
                }
            }
            Kind.SHARE -> {
                canvas.drawCircle(18f, 5.5f, 2.5f, stroke); canvas.drawCircle(6f, 12f, 2.5f, stroke); canvas.drawCircle(18f, 18.5f, 2.5f, stroke)
                canvas.drawLine(8.2f, 10.8f, 15.8f, 6.8f, stroke); canvas.drawLine(8.2f, 13.2f, 15.8f, 17.2f, stroke)
            }
            Kind.SAVE -> {
                canvas.drawLine(12f, 3.5f, 12f, 15f, stroke)
                p.moveTo(7f, 10.5f); p.lineTo(12f, 15.5f); p.lineTo(17f, 10.5f)
                p.moveTo(4f, 15.5f); p.lineTo(4f, 19.5f); p.lineTo(20f, 19.5f); p.lineTo(20f, 15.5f)
                canvas.drawPath(p, stroke)
            }
            Kind.SEND -> {
                p.moveTo(21f, 3f); p.lineTo(3f, 10.5f); p.lineTo(10.5f, 13.5f); p.lineTo(13.5f, 21f); p.close()
                p.moveTo(21f, 3f); p.lineTo(10.5f, 13.5f)
                canvas.drawPath(p, stroke)
            }
            Kind.LOCK, Kind.UNLOCK -> {
                canvas.drawRoundRect(RectF(4.5f, 10.5f, 19.5f, 20.5f), 2.5f, 2.5f, stroke)
                if (kind == Kind.LOCK) canvas.drawArc(RectF(7.5f, 3.5f, 16.5f, 14.5f), 180f, 180f, false, stroke)
                else canvas.drawArc(RectF(7.5f, 3.5f, 16.5f, 14.5f), 180f, 150f, false, stroke)
                if (kind == Kind.LOCK) { canvas.drawLine(7.5f, 9f, 7.5f, 10.5f, stroke); canvas.drawLine(16.5f, 9f, 16.5f, 10.5f, stroke) }
                canvas.drawCircle(12f, 15.5f, 1.3f, fill)
            }
            Kind.RETRY -> {
                canvas.drawArc(RectF(4f, 4f, 20f, 20f), -80f, 300f, false, stroke)
                p.moveTo(12.5f, 1.8f); p.lineTo(15.2f, 4.2f); p.lineTo(12.4f, 6.6f)
                canvas.drawPath(p, stroke)
            }
            Kind.SPARK -> {
                p.moveTo(12f, 3f); p.lineTo(14f, 10f); p.lineTo(21f, 12f); p.lineTo(14f, 14f); p.lineTo(12f, 21f); p.lineTo(10f, 14f); p.lineTo(3f, 12f); p.lineTo(10f, 10f); p.close()
                canvas.drawPath(p, fill)
            }
        }
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) {
        stroke.alpha = alpha; fill.alpha = alpha; text.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        stroke.colorFilter = colorFilter; fill.colorFilter = colorFilter; text.colorFilter = colorFilter
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/** زر أيقونة دائري: هدف لمس 48dp مهما صغرت الأيقونة. */
fun Context.iconButton(kind: Glyph.Kind, iconDp: Int = 24, boxDp: Int = 48, bg: Int = 0, desc: String, onClick: () -> Unit): ImageView =
    ImageView(this).apply {
        setImageDrawable(Glyph(kind, Color.WHITE))
        val pad = dp((boxDp - iconDp) / 2f)
        setPadding(pad, pad, pad, pad)
        background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), if (bg != 0) rounded(bg, dp(boxDp).toFloat()) else null, rounded(Color.WHITE, dp(boxDp).toFloat()))
        contentDescription = desc
        layoutParams = ViewGroup.LayoutParams(dp(boxDp), dp(boxDp))
        setOnClickListener { onClick() }
    }

/**
 * ورقة سفلية بتصميم VANTARA داخل نافذة المشغّل نفسها (لا Dialog): تنزلق من
 * الأسفل فوق غطاء معتم، مقبض صغير، عنوان، ومحتوى قابل للتمرير. المشغّل لا
 * يخرج من ملء الشاشة ولا يتوقف الفيديو خلفها.
 */
class VSheet(private val host: FrameLayout) {
    private val ctx = host.context
    private fun dp(v: Number) = ctx.dp(v)
    private var scrim: View? = null
    private var panel: LinearLayout? = null
    var onClose: (() -> Unit)? = null
    val isOpen get() = panel != null

    /** [build] يملأ جسم الورقة؛ يُعاد نداؤه بـ[refresh] لتحديث حيّ. */
    private var build: ((LinearLayout) -> Unit)? = null
    private var body: LinearLayout? = null
    private var scroller: ScrollView? = null

    fun scrollTo(y: Int) { scroller?.smoothScrollTo(0, y.coerceAtLeast(0)) }

    private var side = false

    /**
     * في الوضع الأفقي (المشاهدة) اللوحة شريط جانبي يمين الشاشة بعرض ~40%: الفيديو يبقى ظاهرًا
     * وأثر كل ضغطة (حجم الترجمة، توقيتها) يُرى فورًا. في العمودي ورقة سفلية كما كانت.
     */
    fun open(title: String, subtitle: String? = null, maxWidthDp: Int = 560, build: (LinearLayout) -> Unit) {
        close(animated = false)
        this.build = build
        val hostW = host.width.takeIf { it > 0 } ?: ctx.resources.displayMetrics.widthPixels
        val hostH = host.height.takeIf { it > 0 } ?: ctx.resources.displayMetrics.heightPixels
        side = hostW > hostH
        val s = View(ctx).apply {
            setBackgroundColor(if (side) 0x47000000 else Tone.SCRIM)
            alpha = 0f
            setOnClickListener { close() }
        }
        val p = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            background = GradientDrawable().apply {
                setColor(Tone.SURFACE) // معتمة: نصوص الغرفة لا تظهر من خلف الورقة (ملاحظة المالك 15 نوفمبر)
                val r = dp(22).toFloat()
                cornerRadii = if (side) floatArrayOf(r, r, r, r, r, r, r, r) else floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
                setStroke(dp(1), Tone.LINE)
            }
            if (Glass.on) { val r = dp(22).toFloat(); foreground = GlassRim(ctx, if (side) floatArrayOf(r, r, r, r, r, r, r, r) else floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)) }
            setPadding(dp(18), dp(if (side) 16 else 8), dp(18), dp(14))
            isClickable = true
            // لمسة داخل الورقة لا تصل للمشغّل تحتها
            setOnTouchListener { _, _ -> false }
        }
        if (!side) p.addView(View(ctx).apply { background = rounded(0x33FFFFFF, dp(3).toFloat()) }, LinearLayout.LayoutParams(dp(36), dp(4)).apply { gravity = Gravity.CENTER_HORIZONTAL; bottomMargin = dp(12) })
        val head = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        head.addView(ctx.label(title, 17f, Tone.TEXT, bold = true))
        if (subtitle != null) head.addView(ctx.label(subtitle, 12.5f, Tone.TEXT_3).apply { setPadding(0, dp(5), 0, 0) })
        p.addView(head, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) })
        val b = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(ctx).apply {
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            addView(b)
        }
        p.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        body = b
        scroller = scroll
        build(b)

        val h = hostH
        val w = hostW
        host.addView(s, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (side) {
            val width = (w * 0.40f).toInt().coerceIn(dp(300), dp(420)).coerceAtMost(w)
            host.addView(p, FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.RIGHT).apply {
                topMargin = dp(12); bottomMargin = dp(12); rightMargin = dp(12)
            })
            scrim = s
            panel = p
            p.translationX = width.toFloat() + dp(12)
            settleAt = android.os.SystemClock.uptimeMillis() + 260
            // طبقة GPU طوال الانزلاق: الورقة تُرسم مرة وتتحرك صورة، لا إعادة رسم لكل الصفوف في كل إطار
            p.animate().translationX(0f).setDuration(240).setInterpolator(DecelerateInterpolator(2f)).withLayer().start()
            s.animate().alpha(1f).setDuration(200).start()
            return
        }
        host.addView(
            p,
            FrameLayout.LayoutParams(minOf(w, ctx.dp(maxWidthDp)), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL),
        )
        // سقف الارتفاع: 88% من الشاشة، والباقي يُمرَّر
        p.post {
            val cap = (h * 0.88f).toInt()
            if (p.height > cap) p.layoutParams = (p.layoutParams as FrameLayout.LayoutParams).apply { height = cap }
        }
        scrim = s
        panel = p
        p.translationY = h * 0.6f
        settleAt = android.os.SystemClock.uptimeMillis() + 280
        p.animate().translationY(0f).setDuration(260).setInterpolator(DecelerateInterpolator(2f)).withLayer().start()
        s.animate().alpha(1f).setDuration(200).start()
    }

    /**
     * تحديث مجمّع للمحتوى الذي يتغيّر وحده (سيرفرات تصل تباعًا): بناء واحد كل 250ms على الأكثر، ولا بناء أثناء انزلاق
     * الورقة. كان كل سيرفر يصل يعيد بناء القائمة كاملة وسط الحركة فتتجمد أجزاء من الثانية (ملاحظة المالك 15 نوفمبر).
     */
    private var settleAt = 0L
    private var refreshQueued = false
    private val queuedRefresh = Runnable { refreshQueued = false; refresh() }
    fun refreshSoon() {
        if (body == null || refreshQueued) return
        refreshQueued = true
        val wait = (settleAt - android.os.SystemClock.uptimeMillis()).coerceAtLeast(0L) + 250L
        host.postDelayed(queuedRefresh, wait)
    }

    /** يعيد بناء المحتوى (سيرفر جهز، حالة تغيّرت) بلا إغلاق ولا قفزة. */
    fun refresh() {
        val b = body ?: return
        val f = build ?: return
        b.removeAllViews()
        f(b)
    }

    fun close(animated: Boolean = true) {
        host.removeCallbacks(queuedRefresh); refreshQueued = false
        val p = panel ?: return
        val s = scrim
        panel = null
        scrim = null
        body = null
        scroller = null
        build = null
        if (!animated) {
            host.removeView(p); s?.let(host::removeView)
        } else {
            if (side) p.animate().translationX(p.width.toFloat() + dp(12)).setDuration(180).withLayer().withEndAction { host.removeView(p) }.start()
            else p.animate().translationY(p.height.toFloat()).setDuration(200).withLayer().withEndAction { host.removeView(p) }.start()
            s?.animate()?.alpha(0f)?.setDuration(200)?.withEndAction { host.removeView(s) }?.start()
        }
        onClose?.invoke()
    }
}

/** صف قابل للضغط داخل ورقة: عنوان، سطر ثانوي، ونهاية (علامة/حالة). */
fun Context.sheetRow(
    title: CharSequence,
    detail: CharSequence? = null,
    leading: View? = null,
    trailing: View? = null,
    selected: Boolean = false,
    enabled: Boolean = true,
    onClick: (() -> Unit)? = null,
): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    minimumHeight = dp(56)
    setPadding(dp(14), dp(10), dp(14), dp(10))
    background = if (onClick != null && enabled) {
        pressable(if (selected) Tone.ACCENT_SOFT else Tone.SURFACE_2, dp(14).toFloat(), if (selected) dp(1) else 0, Tone.ACCENT_LINE)
    } else {
        rounded(if (selected) Tone.ACCENT_SOFT else Tone.SURFACE_2, dp(14).toFloat())
    }
    alpha = if (enabled) 1f else 0.5f
    leading?.let {
        val w = it.layoutParams?.width ?: ViewGroup.LayoutParams.WRAP_CONTENT
        val h = it.layoutParams?.height ?: ViewGroup.LayoutParams.WRAP_CONTENT
        addView(it, LinearLayout.LayoutParams(w, h).apply { marginEnd = dp(12) })
    }
    val copy = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        addView(label(title.toString(), 15f, if (selected) Tone.ACCENT_TEXT else Tone.TEXT, bold = true).apply { text = title })
        if (detail != null) addView(label(detail.toString(), 12f, Tone.TEXT_3).apply { text = detail; setPadding(0, dp(4), 0, 0) })
    }
    addView(copy, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    trailing?.let {
        val w = it.layoutParams?.width ?: ViewGroup.LayoutParams.WRAP_CONTENT
        val h = it.layoutParams?.height ?: ViewGroup.LayoutParams.WRAP_CONTENT
        addView(it, LinearLayout.LayoutParams(w, h))
    }
    if (onClick != null && enabled) setOnClickListener { onClick() }
    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) }
}

fun Context.sectionLabel(text: String): TextView = label(text, 12f, Tone.TEXT_3, bold = true).apply {
    setPadding(dp(4), dp(10), dp(4), dp(8))
}

/** نقطة حالة صغيرة؛ «يتجهّز» تنبض. */
class StatusDot(context: Context, color: Int, pulse: Boolean) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color }
    private var anim: ValueAnimator? = null

    init {
        layoutParams = ViewGroup.LayoutParams(dp(10), dp(10))
        if (pulse) {
            anim = ValueAnimator.ofFloat(1f, 0.25f).apply {
                duration = 700
                repeatMode = ValueAnimator.REVERSE
                repeatCount = ValueAnimator.INFINITE
                addUpdateListener { alpha = it.animatedValue as Float }
            }
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        anim?.start()
    }

    override fun onDetachedFromWindow() {
        anim?.cancel()
        super.onDetachedFromWindow()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = setMeasuredDimension(dp(10), dp(10))

    override fun onDraw(canvas: Canvas) = canvas.drawCircle(width / 2f, height / 2f, width / 2f, paint)
}

/** حبّة صغيرة: «الآن»، «مدبلج»، «فشل التشغيل». */
fun Context.chip(text: String, fg: Int, bg: Int): TextView = label(text, 11f, fg, bold = true).apply {
    setPadding(dp(8), dp(4), dp(8), dp(4))
    background = rounded(bg, dp(8).toFloat())
}

/** يمنع وصول اللمس للطبقات تحت العنصر. */
fun View.swallowTouches() = setOnTouchListener { _, e: MotionEvent -> true.also { if (e.action == MotionEvent.ACTION_UP) performClick() } }

/** مؤشر قوة السرب (أربعة أعمدة متدرجة) بجانب عدد المشاركين: نفس مؤشر ورقة سيرفرات الكمبيوتر. */
class SeedMeter(context: Context, private val bars: Int, private val color: Int) : View(context) {
    private val on = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = this@SeedMeter.color }
    private val off = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = 0x33FFFFFF }
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = setMeasuredDimension(dp(17), dp(13))
    override fun onDraw(canvas: android.graphics.Canvas) {
        val w = dp(3).toFloat(); val gap = dp(1.6f).toFloat(); val r = dp(1).toFloat()
        for (i in 0 until 4) {
            val h = height * (0.35f + 0.65f * i / 3f)
            val x = i * (w + gap)
            canvas.drawRoundRect(x, height - h, x + w, height.toFloat(), r, r, if (i < bars) on else off)
        }
    }
    companion object {
        /** عدد المشاركين من وصف التورنت («👤 156» أو «👤 1.2k»)، أو null إن لم يُعلن. */
        fun seeders(text: String?): Int? {
            val m = Regex("👤\\s*([0-9][0-9.,]*)\\s*([kK])?").find(text ?: return null) ?: return null
            val n = m.groupValues[1].replace(",", "").toDoubleOrNull() ?: return null
            return (if (m.groupValues[2].isNotEmpty()) n * 1000 else n).toInt()
        }
        /** نفس حدود الكمبيوتر (`swarmTier` و`meterBars`): 100+ أربعة، 20+ قوي، 5+ متوسط، 1+ ضعيف. */
        fun bars(s: Int) = when { s >= 100 -> 4; s >= 20 -> 3; s >= 5 -> 2; s >= 1 -> 1; else -> 0 }
        fun color(s: Int) = when { s >= 20 -> Tone.OK; s >= 5 -> Tone.WARN; else -> Tone.BAD }
    }
}

/**
 * Glass في المشغّل الأصلي (قرار المالك، 21 نوفمبر: «شكل زجاجي على أزرار المشغّل الأصلي»).
 * الفيديو في سطح مستقل لا يقرؤه أي View، فلا ضباب ولا انكسار حقيقي فوقه: «مظهر زجاجي» كطبقة ويندوز
 * (player.css: html.desktop-overlay) — صبغة شفافة، وحافة لامعة من أعلى، وظل ناعم. لا يلمس التشغيل ولا يكلّف إطارًا.
 * يُفعَّل من إعداد «التأثير الزجاجي» في الويب (Launch.material)، والمظهر الحالي لا يتغير بكسلًا.
 */
object Glass {
    var on = false
        private set
    fun use(material: String?) { on = material == "glass" }
}

/**
 * كبسولة أو دائرة زجاجية بمواصفات زجاج الشريط السفلي في الويب (glass.css: .dock-cap) — طلب المالك: «نفس إعدادات النافيقيشن بار»:
 * - صبغة بيضاء 4.5% (rgba(255,255,255,.045))، وتحتها ستارة خفيفة جدًا تعوّض غياب الضباب فوق الفيديو فتبقى الرموز مقروءة.
 * - حافة لامعة مخروطية (conic-gradient من -45°): ضوء من أعلى اليسار 0.5، يخفت إلى 0.05، ويعود 0.3 في الزاوية المقابلة.
 * - ظل الشريط (0 10px 30px rgba(0,0,0,.32)) بطبقات داخل الحدود.
 * [ring]: حلقة 2dp زجاجية بتدرج الضوء نفسه لا بيضاء صلبة، على أزرار الوسط الثلاثة (طلب المالك: «كلهم زجاجيين»).
 */
class GlassDrawable(
    ctx: Context,
    private val ring: Boolean = false,
    /** نصف قطر ثابت (أزرار الغرفة المستطيلة بحواف 12)، أو null = كبسولة/دائرة. */
    private val radius: Float? = null,
    /** 0 يحفظ مقاس الزر كما هو (الظل داخل الحدود يصغّر الشكل). */
    shadowDp: Float = 5f,
) : Drawable() {
    private val shadow = ctx.dp(shadowDp).toFloat()
    private val px = ctx.resources.displayMetrics.density
    private val veil = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x1A000000 }
    private val tint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x0BFFFFFF }
    private val spec = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = px * 1.2f }
    private val white = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = px * 2f; color = Color.WHITE }
    private val soft = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
    private val shape = RectF()
    private val layer = RectF()

    override fun onBoundsChange(bounds: android.graphics.Rect) {
        shape.set(bounds.left + shadow, bounds.top + shadow * 0.5f, bounds.right - shadow, bounds.bottom - shadow * 1.5f)
        // conic-gradient(from -45deg, .5 0°, .13 62°, .05 105°, .3 180°, .05 255°, .13 298°, .5 360°)
        // CSS: 0° أعلى مع عقارب الساعة؛ SweepGradient: 0° يمين مع عقارب الساعة → دوران -135°
        fun w(a: Float) = ((a * 255).toInt() shl 24) or 0x00FFFFFF
        val sweep = android.graphics.SweepGradient(shape.centerX(), shape.centerY(),
            intArrayOf(w(0.5f), w(0.13f), w(0.05f), w(0.3f), w(0.05f), w(0.13f), w(0.5f)),
            floatArrayOf(0f, 62f / 360, 105f / 360, 180f / 360, 255f / 360, 298f / 360, 1f))
        val turn = android.graphics.Matrix().apply { setRotate(-135f, shape.centerX(), shape.centerY()) }
        sweep.setLocalMatrix(turn)
        spec.shader = sweep
        // حلقة زر التشغيل زجاجية (طلب المالك: «الخط الأبيض لو تخليه زجاجي»): نفس توزيع الضوء أقوى، لا أبيض صلب
        if (ring) white.shader = android.graphics.SweepGradient(shape.centerX(), shape.centerY(),
            intArrayOf(w(0.95f), w(0.5f), w(0.28f), w(0.75f), w(0.28f), w(0.5f), w(0.95f)),
            floatArrayOf(0f, 62f / 360, 105f / 360, 180f / 360, 255f / 360, 298f / 360, 1f)).apply { setLocalMatrix(turn) }
    }

    override fun draw(canvas: Canvas) {
        if (shape.isEmpty) return
        val r = radius ?: (shape.height() / 2f)
        // ظل ناعم بطبقات (BlurMaskFilter لا يعمل مع تسريع العتاد قبل API 28)، أكثفه تحت الشكل كظل الشريط
        if (shadow > 0f) for (i in 4 downTo 1) {
            val g = shadow * i / 4f
            layer.set(shape.left - g, shape.top - g * 0.3f, shape.right + g, shape.bottom + g * 1.7f)
            soft.alpha = 26 - i * 5
            canvas.drawRoundRect(layer, r + g, r + g, soft)
        }
        canvas.drawRoundRect(shape, r, r, veil)
        canvas.drawRoundRect(shape, r, r, tint)
        val h = spec.strokeWidth / 2f
        layer.set(shape.left + h, shape.top + h, shape.right - h, shape.bottom - h)
        canvas.drawRoundRect(layer, r - h, r - h, spec)
        if (ring) {
            val k = white.strokeWidth / 2f
            layer.set(shape.left + k, shape.top + k, shape.right - k, shape.bottom - k)
            canvas.drawRoundRect(layer, r - k, r - k, white)
        }
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/** زر وحيد في Glass: دائرة زجاجية تحت موجة الضغط. لا يفعل شيئًا في المظهر الحالي. */
fun View.glassCircle(ring: Boolean = false) {
    if (!Glass.on) return
    background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), GlassDrawable(context, ring), null)
}

/**
 * أزرار متجاورة في Glass = كبسولة واحدة (كمجموعات أزرار iOS، وملاحظة المالك على الجرس والبحث)، لا دوائر متلاصقة.
 * الحشوة تحفظ مكان الظل وتبعد الأزرار عن حافة الكبسولة.
 */
fun LinearLayout.glassGroup() {
    if (!Glass.on) return
    background = GlassDrawable(context)
    val s = dp(5); val e = dp(2)
    setPadding(s + e, (s * 0.5f).toInt(), s + e, (s * 1.5f).toInt())
}

/**
 * حافة زجاجية فقط فوق سطح معتم (الأوراق ولوحة الغرفة: قرار المالك 15 نوفمبر أن تبقى معتمة). تُركّب foreground.
 * [radii] بترتيب GradientDrawable (8 قيم).
 */
class GlassRim(ctx: Context, private val radii: FloatArray) : Drawable() {
    private val px = ctx.resources.displayMetrics.density
    private val spec = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = px * 1.2f }
    private val path = Path()
    override fun onBoundsChange(bounds: android.graphics.Rect) {
        val h = spec.strokeWidth / 2f
        val r = RectF(bounds.left + h, bounds.top + h, bounds.right - h, bounds.bottom - h)
        path.reset(); path.addRoundRect(r, radii, Path.Direction.CW)
        fun w(a: Float) = ((a * 255).toInt() shl 24) or 0x00FFFFFF
        spec.shader = android.graphics.SweepGradient(r.centerX(), r.centerY(),
            intArrayOf(w(0.34f), w(0.1f), w(0.04f), w(0.2f), w(0.04f), w(0.1f), w(0.34f)),
            floatArrayOf(0f, 62f / 360, 105f / 360, 180f / 360, 255f / 360, 298f / 360, 1f)).apply {
            setLocalMatrix(android.graphics.Matrix().apply { setRotate(-135f, r.centerX(), r.centerY()) })
        }
    }
    override fun draw(canvas: Canvas) { canvas.drawPath(path, spec) }
    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/** زر الغرفة في Glass بشكله نفسه (حواف [radiusDp] بلا ظل يغيّر مقاسه)، وإلا خلفيته الحالية. */
fun View.glassOr(radiusDp: Float?, current: Drawable): Drawable =
    if (Glass.on) RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), GlassDrawable(context, radius = radiusDp?.let { dp(it).toFloat() }, shadowDp = 0f), null) else current
