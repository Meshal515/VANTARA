package com.vantara.plugins.translation

import java.io.File
import javax.imageio.ImageIO

/** المرحلة السريعة وحدها على مجلد صفحات: زمن كل خطوة ونص كل منطقة. الوسائط: <repo> <models> <pages> <out> [تكرار] */
internal fun loadRgb(f: File): RgbImage {
    val im = ImageIO.read(f); val w = im.width; val h = im.height
    val px = im.getRGB(0, 0, w, h, null, 0, w); val out = ByteArray(w * h * 3)
    for (i in px.indices) { out[i * 3] = (px[i] shr 16).toByte(); out[i * 3 + 1] = (px[i] shr 8).toByte(); out[i * 3 + 2] = px[i].toByte() }
    return RgbImage(w, h, out)
}
internal fun boxJson(b: Box) = "[${b.x1},${b.y1},${b.x2},${b.y2}]"
internal fun quickJson(r: QuickRegion) = "{\"id\":${q(r.id)},\"box\":${boxJson(r.box)},\"area\":${boxJson(r.area)},\"shape\":${q(if (r.ellipse) "ellipse" else "rect")},\"flat\":${r.flat},\"kind\":${q(r.kind)},\"status\":${q(r.status)},\"conf\":${r.confidence},\"score\":${r.score},\"fill\":${r.fillHex?.let { q(it) }},\"ink\":${q(r.inkHex)},\"glyphHeight\":${r.glyphHeight},\"eyes\":${r.needsEyes},\"note\":${q(r.note)},\"unclaimed\":${r.unclaimed},\"lines\":[${r.lines.joinToString(",") { boxJson(it) }}],\"lineConf\":[${r.lineReads.joinToString(",") { "[${q(it.text)},${it.confidence}]" }}],\"source\":${q(r.source)}}"

internal fun benchJpeg(img: RgbImage): ByteArray {
    val b = java.awt.image.BufferedImage(img.width, img.height, java.awt.image.BufferedImage.TYPE_INT_RGB)
    for (y in 0 until img.height) for (x in 0 until img.width) b.setRGB(x, y, (img.r(x, y) shl 16) or (img.g(x, y) shl 8) or img.b(x, y))
    val w = javax.imageio.ImageIO.getImageWritersByFormatName("jpeg").next(); val o = java.io.ByteArrayOutputStream()
    w.output = javax.imageio.ImageIO.createImageOutputStream(o)
    w.write(null, javax.imageio.IIOImage(b, null, null), w.defaultWriteParam.apply { compressionMode = javax.imageio.ImageWriteParam.MODE_EXPLICIT; compressionQuality = .82f }); w.dispose()
    return o.toByteArray()
}

object QuickBench {
    @JvmStatic fun main(args: Array<String>) {
        val models = File(args[1]); val out = File(args[3]).apply { mkdirs() }; val times = args.getOrNull(4)?.toInt() ?: 3
        val det = Detector(File(models, "rtdetr-v4-s_int8.onnx")); val careful = LatinOcr(File(models, "ppocrv5-en-rec.onnx"), File(models, "ppocrv5-en-dict.txt"), quick = true)
        val assets = File(args[0], "android/app/src/main/assets/translation")
        val fast = when (args.getOrNull(5)) { "v5" -> careful; else -> LatinOcr(File(assets, "ppocrv6-tiny-latin.onnx"), File(assets, "ppocrv6-tiny-latin.txt"), quick = true) }
        val ocr = QuickReader.Readers(fast, careful)
        val pages = File(args[2]).listFiles()!!.filter { it.extension == "jpg" || it.extension == "png" }.sortedBy { it.name.drop(1).substringBefore("_").toIntOrNull() ?: 0 }
        val rows = ArrayList<String>(); val contract = org.json.JSONObject()
        println("page\tdetect\tsweepWait\tsweepOcr\tink\tocr\ttotal\tlines\tregions\tflat\tcareful")
        for (f in pages) {
            val img = loadRgb(f); var best = Perf(); var bestMs = Double.MAX_VALUE; var last: QuickPage? = null
            val px = object : PagePixels { override val width = img.width; override val height = img.height; override fun window(b: Box) = if (b.h == img.height) img else img.crop(b.x1, b.y1, b.x2, b.y2) }
            repeat(times + 1) { rep ->
                val p = Perf(); val t = System.nanoTime(); last = QuickReader.page(px, f.name, det, ocr, p); val ms = (System.nanoTime() - t) / 1e6
                if (rep > 0 && ms < bestMs) { bestMs = ms; best = p }
            }
            val r = last!!.regions; val m = best.millis()
            println("${f.name}\t${m["detect"]}\t${m["missingSweep"]}\t${m["missingOcr"]}\t${m["quickInk"]}\t${m["quickOcr"]}\t${bestMs.toInt()}\t${r.sumOf { it.lines.size }}\t${r.size}\t${r.count { it.flat }}\t${best.counts["ocrCareful"]}")
            contract.put(f.nameWithoutExtension, last!!.json { sheet -> benchJpeg(sheet).also { bytes -> File(out, f.nameWithoutExtension + ".sheet.jpg").writeBytes(bytes); println("  ورقة: ${sheet.width}×${sheet.height} ${bytes.size / 1024}KB لـ${r.count { x -> x.needsEyes }} منطقة") } })
            // ما يراه القارئ فوق المتدرّج قبل العربي: التغطية ممدودة ومقصوصة على الأسطر
            r.filter { it.cover != null && it.flat }.takeIf { it.isNotEmpty() }?.let { soft ->
                val shown = img.copy()
                for (x in soft) { val b = x.coverBox!!; val big = x.cover!!.resize(b.w, b.h); val pad = maxOf(3, x.glyphHeight / 5); val m = ByteMask(img.width, img.height)
                    for (l in x.lines) m.fillRect(maxOf(0, l.x1 - pad), maxOf(0, l.y1 - pad), minOf(img.width, l.x2 + pad), minOf(img.height, l.y2 + pad)); shown.paste(big, b.x1, b.y1, m) }
                File(out, f.nameWithoutExtension + ".covered.jpg").writeBytes(benchJpeg(shown))
            }
            for (x in r.filter { it.flat }) { val m = x.ink.unpack(); val g = (x.glyphHeight * 0.2f).toInt(); var out = 0
                for (yy in 0 until m.height) for (xx in 0 until m.width) if (m[xx, yy].toInt() != 0 && x.lines.none { x.ink.x0 + xx in it.x1 - g until it.x2 + g && x.ink.y0 + yy in it.y1 - g until it.y2 + g }) out++
                if (out > 0) println("  حبر خارج الأسطر: $out px في «${x.source}»") }
            rows.add("{\"page\":${q(f.name)},\"w\":${img.width},\"h\":${img.height},\"ms\":$bestMs,\"regions\":[${r.joinToString(",") { quickJson(it) }}]}")
        }
        File(out, "contract.json").writeText(contract.toString(1))
        File(out, "quick.json").writeText("[" + rows.joinToString(",\n") + "]")
    }
}
