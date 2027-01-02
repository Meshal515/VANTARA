package com.vantara.plugins.translation

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Base64

/**
 * الخط على الجهاز، مرحلتان يفصل بينهما نداء Luna من JavaScript:
 *
 *   quick(page)                 → كشف + حبر وأسطر بلا نموذج + قراءة → مناطق بمعرّفات ثابتة ([QuickReader])
 *   finish(page, {id → عربي})   → تخطيط → مسح آمن → رسم → ملف WebP، كل فقاعة في نافذتها
 *   deepen(page)                → لإعادة المحاولة وحدها: ما لم يُقرأ أو لم يُرسم يُعاد بقناع CTD والقارئ الدقيق
 *
 * النماذج تُحمَّل حين تلزم: CTD لنص فوق رسم وصل عربيّه، وLaMa إن احتاجه المسح. وتبقى في الذاكرة ما دام التطبيق حيًّا.
 * نتيجة القراءة تُحفظ مضغوطة، فالرسم وإعادته لا يعيدان الكشف، والمعرّفات واحدة في المراحل كلها.
 *
 * كل مرحلة تُقاس (`Perf`) وتعود مع النتيجة. القاعدة الصلبة: بلا عربي لا مسح، وبلا مسح لا عربي؛ المؤثرات لا تُمس.
 */
private const val OUT_CAP = 2_500L * 1024 * 1024
private const val OUT_KEEP = 2_000L * 1024 * 1024
private const val THUMB_PIXELS = 3_200_000.0

class Pipeline(private val context: Context, private val store: ModelStore, private val ocrWork:InferenceWork=InferenceWork.HEAVY) {
    private val fonts = FontCatalog(context.assets)
    private var detector: Detector? = null
    private var glyphs: GlyphSegmenter? = null
    private var inpainter: Inpainter? = null
    private var ocr: LatinOcr? = null

    private fun <T> lru(max: Int) = object : LinkedHashMap<String, T>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, T>?) = size > max
    }

    // ── النماذج، كلٌّ حين يلزم ──

    private inline fun <T> load(perf: Perf, name: String, make: () -> T): T {
        val t = System.nanoTime()
        try {
            return make()
        } finally {
            val elapsed = System.nanoTime() - t
            perf.add("load", elapsed)
            perf.add("load:$name", elapsed)
            perf.count("load:$name")
        }
    }

    private fun detector(perf: Perf) = detector ?: load(perf, "rtdetr") { Detector(store.file("rtdetr")) }.also { detector = it }
    private fun glyphs(perf: Perf) = glyphs ?: load(perf, "ctd") { GlyphSegmenter(store.file("ctd")) }.also { glyphs = it }
    private val lamaLock = Any()
    private fun inpainter(perf: Perf): Inpainter {
        val waiting = System.nanoTime()
        return synchronized(lamaLock) {
            perf.add("lamaLockWait", System.nanoTime() - waiting)
            inpainter ?: load(perf, "lama") { Inpainter(store.file("lama")) {
                val info = android.app.ActivityManager.MemoryInfo()
                (context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager).getMemoryInfo(info)
                val thermal = if (android.os.Build.VERSION.SDK_INT >= 29) (context.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).currentThermalStatus else 0
                InpaintPolicy.maxEdge(info.availMem,info.lowMemory,thermal,Runtime.getRuntime().maxMemory())
            } }.also { inpainter = it }
        }
    }
    private fun ocr(perf: Perf) = ocr ?: load(perf, "ppocr") { LatinOcr(store.file("ppocr_en_rec"), store.file("ppocr_en_dict"),ocrWork) }.also { ocr = it }

    /** ملف قناع الحروف المستعمل: `seg` (الرأس وحده) أو `full` (الأصل، إلى أن يصل تحديث الملفات). */
    fun ctdVariant(): String = if (store.file("ctd").name.contains("-seg")) "seg" else "full"

    @Synchronized
    fun unload() {
        detector?.close(); glyphs?.close(); ocr?.close()
        synchronized(lamaLock) { inpainter?.close(); inpainter = null }
        detector = null; glyphs = null; ocr = null
        readers?.let { it.fast.close(); it.careful.close() }; readers = null
        synchronized(quicks) { quicks.clear() }
        synchronized(failures) { failures.clear() }
    }

    // ── الصورة: قراءة وبصمة ثم فكّ مرة ──

    private fun read(file: File, perf: Perf): Pair<ByteArray, String> {
        val bytes = perf.time("read") { file.readBytes() }
        val hash = perf.time("hash") { ModelStore.sha256Hex(bytes) }
        return bytes to hash
    }

    // ── المرحلة السريعة ──

    private val quicks = lru<QuickPage>(160)
    private var readers: QuickReader.Readers? = null
    private fun readers(perf: Perf) = readers ?: load(perf, "ppocr-quick") {
        QuickReader.Readers(
            LatinOcr(context.assets.open("translation/ppocrv6-tiny-latin.onnx").use { it.readBytes() }, context.assets.open("translation/ppocrv6-tiny-latin.txt").use { it.bufferedReader().readLines() }),
            LatinOcr(store.file("ppocr_en_rec"), store.file("ppocr_en_dict"), quick = true),
        )
    }.also { readers = it }

    /** الملف مقروءًا ومفكوكًا بمقاسه، قبل دور المعالج: صفحتان تُفكّان معًا بينما نموذج صفحة أخرى يعمل. */
    internal class Opened(val hash: String, val pixels: PagePixels, val cached: QuickPage?)

    internal fun open(file: File, perf: Perf): Opened {
        val (bytes, hash) = read(file, perf)
        synchronized(quicks) { quicks[hash] }?.let { perf.count("quickReused"); return Opened(hash, NoPixels(it.width, it.height), it) }
        return Opened(hash, perf.time("decode") { pagePixels(bytes) }, null)
    }

    /** كشف وقراءة فقط: لا CTD ولا فقاعات ولا LaMa. النتيجة تُحفظ للتبييض والرسم. */
    /** الكاشف والقارئان في الذاكرة قبل أول صفحة: تحميلهما كان من حساب أول صفحة وحدها (2.9 ث وجاراتها 0.7). */
    internal fun warm(perf: Perf) { if (store.isInstalled()) synchronized(this) { detector(perf); readers(perf) } }

    internal fun quick(o: Opened, perf: Perf): QuickPage {
        o.cached?.let { return it }
        synchronized(quicks) { quicks[o.hash] }?.let { return it }
        store.requireInstalled()
        val (det, ocr) = synchronized(this) { detector(perf) to readers(perf) }
        return QuickReader.page(o.pixels, o.hash, det, ocr, perf).also { page -> synchronized(quicks) { quicks[o.hash] = page } }
    }

    /** حد صورتين متتاليتين. النسختان المكمّلتان تحلان محل ما حُفظ للصفحتين، فيرسم كل نصف في صورته. null = لا تغيير. */
    internal fun seam(above: File, below: File, up: QuickPage, down: QuickPage, apart: Boolean, perf: Perf): QuickSeam.Joined? {
        if (!QuickSeam.edges(up).bottom && !QuickSeam.edges(down).top) return null
        val (det, ocr) = synchronized(this) { detector(perf) to readers(perf) }
        val a = perf.time("decode") { pagePixels(above.readBytes()) }; val b = perf.time("decode") { pagePixels(below.readBytes()) }
        return QuickReader.seam(a, up, b, down, det, ocr, perf, apart)?.also { keep(it.above); keep(it.below) }
    }

    /** مناطق بعينها لـLuna ([QuickReader.eyes])، والصفحة المحفوظة تأخذها فيرسمها renderPage. */
    internal fun eyes(file: File, page: QuickPage, ids: Set<String>, at: Pair<Int, Int>?, perf: Perf): List<QuickRegion> {
        val px = perf.time("decode") { pagePixels(file.readBytes()) }
        val (whole, asked) = perf.time("quickInk") { QuickReader.eyes(px, page, ids, at) }
        keep(whole)
        return asked
    }

    /** نتيجة أعمق للصفحة نفسها تحل محل السريعة لكل ما بعدها. */
    internal fun keep(page: QuickPage) = synchronized(quicks) { quicks[page.pageHash] = page }

    /** ما لم يُرسم في آخر محاولة وسببه: إعادة المحاولة تصعّد لهذه المناطق وحدها. */
    private val failures = lru<Map<String, String>>(60)

    /**
     * القراءة الثانية، حين تعثرت الأولى أو لم يكتمل الرسم. الصفحة نفسها والمعرّفات نفسها: ما قُرئ ورُسم لا يتغير، وما لم
     * يُقرأ أو بقي أثره يُعزل حبره بـCTD بدل الإضاءة ويُقرأ بالقارئ الدقيق.
     */
    @Synchronized
    internal fun deepen(file: File, page: QuickPage, perf: Perf, failed: Map<String, String> = synchronized(failures) { failures[page.pageHash] } ?: emptyMap()): QuickPage {
        if (page.regions.none { QuickReader.doubtful(it, failed) }) return page
        store.requireInstalled()
        val (bytes, hash) = read(file, perf)
        require(hash == page.pageHash) { "page changed" }
        val px = perf.time("decode") { pagePixels(bytes) }
        return QuickReader.deepen(px, page, failed, { img, lines -> ocr(perf).read(img, lines) }, { img, boxes -> glyphMask(img, boxes, page.width, perf) }, perf)
    }

    /**
     * مصغّرة JPEG base64 للسياق عند Luna (عرض ≤ 1080، ≤ 3.2 مليون بكسل).
     */
    fun thumbnail(file: File, maxWidth: Int = 1080): String {
        val bmp = BitmapFactory.decodeFile(file.absolutePath) ?: return ""
        // سياق لـLuna (من يتكلم، النبرة) والنص نفسه يصلها مقروءًا: عرض ≤ 1080 وبكسلات ≤ 3.2 مليون
        // تكفي، والرفع على نت ضعيف أصغر بكثير (وأرخص عند Luna)
        val s = minOf(1.0, maxWidth.toDouble() / bmp.width, Math.sqrt(THUMB_PIXELS / (bmp.width.toDouble() * bmp.height)))
        val scaled = if (s < 1.0) Bitmap.createScaledBitmap(bmp, maxOf(1, (bmp.width * s).toInt()), maxOf(1, (bmp.height * s).toInt()), true) else bmp
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 78, out)
        return Base64.getEncoder().encodeToString(out.toByteArray())
    }

    // ── الرسم ──

    private fun recordErase(perf: Perf, s: Cleaner.EraseStats) {
        perf.count("eraseMaskPixels", s.maskPixels)
        perf.count("eraseChangedPixels", s.changedPixels)
        perf.count("fillMaskPixels", s.fillMaskPixels)
        perf.count("fillChangedPixels", s.fillChangedPixels)
        perf.count("reconstructMaskPixels", s.reconstructMaskPixels)
        perf.count("reconstructChangedPixels", s.reconstructChangedPixels)
        perf.count("inpaintMaskPixels", s.inpaintMaskPixels)
        perf.count("inpaintChangedPixels", s.inpaintChangedPixels)
        perf.count("eraseRegions", s.fillRegions + s.reconstructRegions + s.inpaintRegions)
        perf.count("fillRegions", s.fillRegions)
        perf.count("reconstructRegions", s.reconstructRegions)
        perf.count("lamaInvocations", s.inpaintRegions)
        perf.count("eraseNoOpRegions", s.noOpRegions)
        perf.count("inpaintScaledRegions", s.scaledInpaintRegions)
        perf.count("smoothMaskPixels", s.smoothMaskPixels)
        perf.count("smoothChangedPixels", s.smoothChangedPixels)
        perf.count("smoothRegions", s.smoothRegions)
        if (s.smoothFailed > 0) perf.count("smoothFailed", s.smoothFailed)
    }

    /** Per-tier region counts and why cheaper tiers were refused (telemetry for the v3 erase ladder). */
    private fun recordPlan(perf: Perf, regions: List<Region>) {
        val t = regions.filter { it.status == "translated" }
        perf.count("fill", t.count { it.cleanMode == "fill" })
        perf.count("reconstruct", t.count { it.cleanMode == "reconstruct" })
        perf.count("smooth", t.count { it.cleanMode == "smooth" })
        perf.count("veil", t.count { it.cleanMode == "veil" })
        perf.count("inpaint", t.count { it.cleanMode == "lama" && it.eraseMask?.any() == true })
        perf.count("eraseE0", t.count { it.eraseMask?.any() != true || it.cleanMode == null })
        perf.count("eraseE1", t.count { it.cleanMode == "fill" })
        perf.count("eraseE2", t.count { it.cleanMode == "reconstruct" })
        perf.count("eraseE2b", t.count { it.cleanMode == "smooth" })
        perf.count("eraseE3", t.count { it.cleanMode == "lama" })
        for (r in t) r.eraseNote?.let { perf.count("eraseNote:$it") }
    }

    /** Immutable candidate publication; acceptance happens later in the reader. */
    private fun publish(outDir: File, hash: String, encoded: ByteArray): File {
        val out=PagePublisher.publish(outDir,hash,encoded)
        if (++published % 25 == 0) prune(outDir,hash)
        return out
    }

    private var published = 0

    /** الصفحات المترجمة فوق ٢٫٥ جيجا: الأقدم كتابةً يُحذف حتى ٢ جيجا (يُترجم من جديد إن عدت له). */
    private fun prune(outDir: File, protectedHash:String) {
        PagePublisher.prune(outDir,protectedHash,OUT_CAP,OUT_KEEP)
    }

    private fun readResidual(img:RgbImage,r:Region,perf:Perf):OcrResult {
        val scope=ResidualLatin.inspectionBox(r)
        val crop=img.crop(scope.x1,scope.y1,scope.x2,scope.y2)
        val mask=ResidualLatin.inspectionMask(img,r)
        return ocr(perf).read(crop,mask,Box(0,0,crop.width,crop.height))
    }

    private fun encode(out: Bitmap, perf: Perf): ByteArray = perf.time("encode") {
        val buf = ByteArrayOutputStream()
        val format = when {
            // WebP لا يتجاوز 16383 بكسلًا في ضلع: شريط أطول كان ملفه يخرج فارغًا
            maxOf(out.width, out.height) > 16383 -> Bitmap.CompressFormat.PNG
            android.os.Build.VERSION.SDK_INT >= 30 -> Bitmap.CompressFormat.WEBP_LOSSLESS
            else -> @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
        }
        // WEBP_LOSSLESS: الرقم جهد الضغط (أسرع بحجم أكبر قليلًا)؛ WEBP القديم: 100 = بلا فقد
        val ok = out.compress(format, if (android.os.Build.VERSION.SDK_INT >= 30) 10 else 100, buf)
        out.recycle()
        check(ok && buf.size() > 0) { "encode failed" }
        buf.toByteArray()
    }

    /**
     * المرحلة النهائية من نتيجة المرحلة السريعة: كل فقاعة في نافذتها بمقاس الملف، بحبرها وورقها المعروفين بلا أي
     * نموذج. نص فوق رسم وصل عربيّه: CTD على صندوقه ثم المسح نفسه (ناعم أو LaMa). ما لم يصل عربيّه لا يُحسب له شيء.
     */
    @Synchronized
    internal fun finish(file: File, page: QuickPage, arabicById: Map<String, String>, outDir: File, perf: Perf, leave: Set<String>, lettering: Lettering, cleanOnly: Boolean = false, told: Map<String, String> = emptyMap()): Final {
        store.requireInstalled()
        val (bytes, hash) = read(file, perf)
        require(hash == page.pageHash) { "page changed" }
        val out = perf.time("decode") { mutableBitmap(bytes) }
        val statuses = LinkedHashMap<String, String>()
        for (group in QuickRegions.windows(page, arabicById.keys)) {
            Ort.checkBudget()
            val w = group.window
            val original = perf.time("windowPixels") { rgb(out, w) }
            val wash = HashMap<String, ByteMask>(); val art = artGlyphs(original, group, arabicById.keys, page.width, perf, wash)
            val regions = perf.time("unpack") { QuickRegions.regions(group, art, told, original) }; for (r in regions) r.wash = wash[r.id]
            for (r in regions) {
                val ar = arabicById[r.id]?.trim()
                // وصل عربيّها: تُرسم مهما ظنّ الجهاز بها أولًا (مراجعة، أو ضغطة على ما عُدّ رقمًا)
                if (ar.isNullOrEmpty()) { if (r.status == "pending") r.status = "skipped:untranslated"; continue }
                if (r.status == QuickRegions.NOT_TEXT) { perf.count("notText"); continue }
                r.arabic = ar; r.status = "translated"; r.letters = (lettering.styles[r.id] ?: page.regions.first { it.id == r.id }.style)?.let { Letters(it.shift(-w.x1, -w.y1), lettering.tones[r.id] ?: Tone(), lettering.pack, page.width) }
            }
            val sibs = Regions.siblings(regions)
            letter(original, regions, Lettering(lettering.pack, emptyMap(), lettering.tones), page.width)
            val painted = paint(original, original.copy(), regions, sibs, leave, perf, cleanOnly)
            for (r in regions) statuses[r.id] = r.status
            if (regions.any { it.status == "translated" }) perf.time("windowWrite") { write(out, w, painted) }
        }
        val translated = statuses.values.count { it == "translated" }
        perf.count("translated", translated); perf.count("finalWindows", statuses.size)
        val encoded = encode(out, perf)
        val failed = statuses.filter { it.key in arabicById && it.value != "translated" }
        if (!cleanOnly) synchronized(failures) { if (failed.isEmpty()) failures.remove(hash) else failures[hash] = failed }
        return Final(perf.time("write") { publish(outDir, hash, encoded) }, translated, failed)
    }

    /** قناع CTD لنصوص الرسم في النافذة: حروف صغيرة أو بلا تباين كافٍ يفوت بعضها عزل الحبر بالإضاءة وحدها. */
    private fun artGlyphs(img: RgbImage, group: QuickRegions.Window, wanted: Set<String>, pageWidth: Int, perf: Perf, wash: MutableMap<String, ByteMask>): Map<String, ByteMask> {
        val art = group.regions.filter { it.id in wanted && (QuickRegions.onArt(it) || QuickRegions.unproven(it)) }
        if (art.isEmpty()) return emptyMap()
        val boxes = art.map { r -> Detection(QuickRegions.local(r.box, group.window), r.score, r.label) }
        val raw = ArrayList<ByteMask>(); val masks = glyphMask(img, boxes, pageWidth, perf, raw)
        for (i in art.indices) if (QuickRegions.onArt(art[i])) wash[art[i].id] = raw[i]
        perf.count("ctdRoi", art.size)
        return art.indices.associate { art[it].id to masks[it] }
    }

    /** حبر كل صندوق كما يراه CTD (بمقياس الصفحة لا النافذة)، مقطوعًا ببكسلات الحبر الفعلية. */
    private fun glyphMask(img: RgbImage, boxes: List<Detection>, pageWidth: Int, perf: Perf, raw: MutableList<ByteMask>? = null): List<ByteMask> {
        val gs = glyphs(perf)
        val mask = perf.time("glyphs") { gs.maskAtlas(img, HeavyRoi.plan(img.width, img.height, boxes), .3f, pageWidth) }
        perf.count("ctdCalls", gs.tiles)
        val gray = img.gray()
        return boxes.map { (b) -> Regions.refineGlyph(img, gray, mask.clipped(b.x1 - 10, b.y1 - 10, b.x2 + 10, b.y2 + 10).also { raw?.add(it) }, b) }
    }

    internal class Final(val file: File, val translated: Int, val failed: Map<String, String>)

    private fun mutableBitmap(bytes: ByteArray): Bitmap {
        val opts = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888; inMutable = true }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: error("not an image")
    }

    private fun write(out: Bitmap, w: Box, painted: Painted) {
        val b = painted.allowed.bounds() ?: return
        val bw = b[2] - b[0]; val bh = b[3] - b[1]
        val px = IntArray(bw * bh)
        out.getPixels(px, 0, bw, w.x1 + b[0], w.y1 + b[1], bw, bh)
        val d = painted.pixels.data
        for (y in 0 until bh) for (x in 0 until bw) {
            val i = (b[1] + y) * w.w + b[0] + x
            if (painted.allowed.data[i].toInt() == 0) continue
            px[y * bw + x] = (0xff shl 24) or ((d[i * 3].toInt() and 0xff) shl 16) or ((d[i * 3 + 1].toInt() and 0xff) shl 8) or (d[i * 3 + 2].toInt() and 0xff)
        }
        out.setPixels(px, 0, bw, w.x1 + b[0], w.y1 + b[1], bw, bh)
    }

    /** أسلوب كل منطقة تُرسم: المعروف كما هو، وما غاب يُقاس من الأصل الآن. فلا رسم بلا أسلوب. */
    private fun letter(original: RgbImage, regions: List<Region>, lettering: Lettering, pageWidth: Int = original.width) {
        val bare = regions.filter { it.status == "translated" && it.letters == null }
        val found = if (bare.all { it.id in lettering.styles }) emptyMap() else PageLettering.of(original, regions)
        for (r in bare) (lettering.styles[r.id] ?: found[r.id])?.let { r.letters = Letters(it, lettering.tones[r.id] ?: Tone(), lettering.pack, pageWidth) }
    }

    /** ناتج رسم نافذة: البكسلات، وما سُمح بتغييره منها. */
    private class Painted(val pixels: RgbImage, val allowed: ByteMask)

    /**
     * التخطيط ثم المسح ثم الفحص ثم الرسم ثم التحقق على نافذة واحدة. [original] لا تُمس، و[img] نسختها التي يُكتب
     * فيها. [cleanOnly]: للتشخيص، يقف بعد المسح والفحص وقبل العربي.
     */
    private fun paint(original: RgbImage, img: RgbImage, regions: List<Region>, sibs: Map<String, List<Region>>, leave: Set<String>, perf: Perf,
                      cleanOnly: Boolean): Painted {
        // ١. التخطيط أولًا: ما لا يدخل لا يُمسح
        perf.time("layout") {
            letter(original, regions, Lettering())
            for (r in regions) {
                if (r.status != "translated") continue
                val l = r.letters?.let { fonts.fit(it, r.arabic!!) }
                if (l == null) { r.status = "skipped:no_fit"; perf.count("noFit"); continue }
                r.layout = l
            }
        }
        // ١ب. الفقاعة كلها أو لا شيء: جملة فيها بلا عربي (أو لم تدخل) تُبقي الفقاعة كلها
        // على أصلها — لا عربي فوق فقاعة وبجانبه إنجليزي. الإكمال يأتي بالناقص لاحقًا.
        // ما قالت Luna إنه مؤثر أو حقوق أو لافتة (`leave`) ليس نقصًا
        keepWholeBubbles(regions, sibs, leave, perf)
        // ٢. المسح
        perf.time("plan") { for (r in regions) if (r.status == "translated") Cleaner.planErase(img, r, regions.filter { it !== r }) } // كل من في النافذة، لا من في فقاعتها وحدها: فقاعتان ملتصقتان ورقهما واحد
        val lama = if (Cleaner.needsInpaint(regions)) inpainter(perf) else null
        recordPlan(perf, regions)
        val eraseStats = perf.time("erase") { Cleaner.applyErase(img, regions, lama) }
        recordErase(perf, eraseStats)
        // Cheap colour gate first. OCR sees only known text lines before Arabic is drawn.
        perf.time("residual") {
            for (r in regions) {
                if (r.status != "translated" || !ResidualLatin.candidate(img,r)) continue
                var result = readResidual(img,r,perf)
                if (!ResidualLatin.readable(result.text,result.confidence,r.kind)) continue
                val baseMask = r.eraseMask
                var cumulativeMask=baseMask
                var cleared = false
                // At most two local retries; never dilate the previous retry's already expanded mask.
                for (pixels in 1..2) {
                    r.eraseMask = baseMask
                    r.eraseMask = WhiteningRepair.mask(r,pixels)
                    val retryMask=r.eraseMask!!
                    val repairStats = perf.time("eraseRepair") { Cleaner.applyErase(img,listOf(r),lama) }
                    recordErase(perf, repairStats)
                    cumulativeMask=RenderSafety.cumulative(cumulativeMask,retryMask)
                    r.eraseMask=cumulativeMask
                    perf.count("residualRepairAttempts")
                    // Base erasure changed pixels; a repair no-op alone does not revoke that evidence.
                    r.status = "translated"
                    if (!ResidualLatin.candidate(img,r)) { cleared = true; break }
                    result = readResidual(img,r,perf)
                    if (!ResidualLatin.readable(result.text,result.confidence,r.kind)) break
                }
                if (!cleared && ResidualLatin.readable(result.text,result.confidence,r.kind)) {
                    r.status = "skipped:residual"
                    perf.count("residualLatin")
                } else perf.count("residualRepaired")
            }
        }
        keepWholeBubbles(regions,sibs,leave,perf)
        // ٣. الرسم: بلون الحبر الأصلي، إلا إن كان سيختفي في خلفيته بعد المسح
        val bmp = perf.time("draw") {
            val b = ArabicLayout.bitmapOf(img)
            val canvas = Canvas(b)
            for (r in regions) {
                if (cleanOnly || r.status != "translated") continue
                val l = r.layout!!
                val own = l.plan?.let { FontCatalog.isLight(it.fill) } ?: r.inkLight
                val light = Visibility.inkLight(img, l, own)
                if (light != own) perf.count("inkFlipped")
                fonts.draw(canvas, l, light)
            }
            b
        }
        // ٣ب. لا مسح بلا عربي ظاهر: منطقة لم يظهر عربيّها فعلًا (خط بلا حروف، لون مطابق)
        // تعود لأصلها بالكامل بدل فقاعة مبيّضة فارغة
        val drawn = perf.time("visible") { try { ArabicLayout.rgbOf(bmp) } finally { bmp.recycle() } }
        perf.time("visible") {
            for (r in regions) {
                if (cleanOnly || r.status != "translated") continue
                if (!r.shared && !Visibility.textShows(img, drawn, r.layout!!)) {
                    r.status = "skipped:invisible"
                    perf.count("invisible")
                }
            }
            // وشقيقاتها في الفقاعة نفسها تعود لأصلها معها
            keepWholeBubbles(regions, sibs, leave, perf)
        }
        keepWholeBubbles(regions,sibs,leave,perf)
        // ٤. التحقق: لا بكسل خارج (قناع المسح ∪ حدود العربي) يتغير
        val allowed = ByteMask(img.width, img.height)
        val final = perf.time("verify") {
            for (r in regions) {
                if (r.status != "translated") continue
                r.eraseMask?.let { m ->
                    val w = m.scanWindow()
                    if (w != null) for (y in w[1] until w[3]) for (x in w[0] until w[2]) {
                        val i = y * img.width + x
                        if (m.data[i].toInt() != 0) allowed.data[i] = 1
                    }
                }
                if (!cleanOnly) r.layout?.reach?.let { allowed.fillRect(it.x1, it.y1, it.x2, it.y2) }
            }
            val f = drawn
            var outsideChanges = 0
            for (i in allowed.data.indices) if (allowed.data[i].toInt() == 0) {
                val p = i * 3
                if (f.data[p] != original.data[p] || f.data[p + 1] != original.data[p + 1] || f.data[p + 2] != original.data[p + 2]) outsideChanges++
                f.data[p] = original.data[p]; f.data[p + 1] = original.data[p + 1]; f.data[p + 2] = original.data[p + 2]
            }
            perf.count("outsideMaskChanges", outsideChanges)
            f
        }
        return Painted(final, allowed)
    }

    /** منطقة مقروءة بقيت بلا عربي ظاهر في فقاعة فيها عربي: الفقاعة كلها تبقى أصلها. */
    private fun keepWholeBubbles(regions: List<Region>, sibs: Map<String, List<Region>>, leave: Set<String>, perf: Perf) {
        RenderSafety.enforce(regions,sibs,leave,perf)
    }
}

private class NoPixels(override val width: Int, override val height: Int) : PagePixels {
    override fun window(b: Box): RgbImage = error("pixels not needed")
}

private fun rgb(bmp: Bitmap, b: Box): RgbImage {
    val px = IntArray(b.w * b.h)
    bmp.getPixels(px, 0, b.w, b.x1, b.y1, b.w, b.h)
    val out = ByteArray(px.size * 3)
    var o = 0
    for (p in px) { out[o++] = (p shr 16).toByte(); out[o++] = (p shr 8).toByte(); out[o++] = p.toByte() }
    return RgbImage(b.w, b.h, out)
}

private class BitmapPixels(private val bmp: Bitmap) : PagePixels {
    override val width = bmp.width
    override val height = bmp.height
    override fun window(b: Box) = rgb(bmp, b)
}

/** شريط أطول من أن يُفك دفعة واحدة: تُفك كل نافذة وحدها من الملف المضغوط. */
private class RegionPixels(private val dec: android.graphics.BitmapRegionDecoder) : PagePixels {
    override val width = dec.width
    override val height = dec.height
    override fun window(b: Box): RgbImage {
        val opts = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888 }
        val part = dec.decodeRegion(android.graphics.Rect(b.x1, b.y1, b.x2, b.y2), opts) ?: error("region decode failed")
        try { return rgb(part, Box(0, 0, part.width, part.height)) } finally { part.recycle() }
    }
}

/** فوق هذا العدد من البكسلات (~120MB مفكوكة) تُفك الصفحة نوافذ. */
private const val WHOLE_PIXELS = 30_000_000L

private fun pagePixels(bytes: ByteArray): PagePixels {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth > 0 && bounds.outWidth.toLong() * bounds.outHeight > WHOLE_PIXELS) {
        @Suppress("DEPRECATION")
        runCatching { android.graphics.BitmapRegionDecoder.newInstance(bytes, 0, bytes.size, false) }.getOrNull()?.let { return RegionPixels(it) }
    }
    val opts = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888 }
    return BitmapPixels(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: error("not an image"))
}
