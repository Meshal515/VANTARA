package com.vantara.plugins.translation

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.io.File
import java.nio.FloatBuffer

/**
 * جلسات ONNX Runtime: واحدة لكل نموذج، تُفتح عند أول استعمال وتبقى.
 *
 * CPU مع XNNPACK حين يتوفر (ARM يستفيد منه في الالتفافات)؛ NNAPI لا يُفعَّل
 * افتراضيًا لأن دقة ConvTranspose وResize فيه تختلف بين الأجهزة، وناتج
 * مختلف بين جوالين لنفس الصفحة أسوأ من ثوانٍ أكثر.
 */
object Ort {
    val env: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }

    /**
     * إعداد المحرك: خيوط ONNX Runtime، وخيوط XNNPACK (0 = بلاه)، وهل تدور الخيوط
     * الفارغة. «قِس إعدادات المحرك» يقارنها على الجوال نفسه (الزمن والناتج).
     */
    data class Engine(val name: String, val ortThreads: Int, val xnnThreads: Int, val spin: Boolean = true, val nnapi: Boolean = false)

    // XNNPACK owns the heavy intra-op pool. A second 4-thread ORT pool on the
    // same session multiplied runnable workers and amplified S23 contention.
    val CURRENT = Engine("current", 1, 4, spin = false)
    /**
     * Models whose graph has symbolic H/W (BubbleSeg `model_dynamic`, LaMa dynamic, CTD
     * after [CtdDynamicModel]). ORT 1.20's XNNPACK EP only claims a Conv when C/H/W are
     * known at load (`ConvBase::IsOnnxNodeSupported`), so under [CURRENT] every Conv of
     * these graphs silently fell back to the CPU EP with a single intra-op thread. They
     * get the 4-thread CPU pool instead; no XNNPACK pool is created for them, so the
     * runnable worker count is the same as before.
     */
    val DYNAMIC = Engine("dynamic-cpu", 4, 0, spin = false)
    /** قراءة سطر في المرحلة السريعة: خيط واحد للجلسة، والتوازي بين الأسطر ([QuickReader.PARALLEL]). */
    val QUICK_LINE = Engine("quick-line", 1, 0, spin = false)
    private val lanes = InferenceLanes()

    /** دور القراءة لمجموعة نداءات صغيرة معًا (أسطر صفحة واحدة): دور واحد بأولوية الصفحة بدل دور لكل سطر. */
    fun <T> reading(block: () -> T): T = lanes.run(InferenceWork.READ, budget.get(), block)

    fun open(file: File, threads: Int = 4, engine: Engine? = null): OrtSession {
        val e = engine ?: if (threads >= 4) CURRENT else Engine("default", threads, threads, spin = false)
        return open(e) { opts -> env.createSession(file.absolutePath, opts) }
    }

    fun open(model: ByteArray, engine: Engine): OrtSession = open(engine) { opts -> env.createSession(model, opts) }

    private fun open(e: Engine, create: (OrtSession.SessionOptions) -> OrtSession): OrtSession {
        return OrtSession.SessionOptions().use { opts ->
        opts.setIntraOpNumThreads(e.ortThreads)
        opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
        // أرقام دون الطبيعية: كبّلت CTD على صفحات أبيض وأسود ×28 على x86 (60 ث ← 2.1 ث، والناتج نفسه). على ARM لم يُقس.
        opts.addConfigEntry("session.set_denormal_as_zero", "1")
        if (!e.spin) opts.addConfigEntry("session.intra_op.allow_spinning", "0")
        if (e.nnapi) opts.addNnapi()
        if (!e.nnapi && e.xnnThreads > 0) runCatching { opts.addXnnpack(mapOf("intra_op_num_threads" to e.xnnThreads.toString())) }
        create(opts)
        }
    }

    private val budget = ThreadLocal<InferenceBudget?>()
    private val deadlines = Executors.newSingleThreadScheduledExecutor { task -> Thread(task, "translation-deadline").apply { isDaemon = true } }

    fun checkBudget() { budget.get()?.check() }
    fun <T> withBudget(owner: InferenceBudget, block: () -> T): T {
        val previous = budget.get()
        budget.set(owner)
        try { owner.check(); return block() } finally { budget.set(previous) }
    }

    /** Own input tensors even on run failure; Result remains owned by the caller's use block. */
    fun run(session: OrtSession, inputs: Map<String, OnnxTensor>, heavy: Boolean = true, work:InferenceWork = if(heavy) InferenceWork.HEAVY else InferenceWork.DETECT, timed: ((Long) -> Unit)? = null): OrtSession.Result {
        var options: OrtSession.RunOptions? = null
        var registration: AutoCloseable? = null
        var timer: java.util.concurrent.ScheduledFuture<*>? = null
        try {
            checkBudget()
            val active = OrtSession.RunOptions().also { options = it }
            val owner = budget.get()
            if (owner != null) {
                registration = owner.attach { active.setTerminate(true) }
                timer = deadlines.schedule({ owner.cancel() }, owner.remainingMs(), TimeUnit.MILLISECONDS)
            }
            return lanes.run(work,owner) {
                checkBudget()
                // زمن النموذج وحده بلا انتظار الدور
                val began = System.nanoTime()
                session.run(inputs, active).also { timed?.invoke(System.nanoTime() - began) }
            }
        } finally {
            timer?.cancel(false)
            registration?.close()
            options?.close()
            inputs.values.distinct().forEach { it.close() }
        }
    }

    /** مصفوفة NCHW عائمة → موتّر. */
    fun tensor(data: FloatArray, vararg shape: Long): OnnxTensor =
        OnnxTensor.createTensor(env, FloatBuffer.wrap(data), shape)

    fun tensor(data: LongArray, vararg shape: Long): OnnxTensor =
        OnnxTensor.createTensor(env, java.nio.LongBuffer.wrap(data), shape)
}

/**
 * صورة RGB في ذاكرة مسطّحة (بايت لكل قناة)، مع تحويلات إلى موتّرات النماذج.
 * `Bitmap` أندرويد يبقى عند الحواف (فكّ، ترميز، رسم)؛ الحسابات هنا على المصفوفات.
 */
class RgbImage(val width: Int, val height: Int, val data: ByteArray) {
    init {
        require(data.size == width * height * 3) { "rgb size mismatch" }
    }

    fun r(x: Int, y: Int): Int = data[(y * width + x) * 3].toInt() and 0xff
    fun g(x: Int, y: Int): Int = data[(y * width + x) * 3 + 1].toInt() and 0xff
    fun b(x: Int, y: Int): Int = data[(y * width + x) * 3 + 2].toInt() and 0xff

    fun copy(): RgbImage = RgbImage(width, height, data.copyOf())

    /** الصورة مُدارة [degrees] حول وسطها، وما خرج عنها يُمدّ من حافتها: كلام مائل يُقرأ مستويًا. */
    fun turned(degrees: Int): RgbImage {
        val t = Math.toRadians(degrees.toDouble()); val c = Math.cos(t); val s = Math.sin(t); val w = (width * Math.abs(c) + height * Math.abs(s)).toInt().coerceAtLeast(1); val h = (width * Math.abs(s) + height * Math.abs(c)).toInt().coerceAtLeast(1)
        val out = ByteArray(w * h * 3)
        for (y in 0 until h) for (x in 0 until w) { val dx = x - w / 2.0; val dy = y - h / 2.0
            val from = (Math.round(dy * c - dx * s + height / 2.0).toInt().coerceIn(0, height - 1) * width + Math.round(dx * c + dy * s + width / 2.0).toInt().coerceIn(0, width - 1)) * 3; val to = (y * w + x) * 3
            out[to] = data[from]; out[to + 1] = data[from + 1]; out[to + 2] = data[from + 2] }
        return RgbImage(w, h, out)
    }

    fun crop(x0: Int, y0: Int, x1: Int, y1: Int): RgbImage {
        val w = x1 - x0
        val h = y1 - y0
        val out = ByteArray(w * h * 3)
        for (y in 0 until h) System.arraycopy(data, ((y0 + y) * width + x0) * 3, out, y * w * 3, w * 3)
        return RgbImage(w, h, out)
    }

    /**
     * يلصق القطعة ويرجع عدد البكسلات التي تغيّرت فعليًا. هذا ليس قياسًا تجميليًا:
     * مسار التبييض يستعمله ليفرّق بين «شغّلنا LaMa» و«LaMa لم يغيّر شيئًا».
     */
    fun paste(sub: RgbImage, x0: Int, y0: Int, where: ByteMask? = null): Int {
        var changed = 0
        for (y in 0 until sub.height) {
            val yy = y0 + y
            if (yy < 0 || yy >= height) continue
            for (x in 0 until sub.width) {
                val xx = x0 + x
                if (xx < 0 || xx >= width) continue
                if (where != null && where[xx, yy] == 0.toByte()) continue
                val s = (y * sub.width + x) * 3
                val d = (yy * width + xx) * 3
                if (data[d] != sub.data[s] || data[d + 1] != sub.data[s + 1] || data[d + 2] != sub.data[s + 2]) changed++
                data[d] = sub.data[s]
                data[d + 1] = sub.data[s + 1]
                data[d + 2] = sub.data[s + 2]
            }
        }
        return changed
    }

    /** إعادة تحجيم ثنائية الخطية. */
    fun resize(w: Int, h: Int): RgbImage {
        if (w == width && h == height) return copy()
        val out = ByteArray(w * h * 3)
        val sx = width.toFloat() / w
        val sy = height.toFloat() / h
        for (y in 0 until h) {
            val fy = (y + 0.5f) * sy - 0.5f
            val y0 = fy.toInt().coerceIn(0, height - 1)
            val y1 = (y0 + 1).coerceAtMost(height - 1)
            val wy = (fy - y0).coerceIn(0f, 1f)
            for (x in 0 until w) {
                val fx = (x + 0.5f) * sx - 0.5f
                val x0 = fx.toInt().coerceIn(0, width - 1)
                val x1 = (x0 + 1).coerceAtMost(width - 1)
                val wx = (fx - x0).coerceIn(0f, 1f)
                for (c in 0 until 3) {
                    val a = data[(y0 * width + x0) * 3 + c].toInt() and 0xff
                    val b = data[(y0 * width + x1) * 3 + c].toInt() and 0xff
                    val cc = data[(y1 * width + x0) * 3 + c].toInt() and 0xff
                    val d = data[(y1 * width + x1) * 3 + c].toInt() and 0xff
                    val v = (a * (1 - wx) + b * wx) * (1 - wy) + (cc * (1 - wx) + d * wx) * wy
                    out[(y * w + x) * 3 + c] = (v + 0.5f).toInt().coerceIn(0, 255).toByte()
                }
            }
        }
        return RgbImage(w, h, out)
    }

    /** CHW عائم في [0,1]، داخل لوحة `size×size` (تبقى الحواف بلون `pad`). */
    fun toChwPadded(size: Int, pad: Int = 0): Pair<FloatArray, Float> {
        val r = minOf(size.toFloat() / width, size.toFloat() / height)
        val nw = Math.round(width * r)
        val nh = Math.round(height * r)
        val small = resize(nw, nh)
        val out = FloatArray(3 * size * size) { pad / 255f }
        val plane = size * size
        for (y in 0 until nh) for (x in 0 until nw) {
            val s = (y * nw + x) * 3
            val d = y * size + x
            out[d] = (small.data[s].toInt() and 0xff) / 255f
            out[plane + d] = (small.data[s + 1].toInt() and 0xff) / 255f
            out[2 * plane + d] = (small.data[s + 2].toInt() and 0xff) / 255f
        }
        return out to r
    }

    /** CHW عائم في [0,1] بأبعاد الصورة نفسها. */
    fun toChw(): FloatArray {
        val plane = width * height
        val out = FloatArray(3 * plane)
        for (i in 0 until plane) {
            out[i] = (data[i * 3].toInt() and 0xff) / 255f
            out[plane + i] = (data[i * 3 + 1].toInt() and 0xff) / 255f
            out[2 * plane + i] = (data[i * 3 + 2].toInt() and 0xff) / 255f
        }
        return out
    }

    fun gray(): ByteArray {
        val out = ByteArray(width * height)
        for (i in out.indices) {
            val r = data[i * 3].toInt() and 0xff
            val g = data[i * 3 + 1].toInt() and 0xff
            val b = data[i * 3 + 2].toInt() and 0xff
            out[i] = ((299 * r + 587 * g + 114 * b) / 1000).toByte()
        }
        return out
    }

    companion object {
        fun fromChw(chw: FloatArray, width: Int, height: Int): RgbImage {
            val plane = width * height
            val out = ByteArray(plane * 3)
            for (i in 0 until plane) {
                out[i * 3] = (chw[i] * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
                out[i * 3 + 1] = (chw[plane + i] * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
                out[i * 3 + 2] = (chw[2 * plane + i] * 255f + 0.5f).toInt().coerceIn(0, 255).toByte()
            }
            return RgbImage(width, height, out)
        }
    }
}
