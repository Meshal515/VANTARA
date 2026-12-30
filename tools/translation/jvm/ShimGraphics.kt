@file:Suppress("unused", "PackageDirectoryMismatch", "UNUSED_PARAMETER")
package android.graphics
import android.content.res.AssetManager
import java.awt.BasicStroke
import java.awt.Color
import java.awt.Font
import java.awt.RenderingHints
import java.awt.font.FontRenderContext
import java.awt.font.TextLayout
import java.awt.geom.AffineTransform
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.File
import java.io.OutputStream
import javax.imageio.ImageIO

class Bitmap(internal val im: BufferedImage) {
    enum class Config { ARGB_8888 }
    enum class CompressFormat { JPEG, WEBP, WEBP_LOSSLESS, PNG }
    val width get() = im.width
    val height get() = im.height
    fun hasAlpha() = false
    fun recycle() = Unit
    fun setPixels(px: IntArray, o: Int, s: Int, x: Int, y: Int, w: Int, h: Int) = im.setRGB(x, y, w, h, px, o, s)
    fun getPixels(px: IntArray, o: Int, s: Int, x: Int, y: Int, w: Int, h: Int) { im.getRGB(x, y, w, h, px, o, s) }
    fun compress(f: CompressFormat, q: Int, out: OutputStream): Boolean {
        val rgb = BufferedImage(width, height, BufferedImage.TYPE_INT_RGB)
        rgb.createGraphics().apply { drawImage(im, 0, 0, null); dispose() }
        return ImageIO.write(rgb, if (f == CompressFormat.JPEG) "jpg" else "png", out)
    }
    companion object {
        fun createBitmap(w: Int, h: Int, c: Config) = Bitmap(BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB))
        fun createScaledBitmap(b: Bitmap, w: Int, h: Int, f: Boolean): Bitmap {
            val o = BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB)
            o.createGraphics().apply { setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR); drawImage(b.im, 0, 0, w, h, null); dispose() }
            return Bitmap(o)
        }
    }
}
object BitmapFactory {
    class Options { var inPreferredConfig = Bitmap.Config.ARGB_8888; var inMutable = false; var inJustDecodeBounds = false; var outWidth = 0; var outHeight = 0 }
    fun decodeByteArray(b: ByteArray, o: Int, n: Int, opts: Options? = null): Bitmap? {
        val im = ImageIO.read(ByteArrayInputStream(b, o, n)) ?: return null
        opts?.outWidth = im.width; opts?.outHeight = im.height
        return if (opts?.inJustDecodeBounds == true) null else Bitmap(im)
    }
    fun decodeFile(p: String): Bitmap? = ImageIO.read(File(p))?.let { Bitmap(it) }
}
class BitmapRegionDecoder(private val b: Bitmap) {
    val width get() = b.width
    val height get() = b.height
    fun decodeRegion(r: Rect, o: BitmapFactory.Options): Bitmap? = Bitmap(b.im.getSubimage(r.left, r.top, r.right - r.left, r.bottom - r.top))
    companion object { fun newInstance(b: ByteArray, o: Int, n: Int, s: Boolean) = BitmapRegionDecoder(BitmapFactory.decodeByteArray(b, o, n)!!) }
}
class RectF(val left: Float, val top: Float, val right: Float, val bottom: Float)
open class Shader { enum class TileMode { CLAMP } }
class LinearGradient(val x0: Float, val y0: Float, val x1: Float, val y1: Float, val a: Int, val b: Int, m: Shader.TileMode) : Shader()
class Rect(l: Int = 0, t: Int = 0, r: Int = 0, b: Int = 0) { @JvmField var left = l; @JvmField var top = t; @JvmField var right = r; @JvmField var bottom = b }
class Typeface(internal val f: Font) {
    companion object { const val BOLD = 1; fun createFromAsset(a: AssetManager, p: String) = Typeface(Font.createFont(Font.TRUETYPE_FONT, File(a.root, p))) }
}
open class Paint(flags: Int = 0) {
    enum class Align { CENTER, LEFT, RIGHT }
    enum class Style { FILL, STROKE, FILL_AND_STROKE }
    enum class Join { ROUND }
    var typeface: Typeface? = null
    var textAlign = Align.LEFT
    var isFakeBoldText = false
    var textSize = 12f
    var color = 0xff000000.toInt()
    var style = Style.FILL
    var strokeWidth = 1f
    var strokeJoin = Join.ROUND
    var shader: Shader? = null
    constructor(p: Paint) : this() { typeface = p.typeface; textAlign = p.textAlign; isFakeBoldText = p.isFakeBoldText; textSize = p.textSize; color = p.color; style = p.style; strokeWidth = p.strokeWidth }
    internal fun lay(s: String) = TextLayout(s.ifEmpty { " " }, typeface!!.f.deriveFont(textSize), FontRenderContext(null, true, true))
    fun measureText(s: String): Float = if (s.isEmpty()) 0f else lay(s).advance
    fun getTextBounds(s: String, a: Int, b: Int, r: Rect) {
        val q = lay(s.substring(a, b)).bounds
        r.left = q.minX.toInt(); r.top = Math.floor(q.minY).toInt(); r.right = q.maxX.toInt(); r.bottom = Math.ceil(q.maxY).toInt()
    }
    companion object { const val ANTI_ALIAS_FLAG = 1; const val SUBPIXEL_TEXT_FLAG = 128; const val LINEAR_TEXT_FLAG = 64; const val FILTER_BITMAP_FLAG = 2 }
}
class Canvas(private val b: Bitmap) {
    private fun pen(im: BufferedImage) = im.createGraphics().apply { setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON) }
    private var g = pen(b.im)
    private class Saved(val g: java.awt.Graphics2D, val t: AffineTransform, val veil: BufferedImage?, val alpha: Int)
    private val st = ArrayList<Saved>()
    fun save() { st.add(Saved(g, g.transform, null, 255)) }
    fun saveLayerAlpha(l: Float, t: Float, r: Float, bottom: Float, alpha: Int) {
        val im = BufferedImage(b.width, b.height, BufferedImage.TYPE_INT_ARGB); val keep = g.transform
        st.add(Saved(g, keep, im, alpha)); g = pen(im); g.transform = keep
    }
    fun restore() { val s = st.removeAt(st.size - 1); g = s.g; s.veil?.let { g.transform = AffineTransform(); g.composite = java.awt.AlphaComposite.getInstance(java.awt.AlphaComposite.SRC_OVER, s.alpha / 255f); g.drawImage(it, 0, 0, null); g.composite = java.awt.AlphaComposite.SrcOver }; g.transform = s.t }
    fun rotate(d: Float, x: Float, y: Float) = g.rotate(Math.toRadians(d.toDouble()), x.toDouble(), y.toDouble())
    fun drawBitmap(b: Bitmap, src: Rect?, d: RectF, p: Paint) { g.drawImage(b.im, d.left.toInt(), d.top.toInt(), (d.right - d.left).toInt(), (d.bottom - d.top).toInt(), null) }
    fun skew(x: Float, y: Float) = g.shear(x.toDouble(), y.toDouble())
    fun translate(x: Float, y: Float) = g.translate(x.toDouble(), y.toDouble())
    fun scale(x: Float, y: Float) = g.scale(x.toDouble(), y.toDouble())
    fun drawText(s: String, x: Float, y: Float, p: Paint) {
        if (s.isBlank()) return
        val l = p.lay(s)
        val x0 = when (p.textAlign) { Paint.Align.CENTER -> x - l.advance / 2; Paint.Align.RIGHT -> x - l.advance; else -> x }
        val shape = l.getOutline(AffineTransform.getTranslateInstance(x0.toDouble(), y.toDouble()))
        val sh = p.shader; if (sh is LinearGradient) g.paint = java.awt.GradientPaint(sh.x0, sh.y0, Color(sh.a, true), sh.x1, sh.y1, Color(sh.b, true)) else g.color = Color(p.color, true)
        if (p.style == Paint.Style.STROKE) { g.stroke = BasicStroke(p.strokeWidth, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND); g.draw(shape) } else { g.fill(shape); if (p.style == Paint.Style.FILL_AND_STROKE) { g.stroke = BasicStroke(p.strokeWidth, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND); g.draw(shape) } }
    }
}
