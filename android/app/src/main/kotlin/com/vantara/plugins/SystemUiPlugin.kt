package com.vantara.plugins

import android.provider.Settings
import java.security.MessageDigest
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import androidx.activity.result.ActivityResult

/**
 * ملء الشاشة للقارئ.
 *
 * الـWebView لا يستطيع إخفاء شريطي الحالة والتنقّل وحده، والقارئ بلاهما
 * «ملء شاشة» بالاسم فقط. عند القراءة: الشريطان مخفيّان (سحبة من الحافة
 * تُظهرهما مؤقتًا) والشاشة لا تنطفئ وسط الفصل. وعند الخروج يرجع كل شيء.
 */
@CapacitorPlugin(name = "SystemUi")
class SystemUiPlugin : Plugin() {
    private companion object {
        const val STABLE_PACKAGE = "com.vantara.app"
        const val MAX_FILE_BYTES = 32L * 1024 * 1024
    }


    /**
     * مشاركة ملف نصي (إرسال لتطبيق آخر). **ليست حفظًا**: الملف مؤقت في `cacheDir/exports` ويُمنح للتطبيق المستقبل
     * مؤقتًا. كل مشاركة باسم فريد، ولا يُحذف إلا ما مضى عليه يوم، فلا تنكسر مشاركة سابقة. النتيجة «فُتح لوح المشاركة» فقط.
     */
    @PluginMethod
    fun shareFile(call: PluginCall) {
        val text = call.getString("text") ?: return call.reject("المحتوى مطلوب")
        val bytes = text.toByteArray(Charsets.UTF_8)
        if (bytes.size > MAX_FILE_BYTES) return call.reject("الملف أكبر من المسموح", "TOO_LARGE")
        val name = cleanName(call.getString("name"))
        val mime = cleanMime(call.getString("mime"))
        try {
            val dir = java.io.File(context.cacheDir, "exports").apply { mkdirs() }
            val dayAgo = System.currentTimeMillis() - 24 * 3_600_000L
            dir.listFiles()?.filter { it.lastModified() < dayAgo }?.forEach { it.delete() }
            val unique = java.io.File(dir, System.currentTimeMillis().toString()).apply { mkdirs() }
            val file = java.io.File(unique, name).apply { writeBytes(bytes) }
            val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                type = mime
                putExtra(android.content.Intent.EXTRA_STREAM, uri)
                putExtra(android.content.Intent.EXTRA_SUBJECT, call.getString("title") ?: name)
                addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = android.content.Intent.createChooser(send, call.getString("title") ?: "مشاركة الملف").apply { addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK) }
            (activity ?: return call.reject("التطبيق في الخلفية")).startActivity(chooser)
            call.resolve(JSObject().put("status", "share_opened"))
        } catch (t: Throwable) {
            call.reject(t.message ?: "تعذّرت المشاركة")
        }
    }

    // ───── حفظ دائم بمنتقي النظام (SAF): المستخدم يختار المكان، والملف يبقى بعد إعادة التشغيل ويظهر في «الملفات» ─────
    private val documents = java.util.concurrent.ConcurrentHashMap<String, android.net.Uri>()
    private val outputs = java.util.concurrent.ConcurrentHashMap<String, java.io.OutputStream>()
    private val written = java.util.concurrent.ConcurrentHashMap<String, Long>()

    private fun cleanName(raw: String?) = (raw ?: "vantara.json").replace(Regex("[^A-Za-z0-9._-]"), "_").take(80).ifEmpty { "vantara.json" }
    private fun cleanMime(raw: String?) = raw?.takeIf { it.matches(Regex("^[a-z]+/[a-z0-9.+-]+$")) } ?: "application/json"

    /** يفتح «حفظ باسم» في النظام. الإلغاء يرجع رمز CANCELLED، لا نجاحًا. */
    @PluginMethod
    fun createDocument(call: PluginCall) {
        val intent = android.content.Intent(android.content.Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(android.content.Intent.CATEGORY_OPENABLE)
            type = cleanMime(call.getString("mime"))
            putExtra(android.content.Intent.EXTRA_TITLE, cleanName(call.getString("name")))
        }
        startActivityForResult(call, intent, "documentCreated")
    }

    @ActivityCallback
    private fun documentCreated(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != android.app.Activity.RESULT_OK || uri == null) return call.reject("أُلغي الحفظ", "CANCELLED")
        val token = java.util.UUID.randomUUID().toString()
        documents[token] = uri
        written[token] = 0L
        call.resolve(JSObject().put("token", token))
    }

    /** يكتب قطعة نصية في الملف المختار (الملف الكبير يُرسل قطعًا فلا يضيق به جسر WebView). */
    @PluginMethod
    fun writeDocument(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("رمز الملف مطلوب")
        val uri = documents[token] ?: return call.reject("الملف غير معروف", "UNKNOWN_DOCUMENT")
        val bytes = (call.getString("text") ?: "").toByteArray(Charsets.UTF_8)
        val total = (written[token] ?: 0L) + bytes.size
        if (total > MAX_FILE_BYTES) { abort(token); return call.reject("الملف أكبر من المسموح", "TOO_LARGE") }
        try {
            val out = outputs.getOrPut(token) { context.contentResolver.openOutputStream(uri, "wt") ?: throw java.io.IOException("تعذّر فتح الملف للكتابة") }
            out.write(bytes)
            written[token] = total
            call.resolve()
        } catch (t: Throwable) {
            abort(token)
            call.reject(t.message ?: "تعذّرت الكتابة", "WRITE_FAILED")
        }
    }

    /**
     * يغلق الملف ثم يقرؤه من التخزين ويطابق حجمه وبصمته SHA-256 بما أُرسل. النجاح = ملف دائم مطابق، باسمه الظاهر.
     */
    @PluginMethod
    fun finishDocument(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("رمز الملف مطلوب")
        val uri = documents[token] ?: return call.reject("الملف غير معروف", "UNKNOWN_DOCUMENT")
        try {
            outputs.remove(token)?.apply { flush(); close() }
            val digest = MessageDigest.getInstance("SHA-256")
            var size = 0L
            context.contentResolver.openInputStream(uri)?.use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    digest.update(buffer, 0, n)
                    size += n
                }
            } ?: throw java.io.IOException("تعذّر قراءة الملف بعد حفظه")
            val hex = digest.digest().joinToString("") { "%02x".format(it) }
            var shown: String? = null
            context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) shown = c.getString(0) }
            val expected = call.getString("sha256")
            val expectedBytes = call.getLong("bytes")
            val ok = (expected == null || expected == hex) && (expectedBytes == null || expectedBytes == size)
            documents.remove(token); written.remove(token)
            call.resolve(JSObject().put("status", if (ok) "saved" else "failed").put("bytes", size).put("sha256", hex).put("name", shown).put("uri", uri.toString()))
        } catch (t: Throwable) {
            abort(token)
            call.reject(t.message ?: "تعذّر التحقق من الملف", "VERIFY_FAILED")
        }
    }

    /** يلغي كتابة لم تكتمل ويحذف الملف الناقص، فلا يبقى ملف مقطوع يبدو نسخة. */
    @PluginMethod
    fun abortDocument(call: PluginCall) {
        abort(call.getString("token") ?: "")
        call.resolve()
    }

    private fun abort(token: String) {
        runCatching { outputs.remove(token)?.close() }
        val uri = documents.remove(token) ?: return
        written.remove(token)
        runCatching { android.provider.DocumentsContract.deleteDocument(context.contentResolver, uri) }
    }

    /** The sole local preference, shared with native playback UI. Stable is denied in Kotlin. */
    @PluginMethod
    fun diagnostics(call: PluginCall) {
        val requested = call.getBoolean("visible")
        if (requested != null && !com.vantara.app.BuildConfig.DEBUG) {
            call.reject("Diagnostics are available in Debug builds only", "DEBUG_ONLY")
            return
        }
        if (requested != null) DiagnosticVisibility.set(context, requested)
        val visible = DiagnosticVisibility.visible(context)
        if (requested != null) { if (visible) MainThreadWatch.start() else MainThreadWatch.stop() }
        call.resolve(JSObject().put("debug", com.vantara.app.BuildConfig.DEBUG).put("visible", visible))
    }

    // رصد الخيط الرئيسي (MainThreadWatch): يعمل مع «إظهار التشخيص» في Debug فقط، من الإقلاع
    override fun load() {
        if (DiagnosticVisibility.visible(context)) MainThreadWatch.start()
        // Bridge's main WebView owns the OS-drawn scroll indicator. Keep scrolling,
        // touch input and scroll restoration untouched: hide only that indicator.
        activity?.runOnUiThread {
            bridge?.webView?.let { web ->
                web.isVerticalScrollBarEnabled = false
                web.isHorizontalScrollBarEnabled = false
            }
        }
    }

    /** الرسائل الطويلة على الخيط الرئيسي مؤخرًا، لتقرير وقفات القارئ. Debug فقط. */
    @PluginMethod
    fun mainThreadStalls(call: PluginCall) {
        if (!com.vantara.app.BuildConfig.DEBUG) return call.reject("Diagnostics are available in Debug builds only", "DEBUG_ONLY")
        val list = com.getcapacitor.JSArray()
        for ((ago, block) in MainThreadWatch.recent()) {
            list.put(JSObject().put("agoMs", ago).put("ms", block.ms).put("what", block.what).put("stack", com.getcapacitor.JSArray(block.stack)))
        }
        call.resolve(JSObject().put("blocks", list))
    }

    /**
     * معرّف أندرويد الثابت لنفس (مفتاح توقيع التطبيق + المستخدم + الجهاز).
     *
     * لا يُستعمل كسرّ؛ هو فقط مفتاح الاسترجاع بعد حذف التطبيق. الاعتماد الأول
     * يبقى يدويًا، والإلغاء الصريح في الخادم لا يُعاد فتحه بهذا المعرّف.
     */
    @PluginMethod
    fun deviceId(call: PluginCall) {
        val currentActivity = activity ?: return call.reject("no activity")
        val identifier = Settings.Secure.getString(
            currentActivity.contentResolver,
            Settings.Secure.ANDROID_ID,
        )?.trim()?.lowercase()
        if (identifier.isNullOrBlank()) return call.reject("android id unavailable")

        // Stable وDebug موقّعتان بمفتاح واحد فيعطيهما أندرويد نفس ANDROID_ID، ولكل منهما تخزينه واعتماده. الخادم يحفظ
        // اعتمادًا واحدًا لكل (جهاز، حساب)، فكانت كل نسخة تُسقط ثقة الأخرى. النسخة الأساسية تبقى على معرّفها، وغيرها
        // يأخذ معرّفًا مشتقًا من اسم حزمته (ثابتًا بعد إعادة التثبيت)، ومعه المشترك ليُنقل التثبيت القديم مرة واحدة.
        val ret = JSObject()
        val pkg = currentActivity.packageName
        if (pkg == STABLE_PACKAGE) {
            ret.put("identifier", identifier)
        } else {
            val digest = MessageDigest.getInstance("SHA-256").digest("$pkg:$identifier".toByteArray(Charsets.UTF_8))
            ret.put("identifier", digest.joinToString("") { "%02x".format(it) }.take(16))
            ret.put("shared", identifier)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun immersive(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        val activity = activity ?: return call.reject("no activity")
        activity.runOnUiThread {
            val window = activity.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            if (on) {
                controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            call.resolve()
        }
    }
}
