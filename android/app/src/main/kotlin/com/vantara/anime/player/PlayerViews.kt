package com.vantara.anime.player

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.ClipDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/** زر الصف السفلي باسمه (تصميم المشغّل): أيقونة ثم الاسم من اليمين. [badge] يحل محل الأيقونة (شارة الجودة). */
fun Context.actionItem(kind: Glyph.Kind?, name: String, withName: Boolean, badge: View? = null, onClick: () -> Unit): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    layoutDirection = View.LAYOUT_DIRECTION_RTL
    gravity = Gravity.CENTER
    minimumHeight = dp(44)
    minimumWidth = dp(48)
    setPadding(dp(9), 0, dp(9), 0)
    background = RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), null, rounded(Color.WHITE, dp(12).toFloat()))
    badge?.let { addView(it) }
    if (kind != null) addView(ImageView(context).apply { setImageDrawable(Glyph(kind, 0xFFF2F2F2.toInt(), dp(20))) }, LinearLayout.LayoutParams(dp(20), dp(20)))
    if (withName) addView(label(name, 13.5f, 0xFFF2F2F2.toInt(), bold = true).apply { maxLines = 1; setShadowLayer(6f, 0f, 1f, Color.BLACK) },
        LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(6) })
    contentDescription = name
    isClickable = true
    setOnClickListener { onClick() }
}

/** «تخطَّ المقدمة»: كبسولة بيضاء تنزلق من الحافة وتمتلئ من اليمين بقدر ما مضى من المقدمة. */
class SkipPill(context: Context) : TextView(context) {
    private val fill = ClipDrawable(rounded(0xFFF2F2F2.toInt(), context.dp(12).toFloat()), Gravity.RIGHT, ClipDrawable.HORIZONTAL)

    init {
        setTextColor(0xFF0A0A0A.toInt())
        textSize = 14.5f
        typeface = android.graphics.Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        setPadding(context.dp(18), 0, context.dp(18), 0)
        background = RippleDrawable(ColorStateList.valueOf(0x22000000), LayerDrawable(arrayOf(rounded(0xB8F2F2F2.toInt(), context.dp(12).toFloat()), fill)), null)
        isClickable = true
        fill.level = 0
    }

    /** 0..1 من المقدمة. */
    fun progress(at: Float) { fill.level = (at.coerceIn(0f, 1f) * 10_000).toInt(); invalidate() }

    fun appear(show: Boolean) {
        if (!show) { visibility = View.GONE; return }
        if (visibility == View.VISIBLE) return
        visibility = View.VISIBLE
        translationX = context.dp(220).toFloat()
        animate().translationX(0f).setDuration(360).setInterpolator(android.view.animation.PathInterpolator(0.22f, 1f, 0.36f, 1f)).start()
    }
}

/** شاشة القفل: قفل في المنتصف، وضغطتان تفتحان. لا تلتقط اللمس (تلتقطه الإيماءات تحتها)؛ قارئ الشاشة يفتحها بنقرته. */
fun Context.lockOverlay(onUnlock: () -> Unit): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    val square = ImageView(context).apply {
        setImageDrawable(Glyph(Glyph.Kind.LOCK, 0xFFF2F2F2.toInt(), dp(26)))
        scaleType = ImageView.ScaleType.CENTER
        background = rounded(0xFF0D0D0D.toInt(), dp(20).toFloat())
        contentDescription = "إلغاء قفل الشاشة"
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
            }
            override fun performAccessibilityAction(host: View, action: Int, args: Bundle?): Boolean {
                if (action != AccessibilityNodeInfo.ACTION_CLICK) return super.performAccessibilityAction(host, action, args)
                onUnlock(); return true
            }
        }
    }
    addView(square, LinearLayout.LayoutParams(dp(64), dp(64)))
    addView(label("اضغط مرتين لفتح القفل", 13f, Color.WHITE, bold = true).apply { setShadowLayer(8f, 0f, 1f, Color.BLACK) },
        LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
}

/**
 * عجلة السرعة العمودية (تصميم المشغّل): المختار في المنتصف كبير، وما فوقه وتحته يميل ويبهت كأسطوانة،
 * وتدور بلا نهاية (بعد 2 يرجع 0.5). السحب يلفّها، والنقر على قيمة يختارها.
 */
class SpeedWheel(context: Context, speed: Float, private val onPick: (Float) -> Unit) : View(context) {
    private val values = SpeedSteps.values
    private var pos = SpeedSteps.nearest(speed).toFloat()
    private var anim: android.animation.ValueAnimator? = null
    private var lastY = 0f
    private var downY = 0f
    private var moved = false
    private var velocity: android.view.VelocityTracker? = null
    private val rowPx get() = dp(50).toFloat()
    private val lens = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1A1A1A.toInt() }
    private val number = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { textAlign = android.graphics.Paint.Align.CENTER; typeface = android.graphics.Typeface.DEFAULT_BOLD }
    private val note = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply { textAlign = android.graphics.Paint.Align.RIGHT; color = 0xFF9A9A9A.toInt() }

    init { describe(); isFocusable = true }

    private fun picked() = values[SpeedSteps.index(pos)]
    private fun describe() { contentDescription = "السرعة ${SpeedSteps.label(picked())}x" }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), dp(230))
    }

    override fun onDraw(canvas: android.graphics.Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        canvas.drawRoundRect(dp(18).toFloat(), cy - dp(32), width - dp(18).toFloat(), cy + dp(32), dp(16).toFloat(), dp(16).toFloat(), lens)
        val sp = resources.displayMetrics.scaledDensity
        val base = Math.round(pos)
        for (k in -3..3) {
            val d = base + k - pos
            val far = kotlin.math.abs(d)
            if (far > 2.6f) continue
            val value = values[Math.floorMod(base + k, values.size)]
            val near = (1f - far).coerceIn(0f, 1f)
            val size = (26f + 14f * near) * sp
            val scale = (1f - d * d * 0.07f).coerceAtLeast(0.4f)
            val tilt = kotlin.math.cos(Math.toRadians((d * 24f).toDouble())).toFloat()
            val y = cy + d * rowPx
            val fade = ((2.6f - far) / 1.4f).coerceIn(0f, 1f)
            val shade = (0x5A + (0xFF - 0x5A) * near).toInt()
            number.color = Color.argb((255 * fade).toInt(), shade, shade, shade)
            number.textSize = size
            canvas.save()
            canvas.scale(scale, scale * tilt, cx, y)
            val text = SpeedSteps.label(value)
            val baseline = y - (number.ascent() + number.descent()) / 2f
            canvas.drawText(text, cx, baseline, number)
            val half = number.measureText(text) / 2f
            number.textSize = size * 0.55f
            canvas.drawText("×", cx + half + number.measureText("×") / 2f + dp(2), baseline, number)
            if (value == 1f && far < 0.5f) {
                note.textSize = 13f * sp
                canvas.drawText("عادية", cx - half - dp(14), baseline, note)
            }
            canvas.restore()
        }
    }

    private fun settle(target: Int) {
        anim?.cancel()
        fun done() { describe(); onPick(values[Math.floorMod(target, values.size)]) }
        if (!android.animation.ValueAnimator.areAnimatorsEnabled()) { pos = target.toFloat(); invalidate(); done(); return }
        anim = android.animation.ValueAnimator.ofFloat(pos, target.toFloat()).apply {
            duration = 320
            interpolator = android.view.animation.DecelerateInterpolator(2f)
            var cancelled = false
            addUpdateListener { pos = it.animatedValue as Float; invalidate() }
            addListener(object : android.animation.AnimatorListenerAdapter() {
                override fun onAnimationCancel(animation: android.animation.Animator) { cancelled = true }
                override fun onAnimationEnd(animation: android.animation.Animator) { if (!cancelled) done() }
            })
            start()
        }
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: android.view.MotionEvent): Boolean {
        when (e.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN -> {
                parent?.requestDisallowInterceptTouchEvent(true)
                anim?.cancel()
                downY = e.y; lastY = e.y; moved = false
                velocity = android.view.VelocityTracker.obtain().apply { addMovement(e) }
            }
            android.view.MotionEvent.ACTION_MOVE -> {
                velocity?.addMovement(e)
                if (kotlin.math.abs(e.y - downY) > dp(6)) moved = true
                pos -= (e.y - lastY) / rowPx
                lastY = e.y
                invalidate()
            }
            android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL -> {
                var fling = 0f
                velocity?.let { it.addMovement(e); it.computeCurrentVelocity(1000); fling = it.yVelocity; it.recycle() }
                velocity = null
                val target = if (!moved && e.actionMasked == android.view.MotionEvent.ACTION_UP) Math.round(pos) + Math.round((e.y - height / 2f) / rowPx).coerceIn(-2, 2)
                else Math.round(pos - (fling * 0.12f / rowPx).coerceIn(-5f, 5f))
                settle(target)
            }
        }
        return true
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.isScrollable = true
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) { settle(Math.round(pos) + 1); return true }
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) { settle(Math.round(pos) - 1); return true }
        return super.performAccessibilityAction(action, arguments)
    }
}
