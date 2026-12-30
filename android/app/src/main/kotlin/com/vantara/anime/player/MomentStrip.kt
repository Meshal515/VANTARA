package com.vantara.anime.player

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import kotlin.math.abs

/** شريط صور اللحظة: أطرافه تُسحب، ووسطه يزيح المقطع كله. وفي «فريم» علامة واحدة على الإطار نفسه. */
@SuppressLint("ViewConstructor")
internal class MomentStrip(context: Context, private val lo: Long, private val hi: Long, private val frameAt: (Long) -> Bitmap?) : View(context) {
    var range = ClipRange(lo, hi, lo); set(v) { field = v; invalidate() }
    var single = false; set(v) { field = v; invalidate() }
    var headMs: Long? = null; set(v) { field = v; invalidate() }
    var onMove: ((Grab, Long) -> Unit)? = null
    var onDone: (() -> Unit)? = null
    enum class Grab { START, END, BODY }

    private var grab: Grab? = null
    private var grabOffset = 0L
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val clip = Path()
    private val src = Rect(); private val dst = RectF()
    private val pad get() = dp(20).toFloat()
    private val radius get() = dp(10).toFloat()

    private fun xOf(ms: Long) = pad + (width - pad * 2) * ((ms - lo).toFloat() / (hi - lo).coerceAtLeast(1)).coerceIn(0f, 1f)
    private fun msOf(x: Float) = lo + (((x - pad) / (width - pad * 2)).coerceIn(0f, 1f) * (hi - lo)).toLong()
    /** مواضع الصور: عددها من عرض الشريط، ونصف كل خانة. */
    fun slots(): List<Long> {
        if (width <= 0) return emptyList()
        val n = ((width - pad * 2) / (height * 16f / 9f)).toInt().coerceIn(4, 14)
        return (0 until n).map { lo + (hi - lo) * (2 * it + 1) / (2 * n) }
    }

    override fun onDraw(c: Canvas) {
        val h = height.toFloat()
        val left = pad; val right = width - pad
        val slots = slots(); if (slots.isEmpty()) return
        val w = (right - left) / slots.size
        clip.reset(); clip.addRoundRect(left, dp(4).toFloat(), right, h - dp(4), radius, radius, Path.Direction.CW)
        c.save(); c.clipPath(clip)
        for ((i, at) in slots.withIndex()) {
            dst.set(left + i * w, dp(4).toFloat(), left + (i + 1) * w + 1, h - dp(4))
            val b = frameAt(at)
            if (b == null || b.isRecycled) { paint.color = if (i % 2 == 0) 0xFF1B1B1B.toInt() else 0xFF222222.toInt(); c.drawRect(dst, paint); continue }
            val want = dst.width() / dst.height(); val have = b.width.toFloat() / b.height
            if (have > want) { val cut = ((b.width - b.height * want) / 2).toInt(); src.set(cut, 0, b.width - cut, b.height) } else { val cut = ((b.height - b.width / want) / 2).toInt(); src.set(0, cut, b.width, b.height - cut) }
            paint.color = Color.WHITE; c.drawBitmap(b, src, dst, paint)
        }
        val sx = xOf(range.startMs); val ex = xOf(range.endMs)
        paint.color = 0xB8000000.toInt()
        if (single) { c.drawRect(left, 0f, right, h, paint) } else { c.drawRect(left, 0f, sx, h, paint); c.drawRect(ex, 0f, right, h, paint) }
        c.restore()
        paint.color = 0xFFF2F2F2.toInt()
        if (single) {
            // الفريم: نافذة واحدة مضيئة على الشريط
            val half = dp(24).toFloat(); val x = sx.coerceIn(left + half, right - half)
            frameAt(range.startMs)?.takeIf { !it.isRecycled }?.let { b -> dst.set(x - half, 0f, x + half, h); clip.reset(); clip.addRoundRect(dst, radius, radius, Path.Direction.CW); c.save(); c.clipPath(clip); val cut = ((b.width - b.height * dst.width() / dst.height()) / 2).toInt().coerceAtLeast(0); src.set(cut, 0, b.width - cut, b.height); c.drawBitmap(b, src, dst, paint); c.restore() }
            paint.style = Paint.Style.STROKE; paint.strokeWidth = dp(3).toFloat()
            c.drawRoundRect(x - half, dp(1).toFloat(), x + half, h - dp(1), radius, radius, paint)
            paint.style = Paint.Style.FILL
            return
        }
        val bar = dp(14).toFloat()
        c.drawRect(sx, dp(1).toFloat(), ex, dp(4).toFloat(), paint); c.drawRect(sx, h - dp(4), ex, h - dp(1), paint)
        handle(c, sx - bar, sx, true, h); handle(c, ex, ex + bar, false, h)
        headMs?.let { val x = xOf(it).coerceIn(sx, ex); paint.color = Color.WHITE; paint.setShadowLayer(dp(2).toFloat(), 0f, 0f, Color.BLACK); c.drawRoundRect(x - dp(1.5f), 0f, x + dp(1.5f), h, dp(2).toFloat(), dp(2).toFloat(), paint); paint.clearShadowLayer() }
    }

    private fun handle(c: Canvas, l: Float, r: Float, start: Boolean, h: Float) {
        val q = radius
        clip.reset()
        clip.addRoundRect(RectF(l, dp(1).toFloat(), r, h - dp(1)), if (start) floatArrayOf(q, q, 0f, 0f, 0f, 0f, q, q) else floatArrayOf(0f, 0f, q, q, q, q, 0f, 0f), Path.Direction.CW)
        paint.color = 0xFFF2F2F2.toInt(); c.drawPath(clip, paint)
        paint.color = 0xFF0A0A0A.toInt()
        val x = (l + r) / 2
        c.drawRoundRect(x - dp(1), h * 0.34f, x + dp(1), h * 0.66f, dp(1).toFloat(), dp(1).toFloat(), paint)
        paint.color = 0xFFF2F2F2.toInt()
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (!isEnabled) return true
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                val sx = xOf(range.startMs); val ex = xOf(range.endMs); val reach = dp(28)
                val ds = abs(e.x - (sx - dp(7))); val de = abs(e.x - (ex + dp(7)))
                grab = when {
                    single -> Grab.BODY
                    ds <= reach && ds <= de -> Grab.START
                    de <= reach -> Grab.END
                    else -> Grab.BODY
                }
                grabOffset = if (grab == Grab.BODY && !single && e.x in sx..ex) msOf(e.x) - range.startMs else if (single) 0 else range.durationMs / 2
                parent?.requestDisallowInterceptTouchEvent(true)
                if (grab != Grab.BODY || single || e.x !in sx..ex) onMove?.invoke(grab!!, msOf(e.x) - if (grab == Grab.BODY) grabOffset else 0)
            }
            MotionEvent.ACTION_MOVE -> grab?.let { onMove?.invoke(it, msOf(e.x) - if (it == Grab.BODY) grabOffset else 0) }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> { grab = null; onDone?.invoke() }
        }
        return true
    }
}
