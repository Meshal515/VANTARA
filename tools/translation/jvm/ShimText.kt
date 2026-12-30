@file:Suppress("unused", "PackageDirectoryMismatch", "UNUSED_PARAMETER")
package android.text
import android.graphics.Canvas
import android.graphics.Paint
class TextPaint(p: Paint) : Paint(p)
interface Spanned { companion object { const val SPAN_EXCLUSIVE_EXCLUSIVE = 33 } }
class SpannableString(private val s: String) : CharSequence by s, Spanned { fun setSpan(o: Any, a: Int, b: Int, f: Int) = Unit; override fun toString() = s }
class Layout { enum class Alignment { ALIGN_CENTER } }
object TextDirectionHeuristics { val FIRSTSTRONG_RTL = Any() }
class StaticLayout(private val t: CharSequence, private val p: Paint, private val w: Int) {
    fun getLineBaseline(i: Int) = p.textSize.toInt()
    fun draw(c: Canvas) { val q = Paint(p); q.textAlign = Paint.Align.CENTER; c.drawText(t.toString(), w / 2f, p.textSize, q) }
    class Builder(private val t: CharSequence, private val p: Paint, private val w: Int) {
        fun setAlignment(a: Layout.Alignment) = this
        fun setTextDirection(a: Any) = this
        fun setIncludePad(b: Boolean) = this
        fun setMaxLines(n: Int) = this
        fun build() = StaticLayout(t, p, w)
        companion object { fun obtain(t: CharSequence, a: Int, b: Int, p: Paint, w: Int) = Builder(t, p, w) }
    }
}
