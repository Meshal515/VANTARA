package com.vantara.plugins.translation

import java.io.File
import java.util.Random

/**
 * القراءة مقطوعةً = القراءة كاملة؟ كل صفحة تُقص عند كل سطر من أسطر فقاعاتها (في وسطه وبعده)، وتُقرأ الصورتان ثم حدّهما،
 * ويُقارن نص كل فقاعة بنصها في الصورة الكاملة. الوسائط: <repo> <models> <pages> <out> [قصّات لكل صفحة]
 */
object SeamBench {
    private fun crop(img: RgbImage, b: Box) = img.crop(b.x1, b.y1, b.x2, b.y2)
    private fun px(img: RgbImage) = object : PagePixels { override val width = img.width; override val height = img.height; override fun window(b: Box) = crop(img, b) }
    private fun norm(s: String) = s.uppercase().filter { it.isLetterOrDigit() }

    @JvmStatic fun main(args: Array<String>) {
        val models = File(args[1]); val assets = File(args[0], "android/app/src/main/assets/translation")
        val det = Detector(File(models, "rtdetr-v4-s_int8.onnx"))
        val ocr = QuickReader.Readers(LatinOcr(File(assets, "ppocrv6-tiny-latin.onnx"), File(assets, "ppocrv6-tiny-latin.txt"), quick = true), LatinOcr(File(models, "ppocrv5-en-rec.onnx"), File(models, "ppocrv5-en-dict.txt"), quick = true))
        val each = args.getOrNull(4)?.toInt() ?: 6; val rnd = Random(5)
        var cuts = 0; var texts = 0; var before = 0; var after = 0; var pixels = 0; var noise = 0; var ms = 0L; var ran = 0
        for (f in File(args[2]).listFiles()!!.filter { it.extension in setOf("jpg", "png") }.sortedBy { it.name }) {
            val img = loadRgb(f); val whole = QuickReader.page(px(img), "w", det, ocr, Perf()).regions.filter { it.status == "pending" }
            val at = whole.flatMap { r -> r.lines.flatMap { listOf((it.y1 + it.y2) / 2, it.y2 + 2) } }.filter { it in 200..img.height - 200 }.shuffled(rnd).take(each)
            for (y in at) {
                val a = crop(img, Box(0, 0, img.width, y)); val b = crop(img, Box(0, y, img.width, img.height))
                val up = QuickReader.page(px(a), "a", det, ocr, Perf()); val down = QuickReader.page(px(b), "b", det, ocr, Perf())
                val t = System.nanoTime(); val p = Perf(); val j = QuickReader.seam(px(a), up, px(b), down, det, ocr, p); ms += (System.nanoTime() - t) / 1_000_000; if (p.counts["seams"] != null) ran++
                cuts++
                fun said(x: QuickPage, z: QuickPage) = (x.regions + z.regions).filter { it.status == "pending" }.map { norm(it.source) }.toSet()
                val alone = said(up, down); val joined = if (j == null) alone else said(j.above, j.below)
                for (r in whole.filter { it.box.y1 < y && it.box.y2 > y }) {
                    texts++; val n = norm(r.source)
                    fun near(s: Set<String>) = s.any { QuickReader.alike(it, n) }
                    if (near(alone)) before++
                    if (near(joined)) after++ else println("  ${f.name}@$y «${r.source}» ← ${(j?.let { it.above.regions + it.below.regions } ?: (up.regions + down.regions)).filter { q -> q.source.isNotEmpty() && r.source.split(" ").any { w -> w.length > 3 && w in q.source } }.map { it.source }} seams=${p.counts}")
                    // كل حبر النص يُمسح في صورته
                    val pages = j ?: continue
                    val m = r.ink.unpack()
                    for (yy in 0 until m.height) for (xx in 0 until m.width) if (m[xx, yy].toInt() != 0) {
                        val gy = r.ink.y0 + yy; val gx = r.ink.x0 + xx; val (page, ly) = if (gy < y) pages.above to gy else pages.below to gy - y
                        pixels++
                        if (page.regions.none { q -> q.lines.any { l -> val g = q.glyphHeight / 5 + 1; gx in l.x1 - g until l.x2 + g && ly in l.y1 - g until l.y2 + g } }) noise++
                    }
                }
            }
        }
        // صفحات لا علاقة بينها: لا يُربط آخر واحدة بأول أخرى
        val pages = File(args[2]).listFiles()!!.filter { it.extension in setOf("jpg", "png") }.sortedBy { it.name }.map { it.name to loadRgb(it) }.map { (n, i) -> n to crop(i, Box(0, 101, i.width, i.height - 1)) }
        var pairs = 0; val wrong = ArrayList<String>()
        for ((n, a) in pages) for ((m, b) in pages) if (n != m && a.width == b.width) { pairs++; if (QuickSeam.continues(a, b)) wrong.add("$n+$m") }
        println("أزواج مستقلة $pairs · قيل إنها متصلة ${wrong.size} $wrong")
        println("قصّات $cuts · نصوص مقطوعة $texts · صحيحة بلا ربط $before · صحيحة مع الربط $after · حبر خارج الغطاء $noise/$pixels · حدود قُرئت $ran · ${ms / maxOf(1, ran)}ms للحد")
    }
}
