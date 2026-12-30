package com.vantara.plugins.translation

import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/** فصل من صفحات المجلد مكررة: ثوانٍ لكل صفحة بصفحة واحدة أو صفحتين معًا كما في الإضافة. الوسائط: <repo> <models> <pages> <out> [صفحات] [معًا] */
object ChapterBench {
    @JvmStatic fun main(args: Array<String>) {
        val out = File(args[3]).apply { mkdirs() }; val ctx = benchContext(File(args[0]), File(args[1]), out)
        val files = File(args[2]).listFiles()!!.filter { it.extension == "jpg" }.sortedBy { it.name }
        val count = args.getOrNull(4)?.toInt() ?: 33
        for (parallel in (args.getOrNull(5) ?: "1,2").split(",").map { it.toInt() }) {
            val pl = Pipeline(ctx, ModelStore(ctx), InferenceWork.CONFIRM)
            for (f in files) pl.quick(pl.open(f, Perf()), Perf())
            val pool = Executors.newFixedThreadPool(parallel); val t = System.nanoTime()
            val jobs = (0 until count).map { i -> pool.submit(Callable {
                val f = files[i % files.size]; val p = Perf(); val o = pl.open(f, p)
                pl.quick(Pipeline.Opened("${o.hash}-$i", BitmapPages.pixels(f), null), p)
            }) }
            jobs.forEach { it.get() }; pool.shutdown()
            val s = (System.nanoTime() - t) / 1e9
            println("parallel=$parallel pages=$count total=${"%.1f".format(s)}s perPage=${"%.0f".format(s * 1000 / count)}ms")
            pl.unload()
        }
    }
}
internal object BitmapPages {
    fun pixels(f: File): PagePixels { val img = loadRgb(f); return object : PagePixels { override val width = img.width; override val height = img.height; override fun window(b: Box) = if (b.h == img.height) img else img.crop(b.x1, b.y1, b.x2, b.y2) } }
}
