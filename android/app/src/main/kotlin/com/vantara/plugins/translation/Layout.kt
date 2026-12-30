package com.vantara.plugins.translation

import android.graphics.Bitmap

/** نص منضّد: الحجم والأسطر ومركز كل سطر وقاعدته وحدود الكتلة، و[plan] تفاصيل الرسم ([FontCatalog.draw]). */
class TextLayout(val size: Float, val lines: List<String>, val centers: List<FloatArray>, val bounds: Box, val lineBounds: List<Box>, val plan: LetterPlan? = null, val style: BubbleStyle? = null) {
    /** كل ما قد يمسه الرسم: الكتلة وهامشها، وما ينزل ويصعد في لحظة نادرة. */
    val reach: Box = (size / 2).toInt().let { p -> if (plan?.recipe == null) Box(bounds.x1 - p, bounds.y1 - p, bounds.x2 + p, bounds.y2 + p) else Box(bounds.x1 - p * 3, bounds.y1 - p * 3, bounds.x2 + p * 3, bounds.y2 + p * 5) }
}

/** بين بكسلات المعالجة وصورة أندرويد. */
object ArabicLayout {
    fun bitmapOf(img: RgbImage): Bitmap {
        val bmp = Bitmap.createBitmap(img.width, img.height, Bitmap.Config.ARGB_8888)
        val px = IntArray(img.width * img.height)
        for (i in px.indices) px[i] = (0xff shl 24) or ((img.data[i * 3].toInt() and 0xff) shl 16) or ((img.data[i * 3 + 1].toInt() and 0xff) shl 8) or (img.data[i * 3 + 2].toInt() and 0xff)
        bmp.setPixels(px, 0, img.width, 0, 0, img.width, img.height)
        return bmp
    }

    fun rgbOf(bmp: Bitmap): RgbImage {
        val w = bmp.width; val h = bmp.height
        val px = IntArray(w * h)
        bmp.getPixels(px, 0, w, 0, 0, w, h)
        val out = ByteArray(w * h * 3)
        for (i in px.indices) {
            out[i * 3] = (px[i] shr 16).toByte(); out[i * 3 + 1] = (px[i] shr 8).toByte(); out[i * 3 + 2] = px[i].toByte()
        }
        return RgbImage(w, h, out)
    }
}
