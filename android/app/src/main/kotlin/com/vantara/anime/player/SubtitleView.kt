package com.vantara.anime.player

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView

/** سطر الترجمة بشكل الشخص: خطه وحجمه ولونه وحده وخلفيته وارتفاعه. معاينته في الإعدادات (settings/player-view.js) بالقيم نفسها. */
@SuppressLint("AppCompatCustomView")
class SubtitleView(context: Context) : TextView(context) {
    private var outline = 0f

    init {
        gravity = Gravity.CENTER
        textAlignment = View.TEXT_ALIGNMENT_CENTER
        textDirection = View.TEXT_DIRECTION_FIRST_STRONG
        includeFontPadding = false
        setLineSpacing(0f, 1.08f)
        setTextColor(Color.WHITE)
        visibility = View.GONE
    }

    /** [height] ارتفاع الشاشة: الموضع نسبة منه، فهو نفسه على جوال وآيباد. */
    fun style(s: PlayerTune.SubStyle, height: Int) {
        textSize = BASE_SP * s.size.coerceIn(60, 200) / 100f
        setTextColor(runCatching { Color.parseColor("#" + s.color) }.getOrDefault(Color.WHITE))
        val face = face(context, s.font)
        typeface = Typeface.create(face ?: Typeface.DEFAULT, if (s.bold) Typeface.BOLD else Typeface.NORMAL)
        outline = if (s.edge == "outline") context.dp(3.2f).toFloat() else 0f
        if (s.edge == "shadow") setShadowLayer(context.dp(4).toFloat(), 0f, context.dp(1).toFloat(), Color.BLACK) else setShadowLayer(0f, 0f, 0f, 0)
        val alpha = when (s.box) { "soft" -> 0x66; "dark" -> 0xB3; "solid" -> 0xFF; else -> 0 }
        background = if (alpha == 0) null else rounded(alpha shl 24, context.dp(8).toFloat())
        if (alpha == 0) setPadding(context.dp(6), context.dp(2), context.dp(6), context.dp(2)) else setPadding(context.dp(12), context.dp(4), context.dp(12), context.dp(6))
        (layoutParams as? FrameLayout.LayoutParams)?.let { it.bottomMargin = height * s.pos.coerceIn(1, 61) / 100; layoutParams = it }
        invalidate()
    }

    // تبديل لون الحرف أثناء الرسم يطلب إطارًا جديدًا، فكان نمط «حد أسود» يعيد رسم الشاشة بلا توقف ما دام السطر ظاهرًا
    private var drawing = false
    override fun invalidate() { if (!drawing) super.invalidate() }

    // الحد يُرسم تحت الحرف لا فوقه، فلا يأكل من سماكته
    override fun onDraw(canvas: Canvas) {
        if (outline > 0f) {
            drawing = true
            val ink = currentTextColor
            paint.style = Paint.Style.STROKE; paint.strokeWidth = outline; paint.strokeJoin = Paint.Join.ROUND
            setTextColor(Color.BLACK)
            super.onDraw(canvas)
            paint.style = Paint.Style.FILL
            setTextColor(ink)
            drawing = false
        }
        super.onDraw(canvas)
    }

    companion object {
        const val BASE_SP = 18f
        private val FONT = Regex("^[a-z]{2,20}$")
        private val faces = HashMap<String, Typeface?>()
        /** خط الترجمة بمعرّفه، أو null لخط الجهاز. يقرؤه السطر على الفيديو واسم الخيار في الورقة. */
        fun face(context: Context, id: String): Typeface? =
            if (id == "device" || !FONT.matches(id)) null else faces.getOrPut(id) { runCatching { Typeface.createFromAsset(context.assets, "fonts/translation-v2/$id.ttf") }.getOrNull() }
        fun params() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
    }
}
