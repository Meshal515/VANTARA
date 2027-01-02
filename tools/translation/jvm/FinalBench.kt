package com.vantara.plugins.translation

import java.io.File

/**
 * الخط الجديد كاملًا بكود الجوال: القراءة السريعة ثم التبييض والرسم من نتيجتها، بعربي بديل.
 * الوسائط: <repo> <models> <pages> <out> [deep]. `deep`: كل فقاعة تمر بإعادة المحاولة كأن أثرها بقي (أسوأ حالة لها). الصور في out، والأزمنة وأسباب ما لم يُرسم على الشاشة.
 */
object FinalBench {
    @JvmStatic fun main(args: Array<String>) {
        val out = File(args[3]).apply { mkdirs() }
        val ctx = benchContext(File(args[0]), File(args[1]), out)
        val pages = File(args[2]).listFiles()!!.filter { it.extension == "jpg" || it.extension == "png" }.sortedBy { it.name.drop(1).substringBefore("_").toIntOrNull() ?: 0 }
        val store = ModelStore(ctx)
        val probe = Pipeline(ctx, store, InferenceWork.CONFIRM); val render = Pipeline(ctx, store, InferenceWork.CONFIRM)
        probe.quick(probe.open(pages[0], Perf()), Perf())
        println("page\tquick\tfinal\tregions\twanted\ttranslated\tfailed\tstages")
        for (f in pages) {
            val pq = Perf(); val pf = Perf()
            var t = System.nanoTime(); var page = probe.quick(probe.open(f, pq), pq); val tq = (System.nanoTime() - t) / 1_000_000
            if (args.getOrNull(4) == "deep") {
                val before = page; page = render.deepen(f, page, pq, page.regions.filter { it.status == "pending" }.associate { it.id to "skipped:residual" })
                for (r in page.regions) { val o = before.regions.firstOrNull { it.id == r.id }; if (o == null || o.source != r.source || o.status != r.status) println("  ${o?.status} «${o?.source}» ← ${r.status} «${r.source}»") }
            }
            val ar = page.regions.filter { it.status == "pending" }.associate { it.id to arabicFor(it.source.ifEmpty { "A ".repeat(maxOf(1, it.lines.sumOf { l -> l.w } / maxOf(it.glyphHeight, ((it.style?.size ?: 0f) * 0.7f).toInt(), 1) / 5)).trim() }) }
            t = System.nanoTime(); val done = render.finish(f, page, ar, File(out, "pages"), pf, emptySet(), Lettering(), cleanOnly = args.getOrNull(4) == "clean"); val tf = (System.nanoTime() - t) / 1_000_000
            // ما يراه القارئ: الصفحة النهائية تُقرأ من جديد؛ كلمة إنجليزية كانت في منطقة رُسمت ثم قُرئت ثانية = بقايا
            val again = probe.quick(probe.open(done.file, Perf()), Perf()); val was = page.regions.filter { it.id in ar && it.id !in done.failed }
            val left = again.regions.flatMap { r -> r.source.uppercase().split(Regex("[^A-Z]+")).filter { it.length >= 3 }.filter { w -> was.any { o -> o.box.iou(r.box) > 0 && o.source.uppercase().split(Regex("[^A-Z]+")).any { it == w || w.length >= 4 && w in it } } } }
            if (left.isNotEmpty()) println("  بقي إنجليزي: $left")
            done.file.copyTo(File(out, f.nameWithoutExtension + ".png"), true)
            File(out, f.nameWithoutExtension + ".json").writeText(page.json { ByteArray(0) }.put("failed", org.json.JSONObject(done.failed as Map<*, *>)).toString())
            println("${f.name}\t$tq\t$tf\t${page.regions.size}\t${ar.size}\t${done.translated}\t${done.failed}\t${pf.millis().entries.sortedByDescending { it.value }.take(6).joinToString(" ") { "${it.key}=${it.value.toInt()}" }} ${pf.counts.filterKeys { it in setOf("fill", "reconstruct", "smooth", "inpaint", "noFit", "residualLatin") }}")
        }
    }
}
