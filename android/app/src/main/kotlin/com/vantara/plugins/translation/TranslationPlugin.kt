package com.vantara.plugins.translation

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * الترجمة على الجوال — الجسر إلى JavaScript (`lib/translation-native.js`).
 *
 *   models / downloadModels (+ أحداث modelsProgress) / cancelDownload / removeModels
 *   quickPage({ path, thumbnail? }) → { pageHash, width, height, textless, coverageUnknown, regions, thumbnail, perf }  كشف وقراءة فقط
 *     منطقة `needsEyes` لم يثق الجهاز بقراءتها (أي لغة): `crop` رقم مقصوصتها في `sheet`، وLuna تقرؤها وتترجمها
 *   quickSeam({ above:{path}, below:{path}, apart? }) → { changed, above, below, shared }  فقاعة مقطوعة بين صورتين
 *   quickEyes({ path, ids?, at? }) → { regions, sheet }  مقصوصات مناطق بعينها، أو ما تحت الإصبع
 *   translationKey() / saveTranslationKey({ key }) / removeTranslationKey()  مفتاح هذا الجهاز؛ لا دالة ترجعه
 *   deviceTranslate({ streamId, body }) + أحداث lunaChunk / cancelDeviceTranslate({ streamId })
 *   analyzePage({ path }) → كشكل quickPage: قراءة ثانية لما تعثر أو بقي أثره، بالمعرّفات نفسها
 *   renderPage({ path, regions: [{ id, arabic, style? }], leave?, pack? }) → { path, translated, failed: [{ id, status }], perf }
 *   perf = { stages: {مرحلة: ms}, counts, ctd, thermal, thermalWaitMs, lowMemory, heapMb }
 *
 *   jobProgress({ title, text, done, total }) / jobFinished({ title, text }) / jobStop()
 *   notificationPermission() → { granted }
 *
 * الرؤية والتبييض والرسم كلها هنا؛ Luna من JavaScript عبر sync-worker.
 */
@CapacitorPlugin(name = "Translation")
class TranslationPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val renderGate = PriorityGate()
    /** صفحتان سريعتان معًا: كشف هذه بجانب قراءة تلك. القفل بين النماذج نفسها في [InferenceLanes]. */
    private val quickGate = PriorityGate(QUICK_PARALLEL)
    // Render OCR is confirmation only; it must not queue behind CTD/BubbleSeg.
    // JS admission already prevents two foreground native stages from overlapping.
    private val renderPipeline by lazy {Pipeline(context,store,InferenceWork.CONFIRM)}
    /** أطول ضلع لصفحة نقبل أسلوبها من JS. */
    private val MAX_SIDE = 60_000
    /** يتغير مع شكل الحبر، فلا تُعرض لحظة رسمها إصدار أقدم. */
    private val INK_VERSION = 6

    /** «high»: الصفحة أمام القارئ. غيرها (الترجمة المقدّمة، الإكمال) بعدها. */
    private fun high(call: PluginCall) = call.getString("priority", "high") != "low"

    /** موضع الصفحة في فصلها (من القارئ): دورها بالمسافة من صفحتك الآن. */
    private fun pageOf(call: PluginCall): PriorityGate.Page? {
        val chapter = call.getString("chapterKey") ?: return null
        val index = call.getInt("pageIndex") ?: return null
        return PriorityGate.Page(chapter, index)
    }

    /**
     * صفحة بلا ملف (فصل منزّل في IndexedDB يُقرأ بروابط blob:): تُكتب ملفًا مؤقتًا باسم بصمتها فتمر بمسار الجهاز نفسه
     * بدل خادم الترجمة (MG5). الحجم مسقوف، والمجلد يُقلَّم لأحدث [STAGE_KEEP] صفحة.
     */
    @PluginMethod
    fun stagePage(call: PluginCall) {
        val data = call.getString("data") ?: return call.reject("data required")
        scope.launch {
            try {
                val bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT)
                if (bytes.isEmpty() || bytes.size > STAGE_MAX_BYTES) return@launch call.reject("page size not allowed")
                val name = java.security.MessageDigest.getInstance("SHA-256").digest(bytes).take(16).joinToString("") { "%02x".format(it) }
                val dir = File(context.cacheDir, "translation-stage").apply { mkdirs() }
                val file = File(dir, "$name.img")
                if (!file.isFile || file.length() != bytes.size.toLong()) {
                    val tmp = File(dir, "$name.part")
                    tmp.writeBytes(bytes)
                    if (!tmp.renameTo(file)) { tmp.delete(); throw java.io.IOException("stage write failed") }
                } else file.setLastModified(System.currentTimeMillis())
                dir.listFiles()?.filter { it.name.endsWith(".img") }?.sortedByDescending { it.lastModified() }?.drop(STAGE_KEEP)?.forEach { it.delete() }
                call.resolve(JSObject().put("path", file.absolutePath))
            } catch (t: Throwable) { call.reject(t.message ?: "stage failed") }
        }
    }

    /** القارئ على هذه الصفحة الآن: ما أمامها يتقدّم في الدور. */
    @PluginMethod
    fun focusPage(call: PluginCall) {
        val chapter = call.getString("chapterKey")
        val index = call.getInt("pageIndex")
        val page=if (chapter != null && index != null) PriorityGate.Page(chapter,index) else null
        val count = call.getInt("pageCount")
        quickGate.focus(page,count); renderGate.focus(page,count)
        call.resolve()
    }

    private val http by lazy { OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).build() }
    private val store by lazy { ModelStore(context) }
    /** Separate probe pipeline/session; ORT DETECT still shares the global compute lane with HEAVY. */
    private val probePipeline by lazy { Pipeline(context, store,InferenceWork.CONFIRM) }
    // في مجلد الملفات لا الكاش: «تحسين الجهاز» في سامسونج يفرغ الكاش، فتعود الصفحات إنجليزية
    // وتُترجم من جديد. الحجم مسقوف في [Pipeline.publish]
    private val outDir by lazy { File(context.filesDir, "translated-pages") }
    private val diagnosticDir by lazy { File(context.cacheDir, "translation-diagnostics") }

    private fun status(): JSObject {
        val files = JSArray()
        for (f in store.files()) files.put(JSObject().put("name", f.name).put("bytes", f.bytes).put("present", f.present))
        return JSObject()
            .put("installed", store.isInstalled())
            .put("version", store.installedVersion())
            .put("latestVersion", ModelStore.VERSION)
            .put("bytes", store.installedBytes())
            .put("expectedBytes", ModelStore.EXPECTED_BYTES)
            .put("files", files)
    }

    @PluginMethod
    fun models(call: PluginCall) = call.resolve(status())

    /**
     * الجسر أُغلق (أُزيل التطبيق من القائمة، أو أُعيد بناء النشاط): طابور الترجمة في JavaScript مات مع الـWebView، فلا أحد
     * يوقف خدمته ولا يحدّث إشعارها. كانت تبقى «تترجم» بقفل معالج حتى ست ساعات. وجلسات النماذج (مئات الميجابايت خارج الـheap)
     * لا يجمعها أحد: الجسر التالي يفتح جلساته هو.
     */
    override fun handleOnDestroy() {
        TranslationJobService.stop(context)
        deviceLuna.cancelAll()
        scope.launch { unloadAll() }
        super.handleOnDestroy()
    }

    /** كل خط يُغلق في دور ممره وحده: إغلاق جلسة ONNX وهي تعمل يُسقط العملية. */
    private suspend fun unloadAll() {
        val perf = Perf()
        // دوران معًا: لا صفحة سريعة تعمل حين تُغلق جلساتها
        quickGate.exclusive { probePipeline.unload() }
        renderGate.run(PriorityGate.BACKGROUND, perf) { renderPipeline.unload() }
    }

    @PluginMethod
    fun downloadModels(call: PluginCall) {
        scope.launch {
            try {
                // طلبان معًا (القارئ والإعدادات) كانا يكتبان الملف الجزئي نفسه فتفسد بصمته: الثاني ينتظر ثم يجد الملفات
                withContext(Dispatchers.IO) { modelWork.withLock {
                    store.download(http) { received, total, file ->
                        notifyListeners("modelsProgress", JSObject().put("received", received).put("total", total).put("file", file))
                    }
                } }
                call.resolve(status())
            } catch (t: Throwable) {
                call.reject(t.message ?: "download failed", t.javaClass.simpleName)
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        store.cancel()
        call.resolve()
    }

    @PluginMethod
    fun removeModels(call: PluginCall) {
        scope.launch {
            store.cancel()
            unloadAll()
            withContext(Dispatchers.IO) { modelWork.withLock { store.remove() } }
            call.resolve(status())
        }
    }

    /**
     * المرحلة السريعة: كشف وقراءة، ومعها مكان العربي ولونه وأسلوبه. تُفك الصفحة قبل دور المعالج، فصفحتان معًا
     * ([QUICK_PARALLEL]) تُبقيان النموذج مشغولًا بلا تزاحم. النتيجة تبقى هنا ليبني عليها renderPage.
     */
    /** القارئ يُفتح أو صفحة عمل تُترجم: المحرك والاتصال يجهزان بينما تصل قائمة الصفحات. ما تعذّر هنا يقوله أول طلب حقيقي. */
    @PluginMethod
    fun warmUp(call: PluginCall) {
        scope.launch { runCatching { deviceLuna.connect() } }
        scope.launch { val perf = Perf(); runCatching { quickGate.run(PriorityGate.BACKGROUND, perf) { probePipeline.warm(perf) } }; call.resolve(JSObject().put("loadMs", perf.millis()["load"] ?: 0.0)) }
    }

    @PluginMethod
    fun quickPage(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("path required")
        scope.launch {
            try {
                val file = File(path)
                require(file.exists()) { "page file missing" }
                val perf = Perf()
                val thermalWait = coolDown(perf)
                val page = quickly(file, perf, pageOf(call))
                val thumb = if (call.getBoolean("thumbnail", true) == true && !page.textless) perf.time("thumbnail") { probePipeline.thumbnail(file) } else ""
                call.resolve(JSObject.fromJSONObject(page.json(::sheetJpeg)).put("thumbnail", thumb).put("perf", perfJs(perf, thermalWait).put("quickParallel", QUICK_PARALLEL)))
            } catch (t: Throwable) {
                call.reject(t.message ?: "quick failed", t.javaClass.simpleName)
            }
        }
    }

    /**
     * فقاعة قطعها المصدر بين صورتين متتاليتين ([QuickSeam]). يُنادى بعد قراءة الاثنتين حين تقول `edges` إن شيئًا على
     * الحد. `changed:false` = لا شيء يعبر، أو الصورتان صفحتان مستقلتان. وإلا فقائمتا المناطق كاملتين، والعابرة فيهما
     * بمعرّف واحد. `apart`: القراءة صفحات منفصلة، فالعربي كله في الجزء الأوسع.
     */
    @PluginMethod
    fun quickSeam(call: PluginCall) {
        fun side(name: String) = call.getObject(name)?.optString("path")?.takeIf { it.isNotEmpty() }?.let { File(it) }
        val above = side("above") ?: return call.reject("above.path required"); val below = side("below") ?: return call.reject("below.path required")
        scope.launch {
            try {
                require(above.exists() && below.exists()) { "page file missing" }
                val perf = Perf(); val page = pageOf(call)
                val up = quickly(above, perf, page); val down = quickly(below, perf, page)
                val joined = quickGate.run(PriorityGate.DETECT, perf, page) { probePipeline.seam(above, below, up, down, call.getBoolean("apart", false) == true, perf) }
                val out = JSObject().put("changed", joined != null).put("perf", perfJs(perf, 0))
                if (joined != null) { val ids = JSArray(); joined.shared.forEach { ids.put(it) }; out.put("above", joined.above.json(::sheetJpeg)).put("below", joined.below.json(::sheetJpeg)).put("shared", ids) }
                call.resolve(out)
            } catch (t: Throwable) { call.reject(t.message ?: "seam failed", t.javaClass.simpleName) }
        }
    }

    /**
     * مقصوصات مناطق بعينها بلا كشف ثانٍ: `ids` من الصفحة بأي حالة، و`at:[x,y]` ما تحت الإصبع. `regions` المطلوبة وحدها
     * بشكل quickPage، وأرقام `crop` خاصة بهذه الورقة. لا حبر تحت الإصبع: `regions` فارغة.
     */
    @PluginMethod
    fun quickEyes(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("path required")
        val ids = call.getArray("ids")?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet()
        val at = call.getArray("at")?.takeIf { it.length() == 2 }?.let { it.optDouble(0).toInt() to it.optDouble(1).toInt() }
        scope.launch {
            try {
                val file = File(path); require(file.exists()) { "page file missing" }
                val perf = Perf(); val page = pageOf(call); val quick = quickly(file, perf, page)
                val asked = quickGate.run(PriorityGate.DETECT, perf, page) { probePipeline.eyes(file, quick, ids, at, perf) }
                call.resolve(JSObject.fromJSONObject(QuickPage(quick.pageHash, quick.width, quick.height, asked, emptyList(), 0).json(::sheetJpeg)).put("perf", perfJs(perf, 0)))
            } catch (t: Throwable) { call.reject(t.message ?: "eyes failed", t.javaClass.simpleName) }
        }
    }

    /** ورقة المقصوصات ([QuickEyes]): حروف داكنة على أبيض، والحافة أهم من الحجم. */
    private fun sheetJpeg(img: RgbImage): ByteArray {
        val px = IntArray(img.width * img.height) { i -> val k = i * 3; (0xff shl 24) or ((img.data[k].toInt() and 0xff) shl 16) or ((img.data[k + 1].toInt() and 0xff) shl 8) or (img.data[k + 2].toInt() and 0xff) }
        val bmp = android.graphics.Bitmap.createBitmap(px, img.width, img.height, android.graphics.Bitmap.Config.ARGB_8888)
        return java.io.ByteArrayOutputStream().also { bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 82, it); bmp.recycle() }.toByteArray()
    }

    private suspend fun quickly(file: File, perf: Perf, page: PriorityGate.Page?): QuickPage {
        val opened = probePipeline.open(file, perf)
        return opened.cached ?: quickGate.run(PriorityGate.DETECT, perf, page) { probePipeline.quick(opened, perf) }
    }

    /**
     * القراءة الثانية لصفحة تعثرت سريعتها أو لم يكتمل رسمها ([Pipeline.deepen]). الشكل والمعرّفات كما في [quickPage]،
     * ونتيجتها تحل محلها فيبني عليها renderPage التالي.
     */
    @PluginMethod
    fun analyzePage(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("path required")
        scope.launch {
            try {
                val file = File(path)
                require(file.exists()) { "page file missing" }
                val perf = Perf()
                val thermalWait = coolDown(perf)
                val page = pageOf(call)
                val quick = quickly(file, perf, page)
                val deep = renderGate.run(if (high(call)) PriorityGate.ANALYZE_READER else PriorityGate.ANALYZE_JOB, perf, page) { renderPipeline.deepen(file, quick, perf) }
                probePipeline.keep(deep)
                val thumb = if (deep.textless) "" else perf.time("thumbnail") { probePipeline.thumbnail(file) }
                call.resolve(JSObject.fromJSONObject(deep.json(::sheetJpeg)).put("thumbnail", thumb).put("perf", perfJs(perf, thermalWait)))
            } catch (t: Throwable) {
                call.reject(t.message ?: "analyze failed", t.javaClass.simpleName)
            }
        }
    }

    /** خطوط الطبقة وحدها: لا تنتظر صفحة تُرسم على خطوط الرسم النهائي، ولا تنتظرها. */
    private val overlayFonts by lazy { FontCatalog(context.assets) }

    /**
     * حبر لحظة نادرة للطبقة السريعة (العقد 6): الفقاعة نفسها كما سترسمها الصورة النهائية، صورةً شفافة بوحدات الصفحة.
     * `image: null` = الأثر أضر بالقراءة فسقط. الملف يُسمّى ببصمة مدخلاته، فالصفحة التي تُفتح ثانية لا تُرسم لحظتها ثانية.
     */
    @PluginMethod
    fun letterArt(call: PluginCall) {
        val arabic = call.getString("arabic")?.take(600) ?: return call.reject("arabic required")
        val style = BubbleStyle.from(call.getObject("style"), MAX_SIDE, MAX_SIDE) ?: return call.reject("style required")
        val recipe = Recipe.from(call.getObject("recipe"))?.takeIf { it.pressed } ?: return call.resolve(JSObject().put("image", org.json.JSONObject.NULL))
        val pull = call.getArray("emphasis"); val width = (call.getInt("pageWidth") ?: 1080).coerceIn(64, MAX_SIDE)
        val tone = Tone(call.getString("mood"), if (pull == null) emptyList() else (0 until minOf(2, pull.length())).map { pull.optString(it).take(60) }.filter { it.isNotBlank() }, recipe, call.getString("kind"), (call.getDouble("force") ?: 1.0).coerceIn(0.0, 1.0)); val pack = call.getString("pack")
        scope.launch {
            try {
                val key = ModelStore.sha256Hex(listOf(style.json(), arabic, tone.mood, tone.emphasis, call.getObject("recipe"), tone.kind, pack, width, INK_VERSION).joinToString("\u0001").toByteArray()).take(32)
                val dir = File(context.cacheDir, "letter-art").apply { mkdirs() }; val file = File(dir, "$key.webp"); val note = File(dir, "$key.txt")
                val place = if (file.exists() && note.exists()) note.readText() else synchronized(overlayFonts) {
                    val art = overlayFonts.fit(Letters(style, tone, pack, width), arabic)?.let { overlayFonts.pressed(it) }
                    if (art == null) "" else {
                        val part = File(dir, "$key.part"); part.outputStream().use { art.image.compress(if (android.os.Build.VERSION.SDK_INT >= 30) android.graphics.Bitmap.CompressFormat.WEBP_LOSSLESS else @Suppress("DEPRECATION") android.graphics.Bitmap.CompressFormat.WEBP, if (android.os.Build.VERSION.SDK_INT >= 30) 10 else 100, it) }
                        check(part.renameTo(file)) { "letter art not saved" }
                        "${art.x},${art.y},${art.width},${art.height}".also { note.writeText(it) } } }
                dir.listFiles()?.takeIf { it.size > 160 }?.sortedBy { it.lastModified() }?.take(60)?.forEach { it.delete() }
                val at = place.split(",").mapNotNull { it.toFloatOrNull() }
                call.resolve(if (at.size != 4) JSObject().put("image", org.json.JSONObject.NULL) else JSObject().put("image", file.absolutePath).put("x", at[0].toDouble()).put("y", at[1].toDouble()).put("width", at[2].toDouble()).put("height", at[3].toDouble()))
            } catch (t: Throwable) {
                call.reject(t.message ?: "letter art failed", t.javaClass.simpleName)
            }
        }
    }

    @PluginMethod
    fun renderPage(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("path required")
        val regions = call.getArray("regions") ?: return call.reject("regions required")
        scope.launch {
            try {
                val byId = HashMap<String, String>()
                val styles = HashMap<String, BubbleStyle>(); val tones = HashMap<String, Tone>(); val told = HashMap<String, String>()
                for (i in 0 until regions.length()) {
                    val o = regions.getJSONObject(i)
                    val id = o.optString("id", "")
                    val ar = o.optString("arabic", "")
                    if (id.isNotEmpty() && ar.isNotEmpty()) {
                        byId[id] = ar
                        o.optString("source").takeIf { it.isNotBlank() }?.let { told[id] = it }
                        // كما خرج من quickPage؛ أي قيمة خارج مداها تُسقطه فيُقاس من الصفحة. ونبرة المشهد مع العربي
                        BubbleStyle.from(o.optJSONObject("style"), MAX_SIDE, MAX_SIDE)?.let { styles[id] = it }
                        val pull = o.optJSONArray("emphasis")
                        tones[id] = Tone(o.optString("mood").takeIf { it.isNotEmpty() }, if (pull == null) emptyList() else (0 until minOf(2, pull.length())).map { pull.optString(it).take(60) }.filter { it.isNotBlank() }, Recipe.from(o.optJSONObject("recipe")), o.optString("kind").takeIf { it.isNotEmpty() }, o.optDouble("force", 1.0).coerceIn(0.0, 1.0))
                    }
                }
                val lettering = Lettering(call.getString("pack"), styles, tones)
                // ما قالت Luna إنه مؤثر أو حقوق أو لافتة: يبقى أصله عمدًا، وليس نقصًا في فقاعته
                val leave = HashSet<String>()
                call.getArray("leave")?.let { for (i in 0 until it.length()) leave.add(it.getString(i)) }
                val perf = Perf()
                val thermalWait = coolDown(perf)
                val file=File(path)
                // الذاكرة أُفرغت أو الصفحة من ترجمة محفوظة: القراءة السريعة تُعاد هنا بالمعرّفات نفسها
                val quick = quickly(file, perf, pageOf(call))
                val done = renderGate.run(if (high(call)) PriorityGate.RENDER_READER else PriorityGate.RENDER_JOB, perf, pageOf(call)) {
                    renderPipeline.finish(file, quick, byId, outDir, perf, leave, lettering, told = told)
                }
                val failed = JSArray()
                for ((id, status) in done.failed) failed.put(JSObject().put("id", id).put("status", status))
                call.resolve(JSObject().put("path", done.file.absolutePath).put("translated", done.translated).put("failed", failed).put("perf", perfJs(perf, thermalWait)))
            } catch (t: Throwable) {
                call.reject(t.message ?: "render failed", t.javaClass.simpleName)
            }
        }
    }

    /**
     * تشخيص التبييض على الصفحة نفسها: يعيد تشغيل نماذج أندرويد الحالية ثم
     * يحفظ صورة بعد المسح وقبل العربي. لا يمس كاش القارئ.
     */
    @PluginMethod
    fun diagnoseCleaning(call: PluginCall) {
        val path = call.getString("path") ?: return call.reject("path required")
        val regions = call.getArray("regions") ?: return call.reject("regions required")
        scope.launch {
            try {
                val file = File(path)
                require(file.exists()) { "page file missing" }
                val byId = HashMap<String, String>()
                for (i in 0 until regions.length()) {
                    val o = regions.getJSONObject(i)
                    val id = o.optString("id", "")
                    val ar = o.optString("arabic", "")
                    if (id.isNotEmpty() && ar.isNotEmpty()) byId[id] = ar
                }
                val leave = HashSet<String>()
                call.getArray("leave")?.let { for (i in 0 until it.length()) leave.add(it.getString(i)) }
                val perf = Perf()
                val thermalWait = coolDown(perf)
                val quick = quickly(file, perf, pageOf(call))
                val probe = renderGate.run(PriorityGate.BACKGROUND, perf, pageOf(call)) {
                    renderPipeline.finish(file, quick, byId, diagnosticDir, perf, leave, Lettering(), cleanOnly = true)
                }
                diagnosticDir.listFiles()?.forEach { if (it.name != probe.file.name) it.delete() }
                call.resolve(
                    JSObject().put("path", probe.file.absolutePath).put("width", quick.width).put("height", quick.height)
                        .put("fullWidth", quick.width).put("fullHeight", quick.height).put("cleanedRegions", probe.translated).put("perf", perfJs(perf, thermalWait)),
                )
            } catch (t: Throwable) {
                call.reject(t.message ?: "cleaning diagnostic failed", t.javaClass.simpleName)
            }
        }
    }

    // ── مفتاح هذا الجهاز (العقد 4) ──

    private val deviceKey by lazy { DeviceKey(context) }
    private val deviceLuna by lazy { DeviceLuna({ deviceKey.reveal() }) }

    private fun keyJs(s: DeviceKey.Status) = JSObject().put("set", s.set).apply { if (s.set) { put("last4", s.last4); put("savedAt", s.savedAt) } }

    @PluginMethod
    fun translationKey(call: PluginCall) { scope.launch(Dispatchers.IO) { call.resolve(keyJs(deviceKey.status())) } }

    /** يُفحص عند OpenAI ثم يُحفظ مشفّرًا. الرسالة رمز ثابت دائمًا: لا المفتاح ولا نص خطأ يحمل جزءًا منه. */
    @PluginMethod
    fun saveTranslationKey(call: PluginCall) {
        val key = DeviceKey.clean(call.getString("key")) ?: return call.reject("key_format", "key_format")
        scope.launch(Dispatchers.IO) {
            try {
                deviceLuna.check(key)
                call.resolve(keyJs(deviceKey.save(key)))
            } catch (e: DeviceLuna.Rejected) { call.reject(e.code, e.code) }
              catch (_: Throwable) { call.reject("key_store_failed", "key_store_failed") }
        }
    }

    @PluginMethod
    fun removeTranslationKey(call: PluginCall) {
        scope.launch(Dispatchers.IO) { deviceLuna.cancelAll(); deviceKey.remove(); call.resolve(JSObject().put("set", false)) }
    }

    @PluginMethod
    fun deviceTranslate(call: PluginCall) {
        val id = call.getString("streamId")?.takeIf { it.isNotEmpty() && it.length <= 120 } ?: return call.reject("streamId required")
        val body = call.getObject("body") ?: return call.reject("body required")
        scope.launch(Dispatchers.IO) {
            try {
                val out = deviceLuna.translate(id, body) { text -> notifyListeners("lunaChunk", JSObject().put("streamId", id).put("text", text)) }
                call.resolve(JSObject().put("status", out.status).apply { out.error?.let { put("error", it) } })
            } catch (e: DeviceLuna.Rejected) { call.reject(e.code, e.code) }
              catch (t: Throwable) { call.reject("device_translate_failed", t.javaClass.simpleName) }
        }
    }

    @PluginMethod
    fun cancelDeviceTranslate(call: PluginCall) {
        call.getString("streamId")?.let { deviceLuna.cancel(it) }
        call.resolve()
    }

    /** حرارة الجوال (0 لا شيء … 6 إيقاف). */
    private fun thermal(): Int {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return -1
        val pm = context.getSystemService(android.content.Context.POWER_SERVICE) as? android.os.PowerManager ?: return -1
        return pm.currentThermalStatus
    }

    /**
     * الجوال ساخن جدًا (SEVERE فأعلى): مهلة قصيرة قبل الصفحة بدل خنقه حتى يبطئ
     * كل شيء. يرجع زمن الانتظار.
     */
    private suspend fun coolDown(perf: Perf): Long {
        var waited = 0L
        while (waited < 6_000 && thermal() >= 3) {
            kotlinx.coroutines.delay(1_500)
            waited += 1_500
        }
        if (waited > 0) perf.add("thermalWait", waited * 1_000_000)
        return waited
    }

    private fun perfJs(perf: Perf, thermalWait: Long): JSObject {
        val stages = JSObject()
        for ((k, v) in perf.millis()) stages.put(k, v)
        val counts = JSObject()
        for ((k, v) in perf.counts) counts.put(k, v)
        val mem = android.app.ActivityManager.MemoryInfo()
        (context.getSystemService(android.content.Context.ACTIVITY_SERVICE) as? android.app.ActivityManager)?.getMemoryInfo(mem)
        val gcCount = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) runCatching { android.os.Debug.getRuntimeStat("art.gc.gc-count")?.toLongOrNull() }.getOrNull() else null
        val gcTimeMs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) runCatching { android.os.Debug.getRuntimeStat("art.gc.gc-time")?.toLongOrNull() }.getOrNull() else null
        val blockingGcCount = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) runCatching { android.os.Debug.getRuntimeStat("art.gc.blocking-gc-count")?.toLongOrNull() }.getOrNull() else null
        val blockingGcTimeMs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) runCatching { android.os.Debug.getRuntimeStat("art.gc.blocking-gc-time")?.toLongOrNull() }.getOrNull() else null
        return JSObject()
            .put("stages", stages)
            .put("counts", counts)
            .put("ctd", runCatching { renderPipeline.ctdVariant() }.getOrDefault("?"))
            .put("thermal", thermal())
            .put("thermalWaitMs", thermalWait)
            .put("busyPct", renderGate.busyPercent())
            .put("laneBusy",JSObject().put("detect",quickGate.busyPercent()).put("render",renderGate.busyPercent()))
            .put("lowMemory", mem.lowMemory)
            .put("availMemMb", mem.availMem / (1024 * 1024))
            .put("totalMemMb", mem.totalMem / (1024 * 1024))
            .put("lowMemoryThresholdMb", mem.threshold / (1024 * 1024))
            .put("heapMb", (Runtime.getRuntime().totalMemory() - Runtime.getRuntime().freeMemory()) / (1024 * 1024))
            .put("heapLimitMb", Runtime.getRuntime().maxMemory() / (1024 * 1024))
            .put("nativeHeapMb", android.os.Debug.getNativeHeapAllocatedSize() / (1024 * 1024))
            .put("gcCount", gcCount)
            .put("gcTimeMs", gcTimeMs)
            .put("blockingGcCount", blockingGcCount)
            .put("blockingGcTimeMs", blockingGcTimeMs)
    }

    /** الترجمة المقدّمة: يبدأ الخدمة الأمامية أو يحدّث إشعار التقدّم. */
    @PluginMethod
    fun jobProgress(call: PluginCall) {
        val foreground = TranslationJobService.update(context, call.getString("title") ?: "VANTARA", call.getString("text") ?: "", call.getInt("done") ?: 0, call.getInt("total") ?: 0)
        call.resolve(com.getcapacitor.JSObject().put("foreground", foreground))
    }

    @PluginMethod
    fun jobFinished(call: PluginCall) {
        TranslationJobService.finished(context, call.getString("title") ?: "VANTARA", call.getString("text") ?: "", call.getBoolean("keepRunning", false) == true)
        call.resolve()
    }

    @PluginMethod
    fun jobStop(call: PluginCall) {
        TranslationJobService.stop(context)
        call.resolve()
    }

    /** أندرويد 13+: الإشعارات تحتاج إذنًا. يطلبه مرة ويرجع الحالة الحالية. */
    @PluginMethod
    fun notificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return call.resolve(JSObject().put("granted", true))
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (!granted) activity?.let { ActivityCompat.requestPermissions(it, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7303) }
        call.resolve(JSObject().put("granted", granted))
    }
}

/** تنزيل النماذج وحذفها لا يجتمعان، ولو بُني الجسر من جديد أثناءهما. */
private val modelWork = kotlinx.coroutines.sync.Mutex()
private const val STAGE_MAX_BYTES = 40 * 1024 * 1024
private const val STAGE_KEEP = 240
/** صفحتان: واحدة على النموذج وأخرى تُقرأ وتُفك. */
private const val QUICK_PARALLEL = 2
