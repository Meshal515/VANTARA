package com.vantara.plugins

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import android.provider.Settings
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

internal data class DocumentVerifyResult(
    val ok: Boolean,
    val bytes: Long,
    val sha256: String,
    val deletedCorrupt: Boolean,
)

/**
 * Pure, testable SAF document-session manager guaranteeing:
 * 1. Serialized per-token writes (never opens duplicate OutputStreams or corrupts written byte counts).
 * 2. Bounded open sessions (`maxOpenSessions`) to prevent file-descriptor leaks.
 * 3. Read-back verification against BOTH locally written byte count and caller-supplied sha256/bytes.
 * 4. Automatic deletion of incomplete or mismatched documents on failure, abort, or Plugin destroy.
 */
internal class SafDocumentSessionStore<U>(
    private val maxFileBytes: Long,
    private val maxOpenSessions: Int = 8,
    private val openOutput: (U) -> OutputStream,
    private val openInput: (U) -> InputStream,
    private val deleteTarget: (U) -> Unit,
) {
    private class Session<U>(val uri: U) {
        val lock = Any()
        var output: OutputStream? = null
        var writtenBytes: Long = 0L
        var closed: Boolean = false
    }

    private val sessions = ConcurrentHashMap<String, Session<U>>()
    private val registerLock = Any()

    fun register(uri: U): String = synchronized(registerLock) {
        if (sessions.size >= maxOpenSessions) {
            throw IOException("Too many open document export sessions")
        }
        val token = UUID.randomUUID().toString()
        sessions[token] = Session(uri)
        token
    }

    fun uriOf(token: String): U? = sessions[token]?.uri

    fun write(token: String, bytes: ByteArray) {
        val session = sessions[token] ?: throw NoSuchElementException("UNKNOWN_DOCUMENT")
        synchronized(session.lock) {
            if (session.closed || sessions[token] !== session) {
                throw NoSuchElementException("UNKNOWN_DOCUMENT")
            }
            val nextTotal = session.writtenBytes + bytes.size
            if (nextTotal > maxFileBytes) {
                abortLocked(token, session)
                throw IllegalArgumentException("TOO_LARGE")
            }
            try {
                val out = session.output ?: openOutput(session.uri).also { session.output = it }
                out.write(bytes)
                session.writtenBytes = nextTotal
            } catch (t: Throwable) {
                abortLocked(token, session)
                throw t
            }
        }
    }

    fun finish(token: String, expectedSha256: String?, expectedBytes: Long?): DocumentVerifyResult {
        val session = sessions[token] ?: throw NoSuchElementException("UNKNOWN_DOCUMENT")
        synchronized(session.lock) {
            if (session.closed || sessions[token] !== session) {
                throw NoSuchElementException("UNKNOWN_DOCUMENT")
            }
            session.closed = true
            sessions.remove(token, session)
            try {
                // يبقى مسجّلًا حتى يُغلق فعلًا: فشل flush (امتلأ التخزين) كان يترك الملف مفتوحًا
                session.output?.let { out ->
                    out.flush()
                    out.close()
                    session.output = null
                }
                val digest = MessageDigest.getInstance("SHA-256")
                var size = 0L
                openInput(session.uri).use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        digest.update(buffer, 0, n)
                        size += n
                    }
                }
                val hex = digest.digest().joinToString("") { "%02x".format(it) }
                val matchesWritten = size == session.writtenBytes
                val matchesSha = expectedSha256 == null || expectedSha256.equals(hex, ignoreCase = true)
                val matchesExpectedBytes = expectedBytes == null || expectedBytes == size
                val ok = matchesWritten && matchesSha && matchesExpectedBytes
                val removed = !ok && runCatching { deleteTarget(session.uri) }.isSuccess
                return DocumentVerifyResult(ok = ok, bytes = size, sha256 = hex, deletedCorrupt = removed)
            } catch (t: Throwable) {
                runCatching { session.output?.close() }
                session.output = null
                runCatching { deleteTarget(session.uri) }
                throw t
            }
        }
    }

    fun abort(token: String) {
        val session = sessions[token] ?: return
        synchronized(session.lock) {
            abortLocked(token, session)
        }
    }

    fun closeAndAbortAll() {
        val keys = sessions.keys.toList()
        for (token in keys) {
            abort(token)
        }
    }

    fun openCount(): Int = sessions.size

    private fun abortLocked(token: String, session: Session<U>) {
        if (session.closed) return
        session.closed = true
        sessions.remove(token, session)
        runCatching { session.output?.close() }
        session.output = null
        runCatching { deleteTarget(session.uri) }
    }
}

/**
 * ملء الشاشة للقارئ، وحفظ/مشاركة ملفات VANTARA Passport، ومعرّف الجهاز.
 *
 * تحكّم هذه الإضافة بأشرطة نظام Android الأصلية فقط (`immersive`)، ومنفصلة تمامًا عن شريط التنقّل الداخلي للتطبيق.
 */
@CapacitorPlugin(name = "SystemUi")
class SystemUiPlugin : Plugin() {
    companion object {
        @Volatile private var turning: SystemUiPlugin? = null

        /** من MainActivity قبل النظام. `true`: أخذها القارئ فلا يتغير الصوت. الضغط المطوّل يقلّب صفحة واحدة. */
        @JvmStatic
        fun volumeKey(event: android.view.KeyEvent): Boolean {
            val reader = turning ?: return false
            val down = when (event.keyCode) {
                android.view.KeyEvent.KEYCODE_VOLUME_DOWN -> true
                android.view.KeyEvent.KEYCODE_VOLUME_UP -> false
                else -> return false
            }
            if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) reader.notifyListeners("volumeKey", JSObject().put("down", down))
            return true
        }

        private const val STABLE_PACKAGE = "com.vantara.app"
        private const val MAX_FILE_BYTES = 32L * 1024 * 1024
        private const val MAX_OPEN_DOCUMENTS = 8
    }

    /**
     * مشاركة ملف نصي (إرسال لتطبيق آخر). **ليست حفظًا**: الملف مؤقت في `cacheDir/exports` ويُمنح للتطبيق المستقبل
     * مؤقتًا. كل مشاركة باسم ومجلد فريدين، وتُحذف المجلدات التي مضى عليها يوم كامل بشكل متكرر.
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
            dir.listFiles()?.filter { it.lastModified() < dayAgo }?.forEach { it.deleteRecursively() }
            val unique = java.io.File(dir, UUID.randomUUID().toString()).apply { mkdirs() }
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
    private val docSessions by lazy {
        SafDocumentSessionStore<android.net.Uri>(
            maxFileBytes = MAX_FILE_BYTES,
            maxOpenSessions = MAX_OPEN_DOCUMENTS,
            openOutput = { uri -> context.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("تعذّر فتح الملف للكتابة") },
            openInput = { uri -> context.contentResolver.openInputStream(uri) ?: throw IOException("تعذّر قراءة الملف بعد حفظه") },
            deleteTarget = { uri -> check(android.provider.DocumentsContract.deleteDocument(context.contentResolver, uri)) { "لم يُحذف الملف" } },
        )
    }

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
        try {
            val token = docSessions.register(uri)
            call.resolve(JSObject().put("token", token))
        } catch (t: Throwable) {
            runCatching { android.provider.DocumentsContract.deleteDocument(context.contentResolver, uri) }
            call.reject(t.message ?: "تعذّر بدء جلسة الحفظ", "TOO_MANY_DOCUMENTS")
        }
    }

    /** يكتب قطعة نصية في الملف المختار (الملف الكبير يُرسل قطعًا فلا يضيق به جسر WebView). */
    @PluginMethod
    fun writeDocument(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("رمز الملف مطلوب")
        val bytes = (call.getString("text") ?: "").toByteArray(Charsets.UTF_8)
        try {
            docSessions.write(token, bytes)
            call.resolve()
        } catch (_: NoSuchElementException) {
            call.reject("الملف غير معروف", "UNKNOWN_DOCUMENT")
        } catch (e: IllegalArgumentException) {
            if (e.message == "TOO_LARGE") call.reject("الملف أكبر من المسموح", "TOO_LARGE")
            else call.reject(e.message ?: "تعذّرت الكتابة", "WRITE_FAILED")
        } catch (t: Throwable) {
            call.reject(t.message ?: "تعذّرت الكتابة", "WRITE_FAILED")
        }
    }

    /**
     * يغلق الملف ثم يقرؤه من التخزين ويطابق حجمه وبصمته SHA-256 بما أُرسل.
     * إن فشل التحقق يُحذف الملف الناقص/التالف فورًا قبل إرجاع `status: "failed"`.
     */
    @PluginMethod
    fun finishDocument(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("رمز الملف مطلوب")
        val uri = docSessions.uriOf(token) ?: return call.reject("الملف غير معروف", "UNKNOWN_DOCUMENT")
        try {
            val expected = call.getString("sha256")
            val expectedBytes = call.getLong("bytes")
            val verified = docSessions.finish(token, expected, expectedBytes)
            var shown: String? = null
            if (verified.ok) {
                runCatching {
                    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) shown = c.getString(0)
                    }
                }
            }
            call.resolve(
                JSObject()
                    .put("status", if (verified.ok) "saved" else "failed")
                    .put("bytes", verified.bytes)
                    .put("sha256", verified.sha256)
                    .put("name", shown)
                    .put("uri", uri.toString()),
            )
        } catch (_: NoSuchElementException) {
            call.reject("الملف غير معروف", "UNKNOWN_DOCUMENT")
        } catch (t: Throwable) {
            call.reject(t.message ?: "تعذّر التحقق من الملف", "VERIFY_FAILED")
        }
    }

    /** يلغي كتابة لم تكتمل ويحذف الملف الناقص، فلا يبقى ملف مقطوع يبدو نسخة. */
    @PluginMethod
    fun abortDocument(call: PluginCall) {
        docSessions.abort(call.getString("token") ?: "")
        call.resolve()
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
        activity?.runOnUiThread {
            bridge?.webView?.let { web ->
                web.isVerticalScrollBarEnabled = false
                web.isHorizontalScrollBarEnabled = false
            }
        }
    }

    override fun handleOnPause() {
        super.handleOnPause()
        MainThreadWatch.pause()
    }

    override fun handleOnResume() {
        super.handleOnResume()
        MainThreadWatch.resume()
    }

    override fun handleOnDestroy() {
        if (turning === this) turning = null
        MainThreadWatch.pause()
        docSessions.closeAndAbortAll()
        super.handleOnDestroy()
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
     * صفحة مخفية كود موقعها يشغل المعالج بلا توقف `ms`، كما تفعل صفحة تحقق فتحتها إضافة: هل يبقى خيط الواجهة حرًا؟ `apart` بالطريق الذي
     * يأخذه كود الإضافات الآن (SourcePage)، وبدونه كما كانت. لرحلة المحاكي، Debug فقط.
     */
    @PluginMethod
    fun busyPage(call: PluginCall) {
        if (!com.vantara.app.BuildConfig.DEBUG) return call.reject("Diagnostics are available in Debug builds only", "DEBUG_ONLY")
        val ms = (call.getInt("ms") ?: 3000).coerceIn(200, 8000)
        val apart = call.getBoolean("apart", true) != false
        val main = activity ?: return call.reject("no activity")
        main.runOnUiThread {
            val page = if (apart) com.vantara.web.SourcePage(main) else android.webkit.WebView(main)
            @Suppress("SetJavaScriptEnabled")
            page.settings.javaScriptEnabled = true
            page.loadDataWithBaseURL("https://journey.invalid/", "<script>const end=Date.now()+$ms;(function work(){const t=Date.now()+400;while(Date.now()<t);if(Date.now()<end)setTimeout(work,0)})()</script>", "text/html", "utf-8", null)
            page.postDelayed({ page.stopLoading(); page.destroy() }, ms + 600L)
            call.resolve(JSObject().put("profiles", com.vantara.verification.VantaraProfiles.multiProfileSupported()))
        }
    }

    /**
     * معرّف أندرويد الثابت لنفس (مفتاح توقيع التطبيق + المستخدم + الجهاز).
     */
    @PluginMethod
    fun deviceId(call: PluginCall) {
        val ctx = context ?: activity ?: return call.reject("no context")
        if (com.vantara.visitor.VisitorMode.active(ctx)) return call.resolve(JSObject().put("identifier", com.vantara.visitor.VisitorMode.deviceId(ctx)))
        val identifier = Settings.Secure.getString(
            ctx.contentResolver,
            Settings.Secure.ANDROID_ID,
        )?.trim()?.lowercase()
        if (identifier.isNullOrBlank()) return call.reject("android id unavailable")

        val ret = JSObject()
        val pkg = ctx.packageName
        if (pkg == STABLE_PACKAGE) {
            ret.put("identifier", identifier)
        } else {
            val digest = MessageDigest.getInstance("SHA-256").digest("$pkg:$identifier".toByteArray(Charsets.UTF_8))
            ret.put("identifier", digest.joinToString("") { "%02x".format(it) }.take(16))
            ret.put("shared", identifier)
        }
        call.resolve(ret)
    }

    /** «وضع أول زائر» (Debug وحده): بلا `on` يقول حاله، ومعها يبدّله ويعيد فتح التطبيق. */
    @PluginMethod
    fun visitor(call: PluginCall) {
        val at = activity ?: return call.reject("no activity")
        val want = call.getBoolean("on") ?: return call.resolve(JSObject().put("available", com.vantara.app.BuildConfig.DEBUG).put("active", com.vantara.visitor.VisitorMode.active(at)))
        at.runOnUiThread { try { com.vantara.visitor.VisitorMode.switch(at, want) } catch (error: Throwable) { call.reject(error.message ?: "visitor") } }
    }

    @PluginMethod
    fun immersive(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        // «الشاشة لا تنطفئ» من ضبط القراءة. من لا يرسله (إصدار أقدم من الواجهة) كما كان
        val awake = call.getBoolean("awake", true) ?: true
        val currentActivity = activity ?: return call.reject("no activity")
        currentActivity.runOnUiThread {
            if (currentActivity.isFinishing || currentActivity.isDestroyed) {
                call.reject("activity destroyed")
                return@runOnUiThread
            }
            val window = currentActivity.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            if (on) {
                controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
                if (awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
            call.resolve()
        }
    }

    /** أزرار الصوت تقلّب صفحات القارئ وهو مفتوح. تعود للصوت حين يُغلق، أو حين يغادر المستخدم التطبيق. */
    @PluginMethod
    fun volumeKeys(call: PluginCall) {
        turning = this.takeIf { call.getBoolean("on", false) == true }
        call.resolve()
    }
}
