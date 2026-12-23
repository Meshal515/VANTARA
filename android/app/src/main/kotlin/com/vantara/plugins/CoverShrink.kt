package com.vantara.plugins

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream

/**
 * غلافٌ يُحفظ بحجم البطاقة لا بحجم الطباعة. بعض المصادر (Team-X) تنشر أغلفة
 * أصلية بميغابايتين؛ الملف المحفوظ كما هو يبطئ فكّه في كل شبكة ويتجاوز مهلة
 * العرض، فيظهر الحرف مكان غلافٍ نزل فعلًا. ما فوق [LIMIT_BYTES] وأعرض من
 * [TARGET_WIDTH] يُصغَّر مرة واحدة عند الحفظ.
 */
object CoverShrink {
    const val TARGET_WIDTH = 600
    const val LIMIT_BYTES = 300_000

    /** شريط بعرض صغير وطول هائل (600×30000) يحجز 72MB إن فُكّ كاملًا؛ السقف 16MB لأي صورة. */
    private const val MAX_PIXELS = 4_000_000L

    /** أكبر قوة لاثنين تُبقي العرض ≥ [target]، وتزيد حتى لا يتجاوز المفكوك [MAX_PIXELS]. 1 = بلا تصغير. */
    fun sampleFor(width: Int, height: Int = 0, target: Int = TARGET_WIDTH): Int {
        var sample = 1
        while (width / (sample * 2) >= target) sample *= 2
        while ((width / sample).toLong() * (height / sample) > MAX_PIXELS) sample *= 2
        return sample
    }

    internal fun targetHeight(width: Int, height: Int, targetWidth: Int = TARGET_WIDTH): Int {
        if (width <= 0 || height <= 0) return 1
        return ((height.toLong() * targetWidth) / width).toInt().coerceAtLeast(1)
    }

    /** `null` = احفظ الأصل كما هو (صغير، أو GIF متحرك، أو لا يُفكّ، أو لا يربح التصغير شيئًا). */
    fun shrink(bytes: ByteArray): Pair<ByteArray, String>? {
        if (bytes.size <= LIMIT_BYTES) return null
        if (bytes.size >= 4 && bytes[0] == 'G'.code.toByte() && bytes[1] == 'I'.code.toByte() && bytes[2] == 'F'.code.toByte() && bytes[3] == '8'.code.toByte()) {
            return null
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val sample = sampleFor(bounds.outWidth, bounds.outHeight)
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val scaled = if (decoded.width > TARGET_WIDTH * 3 / 2) {
            Bitmap.createScaledBitmap(decoded, TARGET_WIDTH, targetHeight(decoded.width, decoded.height), true).also { if (it !== decoded) decoded.recycle() }
        } else decoded
        return try {
            val out = ByteArrayOutputStream()
            val alpha = scaled.hasAlpha()
            @Suppress("DEPRECATION")
            val format = if (alpha) Bitmap.CompressFormat.WEBP else Bitmap.CompressFormat.JPEG
            scaled.compress(format, 85, out)
            val small = out.toByteArray()
            if (small.size in 1 until bytes.size) small to (if (alpha) "image/webp" else "image/jpeg") else null
        } finally {
            scaled.recycle()
        }
    }
}
