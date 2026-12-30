package com.vantara.plugins.translation

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtSession
import java.io.File
import kotlin.math.ceil

data class OcrLine(val box: Box, val text: String, val confidence: Float)
data class OcrResult(val text: String, val confidence: Float, val lines: List<OcrLine>, val failedLines: Int = 0, val retriedLines: Int = 0)

/** [weakest]: أضعف حرف في السطر. الخطأ عادةً في حرف واحد لا يُنزل المتوسط (MURIM ← MIRIM بمتوسط 0.96). */
data class LineRead(val text: String, val confidence: Float, val weakest: Float)

/**
 * قراءة النص اللاتيني سطرًا سطرًا: PP-OCRv5 mobile rec (CTC).
 * الأسطر تُشتق من الإسقاط الأفقي لقناع الحروف داخل صندوق النص.
 */
class LatinOcr private constructor(private val session: OrtSession, private val chars: List<String>, private val work: InferenceWork) {
    constructor(model: File, dict: File, work:InferenceWork=InferenceWork.HEAVY, quick:Boolean=false) : this(
        Ort.open(model, threads = 2, engine=if(quick) Ort.QUICK_LINE else if(work==InferenceWork.CONFIRM) Ort.Engine("confirm-lane",1,2,spin=false) else null),
        dict.readLines(Charsets.UTF_8), work)

    /** نموذج مرفق في الـAPK: القارئ الصغير ([QuickReader.Readers.fast]). */
    constructor(model: ByteArray, dict: List<String>) : this(Ort.open(model, Ort.QUICK_LINE), dict, InferenceWork.HEAVY)

    private val plain = listOf("") + chars
    private val withSpace = plain + " "
    private val inputName = session.inputNames.first()
    private val height = 48

    /** أسطر النص من الإسقاط الأفقي لقناع الحروف داخل الصندوق. */
    fun splitLines(glyph: ByteMask, box: Box, minGap: Int = 3): List<Box> {
        val rows = IntArray(box.h)
        for (y in 0 until box.h) {
            var n = 0
            val yy = box.y1 + y
            if (yy < 0 || yy >= glyph.height) continue
            for (x in maxOf(0, box.x1) until minOf(glyph.width, box.x2)) if (glyph[x, yy].toInt() != 0) n++
            rows[y] = n
        }
        val spans = ArrayList<IntArray>()
        var inside = false; var start = 0; var gap = 0
        for (y in rows.indices) {
            if (rows[y] > 0) { if (!inside) { inside = true; start = y }; gap = 0 }
            else if (inside) { gap++; if (gap >= minGap) { spans.add(intArrayOf(start, y - gap + 1)); inside = false } }
        }
        if (inside) spans.add(intArrayOf(start, rows.size))
        val heights = spans.map { it[1] - it[0] }.sorted()
        val typical = if (heights.isEmpty()) 0 else heights[heights.size / 2]
        val out = ArrayList<Box>()
        for ((a, b) in spans.map { it[0] to it[1] }) {
            if (b - a < maxOf(4, (typical * 0.35).toInt())) continue
            var x0 = Int.MAX_VALUE; var x1 = -1
            for (y in a until b) for (x in maxOf(0, box.x1) until minOf(glyph.width, box.x2)) if (glyph[x, box.y1 + y].toInt() != 0) { if (x < x0) x0 = x; if (x > x1) x1 = x }
            if (x1 < 0) continue
            out.add(Box(x0, box.y1 + a, x1 + 1, box.y1 + b))
        }
        return out
    }

    /** يقرأ سطرًا واحدًا (قطعة RGB). يرجع النص ومتوسط ثقة الحروف. */
    fun recognize(line: RgbImage): Pair<String, Float> = recognize(line) { Ort.run(session, it, work = work) }.let { it.text to it.confidence }

    /** كما [recognize] بلا قفل الحساب لكل سطر: المنادي ([QuickReader]) يملك القفل للصفحة كلها ويقرأ أسطرها معًا. */
    fun recognizeRaw(line: RgbImage): LineRead = recognize(line) { inputs ->
        try { session.run(inputs) } finally { inputs.values.forEach { it.close() } }
    }

    private inline fun recognize(line: RgbImage, run: (Map<String, OnnxTensor>) -> OrtSession.Result): LineRead {
        if (line.width < 4 || line.height < 4) return LineRead("", 0f, 0f)
        val w = maxOf(16, ceil(height * line.width.toFloat() / line.height).toInt())
        val small = line.resize(w, height)
        // BGR وتطبيع إلى [-1,1]: النموذج مدرَّب على ترتيب OpenCV
        val plane = w * height
        val x = FloatArray(3 * plane)
        for (i in 0 until plane) {
            x[i] = (small.data[i * 3 + 2].toInt() and 0xff) / 127.5f - 1f
            x[plane + i] = (small.data[i * 3 + 1].toInt() and 0xff) / 127.5f - 1f
            x[2 * plane + i] = (small.data[i * 3].toInt() and 0xff) / 127.5f - 1f
        }
        return run(mapOf(inputName to Ort.tensor(x, 1, 3, height.toLong(), w.toLong()))).use { res ->
            // المخزن مباشرة: `.value` كان ينسخ T×C إلى صفوف Java لكل سطر
            val out = res[0] as OnnxTensor
            val steps = out.info.shape[1].toInt(); val c = out.info.shape[2].toInt()
            decode(FloatArray(steps * c).also { out.floatBuffer.get(it) }, steps, c)
        }
    }

    /** CTC: أعلى صنف لكل خطوة بلا تكرار ولا فراغ. الخرج احتمالات أو لوغاريتمية. */
    private fun decode(flat: FloatArray, steps: Int, c: Int): LineRead {
        val vocab = if (c == chars.size + 2) withSpace else plain
        val sb = StringBuilder(); var sum = 0.0; var n = 0; var last = -1; var weakest = 1.0
        for (t in 0 until steps) {
            val o = t * c
            var best = 0; var bestV = flat[o]; var low = bestV
            for (i in 1 until c) { val v = flat[o + i]; if (v > bestV) { bestV = v; best = i }; if (v < low) low = v }
            if (best != 0 && best != last && best < vocab.size) {
                val p = if (low < 0f || bestV > 1f) {
                    var e = 0.0; for (i in 0 until c) e += Math.exp((flat[o + i] - bestV).toDouble()); 1.0 / e
                } else bestV.toDouble()
                sum += p; if (p < weakest) weakest = p
                sb.append(vocab[best]); n++
            }
            last = best
        }
        return if (n == 0) LineRead("", 0f, 0f) else LineRead(sb.toString().trim(), (sum / n).toFloat(), weakest.toFloat())
    }

    /** أسطر معروفة الأماكن، بإعادة محدودة لما ضعف ([OcrRecovery]). */
    fun read(img: RgbImage, lines: List<Box>, pad: Int = 4): OcrResult = OcrRecovery.read(lines, pad) { line, margin ->
        recognize(img.crop(maxOf(0, line.x1 - margin), maxOf(0, line.y1 - margin), minOf(img.width, line.x2 + margin), minOf(img.height, line.y2 + margin)))
    }

    fun read(img: RgbImage, glyph: ByteMask, box: Box, pad: Int = 4): OcrResult = read(img, splitLines(glyph, box), pad)

    fun close() = session.close()
}
