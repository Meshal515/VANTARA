package com.vantara.anime.player

import android.animation.ValueAnimator
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.view.animation.PathInterpolator

/**
 * زر التشغيل والإيقاف يتحوّل شكلًا بدل أن يتبدّل (طلب المالك، 4 ديسمبر 2026: «خلّ الانيميشن سلس… موشن جرافيك»).
 * المثلث يُقسم نصفين عند منتصفه، وكل نصف يتحوّل إلى أحد عمودي الإيقاف، بلا قفزة. الشكل نفسه هندسة نقية
 * ([playPauseQuads]) فيُختبر على JVM، والرسم والحركة هنا.
 */
internal object PlayPauseShape {
    /** المثلث (التشغيل) نصفين: كل نصف رباعي بنفس ترتيب رؤوس عمود الإيقاف المقابل. شبكة 24. */
    val PLAY: Array<FloatArray> = arrayOf(
        floatArrayOf(8f, 5.5f, 13.5f, 8.75f, 13.5f, 15.25f, 8f, 18.5f),
        floatArrayOf(13.5f, 8.75f, 19f, 12f, 19f, 12f, 13.5f, 15.25f),
    )
    /** عمودا الإيقاف بالمقاس الحالي في Glyph.PAUSE. */
    val PAUSE: Array<FloatArray> = arrayOf(
        floatArrayOf(6.5f, 5f, 10f, 5f, 10f, 19f, 6.5f, 19f),
        floatArrayOf(14f, 5f, 17.5f, 5f, 17.5f, 19f, 14f, 19f),
    )

    /** الشكل عند تقدّم [t] (0 تشغيل، 1 إيقاف)، مقيّدًا بين الطرفين. */
    fun at(t: Float): Array<FloatArray> {
        val k = t.coerceIn(0f, 1f)
        return Array(2) { q -> FloatArray(8) { i -> PLAY[q][i] + (PAUSE[q][i] - PLAY[q][i]) * k } }
    }
}

class PlayPauseMorph(private var color: Int = Color.WHITE) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL_AND_STROKE; strokeJoin = Paint.Join.ROUND; strokeWidth = 1.4f }
    // حدّ داكن تحت الأبيض: الزر يُقرأ على المشاهد الفاتحة بلا دائرة خلفه
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeJoin = Paint.Join.ROUND; strokeWidth = 3.2f; color = 0x8C000000.toInt() }
    private val path = Path()
    private var progress = 1f // يبدأ «إيقاف» كما كان الزر يبدأ
    private var animator: ValueAnimator? = null

    /** حالة الزر: [playing] يعرض الإيقاف. الحركة 280ms بمنحنى ناعم؛ تكمل من حيث وصلت إن قوطعت. */
    fun show(playing: Boolean, animate: Boolean = true) {
        val target = if (playing) 1f else 0f
        animator?.cancel()
        if (!animate || !ValueAnimator.areAnimatorsEnabled()) { progress = target; invalidateSelf(); return }
        if (progress == target) return
        animator = ValueAnimator.ofFloat(progress, target).apply {
            duration = (280 * kotlin.math.abs(target - progress)).toLong().coerceAtLeast(120)
            interpolator = PathInterpolator(0.3f, 0f, 0.1f, 1f)
            addUpdateListener { progress = it.animatedValue as Float; invalidateSelf() }
            start()
        }
    }

    override fun draw(canvas: Canvas) {
        val b = bounds
        val s = minOf(b.width(), b.height()) / 24f
        canvas.save()
        canvas.translate(b.left + (b.width() - 24 * s) / 2, b.top + (b.height() - 24 * s) / 2)
        canvas.scale(s, s)
        // دوران ربع خفيف أثناء التحوّل يعطي الإحساس بالحركة لا بالتبديل، ويرجع صفرًا عند الطرفين
        canvas.rotate(90f * progress * (1f - progress) * 0.35f, 12f, 12f)
        paint.color = color
        path.reset()
        for (q in PlayPauseShape.at(progress)) {
            path.moveTo(q[0], q[1]); path.lineTo(q[2], q[3]); path.lineTo(q[4], q[5]); path.lineTo(q[6], q[7]); path.close()
        }
        canvas.drawPath(path, edge)
        canvas.drawPath(path, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) { paint.alpha = alpha; edge.alpha = alpha * 0x8C / 255; invalidateSelf() }
    override fun setColorFilter(colorFilter: ColorFilter?) { paint.colorFilter = colorFilter; invalidateSelf() }
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}
