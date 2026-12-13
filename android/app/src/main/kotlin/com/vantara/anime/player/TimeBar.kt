package com.vantara.anime.player

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.MotionEvent
import android.view.View

/**
 * شريط التقدّم (تصميم المشغّل المعتمد): خط أبيض 4dp يكبر إلى 8dp عند السحب بهدف لمس كبير (44dp)،
 * مقسوم بفراغات صغيرة عند المقدمة والنهاية.
 * اتجاهه يسار←يمين دائمًا مثل كل مشغّلات الفيديو، حتى في واجهة عربية.
 */
class TimeBar(context: Context) : View(context) {
    var durationMs = 0L
        set(v) { field = v; invalidate() }
    var positionMs = 0L
        set(v) { if (!dragging) { field = v; invalidate() } }
    var bufferedMs = 0L
        set(v) { field = v; invalidate() }
    /** حدود المقدمة والنهاية بالمللي ثانية. */
    var marks: List<Long> = emptyList()
        set(v) { if (field != v) { field = v; invalidate() } }
    private var thickness = 0f
    private var grow: android.animation.ValueAnimator? = null

    /** أثناء السحب (للمعاينة)، وعند الإفلات (للقفز). */
    var onScrub: ((Long) -> Unit)? = null
    var onSeek: ((Long) -> Unit)? = null
    var onDragState: ((Boolean) -> Unit)? = null

    private var dragging = false
    private var dragMs = 0L
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x38FFFFFF }
    private val buffered = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x61FFFFFF }
    private val played = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFF2F2F2.toInt() }
    private val halo = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x40FFFFFF }

    private val pad get() = dp(10).toFloat()

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), dp(44))
    }

    private fun xOf(ms: Long): Float {
        val w = width - pad * 2
        return pad + if (durationMs > 0) w * (ms.coerceIn(0, durationMs).toFloat() / durationMs) else 0f
    }

    private fun msOf(x: Float): Long {
        val w = width - pad * 2
        return if (w <= 0 || durationMs <= 0) 0 else (((x - pad) / w).coerceIn(0f, 1f) * durationMs).toLong()
    }

    override fun onDraw(canvas: Canvas) {
        val cy = height / 2f
        val h = if (thickness > 0f) thickness else dp(4).toFloat()
        val r = h / 2
        val at = if (dragging) dragMs else positionMs
        val x = xOf(at)
        val bx = xOf(bufferedMs)
        val gap = dp(4) / 2f
        val parts = TimelineParts.of(durationMs, marks)
        for ((i, part) in parts.withIndex()) {
            val from = xOf(part.first) + if (i > 0) gap else 0f
            val to = (if (durationMs > 0) xOf(part.second) else width - pad) - if (i < parts.lastIndex) gap else 0f
            if (to <= from) continue
            canvas.drawRoundRect(from, cy - r, to, cy + r, r, r, track)
            if (bx > from) canvas.drawRoundRect(from, cy - r, minOf(bx, to), cy + r, r, r, buffered)
            if (x > from) canvas.drawRoundRect(from, cy - r, minOf(x, to), cy + r, r, r, played)
        }
        if (dragging) canvas.drawCircle(x, cy, dp(16).toFloat(), halo)
        canvas.drawCircle(x, cy, dp(if (dragging) 9 else 7).toFloat(), played)
    }

    private fun thicken(on: Boolean) {
        grow?.cancel()
        val target = dp(if (on) 8 else 4).toFloat()
        if (!android.animation.ValueAnimator.areAnimatorsEnabled()) { thickness = target; invalidate(); return }
        grow = android.animation.ValueAnimator.ofFloat(if (thickness > 0f) thickness else dp(4).toFloat(), target).apply {
            duration = 160
            addUpdateListener { thickness = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (durationMs <= 0) return false
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                parent?.requestDisallowInterceptTouchEvent(true)
                dragging = true
                thicken(true)
                dragMs = msOf(e.x)
                onDragState?.invoke(true)
                onScrub?.invoke(dragMs)
                invalidate()
            }
            MotionEvent.ACTION_MOVE -> {
                dragMs = msOf(e.x)
                onScrub?.invoke(dragMs)
                invalidate()
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                dragging = false
                thicken(false)
                positionMs = dragMs
                onDragState?.invoke(false)
                if (e.actionMasked == MotionEvent.ACTION_UP) onSeek?.invoke(dragMs)
                invalidate()
            }
        }
        return true
    }
}
