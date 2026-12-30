package com.vantara.plugins.translation

import org.json.JSONArray
import org.json.JSONObject
import java.util.zip.Deflater
import java.util.zip.Inflater

/** قناع نافذة مضغوط: فصل من 100 صفحة يبقى كله في ذاكرة صغيرة حتى يأتي دور تبييضه. */
internal class MaskBlob private constructor(val x0: Int, val y0: Int, val w: Int, val h: Int, private val data: ByteArray) {
    val bytes get() = data.size

    fun unpack(): ByteMask {
        val out = ByteArray(w * h)
        val inf = Inflater(true)
        try {
            inf.setInput(data)
            var n = 0
            while (n < out.size && !inf.finished()) {
                val k = inf.inflate(out, n, out.size - n)
                if (k == 0 && (inf.needsInput() || inf.needsDictionary())) break
                n += k
            }
        } finally { inf.end() }
        return ByteMask(w, h, out)
    }

    /** ينسخ القناع في قناع مبدؤه (ox, oy) بإحداثيات الصفحة. */
    fun into(target: ByteMask, ox: Int, oy: Int): ByteMask {
        val m = unpack()
        for (y in 0 until h) {
            val ty = y0 + y - oy
            if (ty < 0 || ty >= target.height) continue
            for (x in 0 until w) {
                val tx = x0 + x - ox
                if (tx in 0 until target.width && m.data[y * w + x].toInt() != 0) target.data[ty * target.width + tx] = 1
            }
        }
        return target
    }

    companion object {
        fun shifted(m: MaskBlob, dy: Int) = MaskBlob(m.x0, m.y0 + dy, m.w, m.h, m.data)
        fun of(m: ByteMask, x0: Int, y0: Int): MaskBlob {
            val def = Deflater(Deflater.BEST_SPEED, true)
            try {
                def.setInput(m.data)
                def.finish()
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(8192)
                while (!def.finished()) out.write(buf, 0, def.deflate(buf))
                return MaskBlob(x0, y0, m.width, m.height, out.toByteArray())
            } finally { def.end() }
        }
    }
}

/** منطقة من المرحلة السريعة. الإحداثيات بكسلات الملف الأصلي. */
internal class QuickRegion(
    val id: String,
    /** صندوق الكاشف: منه المعرّف. */
    val detected: Box,
    val label: String,
    val box: Box,
    val holder: Box?,
    val score: Float,
    val kind: String,
    val source: String,
    val confidence: Float,
    val failedLines: Int,
    val retriedLines: Int,
    val status: String,
    val flat: Boolean,
    val area: Box,
    val ellipse: Boolean,
    val paper: IntArray?,
    val inkColor: IntArray,
    val inkLight: Boolean,
    val glyphHeight: Int,
    val lineReads: List<OcrLine>,
    val unclaimed: Int,
    /** لماذا ليست مسطّحة (للقياس). */
    val note: String,
    val ink: MaskBlob,
    val bubble: MaskBlob?,
    /** أسلوب الخطّاط من بكسلات الأصل (العقد 5). */
    val style: BubbleStyle?,
    /** تعبر حد صورتين ([QuickSeam]): هنا نصفها، ونصها ومكان عربيها كاملان. */
    val shared: Boolean = false,
) {
    val lines get() = lineReads.map { it.box }
    val fillHex get() = paper?.let { hex(it) }
    val inkHex get() = hex(inkColor)
    /** العقد 2 في مكتب الترجمة. */
    fun json(pageHeight: Int): JSONObject = JSONObject().put("id", id).put("source", source).put("kind", kind).put("status", status)
        .put("confidence", Math.round(confidence * 1000) / 1000.0).put("score", Math.round(score * 1000) / 1000.0)
        .put("box", array(box)).put("area", array(area)).put("shape", if (ellipse) "ellipse" else "rect").put("flat", flat)
        // صناديق الأسطر: الطبقة تغطي كل سطر وحده، فلا تأكل زوايا الصندوق إطار الفقاعة
        .put("lines", JSONArray().also { a -> lines.forEach { a.put(array(it)) } })
        .put("fill", fillHex ?: JSONObject.NULL).put("ink", inkHex).put("inkLight", inkLight).put("glyphHeight", glyphHeight)
        .put("ocrFailedLines", failedLines).put("ocrRetriedLines", retriedLines).apply { style?.let { put("style", it.json()) }; if (shared) put("shared", true) else QuickSeam.edgeOf(this@QuickRegion, pageHeight)?.let { put("edge", it) } }
    private fun array(b: Box) = JSONArray().put(b.x1).put(b.y1).put(b.x2).put(b.y2)
    private fun hex(c: IntArray) = "#%06x".format((c[0] shl 16) or (c[1] shl 8) or c[2])
}

/** صفحة قُرئت بالمرحلة السريعة؛ تكفي وحدها للتبييض والرسم لاحقًا. */
internal class QuickPage(val pageHash: String, val width: Int, val height: Int, val regions: List<QuickRegion>, val detections: List<Detection>, val coverageUnknown: Int) {
    val textless get() = regions.none { it.status == "pending" }
    fun json(): JSONObject = JSONObject().put("pageHash", pageHash).put("width", width).put("height", height).put("textless", textless)
        .put("coverageUnknown", coverageUnknown).put("regions", JSONArray().also { a -> regions.forEach { a.put(it.json(height)) } })
        .put("edges", QuickSeam.edges(this).let { JSONObject().put("top", it.top).put("bottom", it.bottom) })
}

/** بكسلات الملف نافذةً نافذة بمقاسها الأصلي؛ صفحة ويبتون من 15 ألف بكسل لا تُصغَّر ولا تُفرد كلها في الـheap. */
internal interface PagePixels {
    val width: Int
    val height: Int
    fun window(b: Box): RgbImage
}
