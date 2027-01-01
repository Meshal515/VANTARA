package com.vantara.plugins

import android.util.AtomicFile
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

/** Independent of WebView/localStorage/IndexedDB quotas. AtomicFile retains the
 * previous complete copy if writing or syncing its replacement fails. No API
 * clears these files on a browser quota error, logout, or an APK update. */
@CapacitorPlugin(name = "AccountBackup")
class AccountBackupPlugin : Plugin() {
    private val lock = Any()
    /**
     * خيط خاص بالترتيب نفسه (FIFO): خيط Capacitor واحد لكل الإضافات، والكتابة هنا نسخة الحساب كلها (تحليل JSON
     * ثم fsync) عند أول هدوء 1.5 ث، أي وأنت تنتظر في ورقة السيرفرات. عليه كان `pick` و`play` ينتظرانها:
     * «يبدأ…» يبقى والمشغّل لا يُفتح.
     */
    private val io = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "vantara-account-backup").apply { isDaemon = true } }

    private fun file(call: PluginCall): AtomicFile {
        val name = fileNameFor(call.getString("userId") ?: error("missing account"))
        val kind = call.getString("kind")
        require(kind == "snapshot" || kind == "queue") { "invalid backup kind" }
        val directory = File(context.noBackupFilesDir, "account-recovery")
        check(directory.isDirectory || directory.mkdirs()) { "backup directory unavailable" }
        return AtomicFile(File(directory, "$name.$kind.json"))
    }

    @PluginMethod
    fun read(call: PluginCall) = io.execute {
        synchronized(lock) {
            try {
                val backup = file(call)
                val result = JSObject()
                if (backup.baseFile.exists() || File(backup.baseFile.path + ".bak").exists()) {
                    val value = String(backup.readFully(), Charsets.UTF_8)
                    require(JSONObject(value).optString("userId") == call.getString("userId")) { "backup account mismatch" }
                    result.put("value", value)
                }
                call.resolve(result)
            } catch (error: Exception) {
                call.reject("account backup read failed", error)
            }
        }
    }

    @PluginMethod
    fun write(call: PluginCall) = io.execute {
        synchronized(lock) {
            var backup: AtomicFile? = null
            var output: FileOutputStream? = null
            try {
                val value = call.getString("value") ?: error("missing backup")
                require(JSONObject(value).optString("userId") == call.getString("userId")) { "backup account mismatch" }
                backup = file(call)
                abandon()
                forgetStamp(call)
                output = backup.startWrite()
                output.write(value.toByteArray(Charsets.UTF_8))
                backup.finishWrite(output)
                call.resolve()
            } catch (error: Exception) {
                if (output != null) backup?.failWrite(output)
                call.reject("account backup write failed", error)
            }
        }
    }

    /** نسخة تُكتب الآن جزءًا جزءًا: الملف السابق باقٍ حتى يصل آخر جزء. */
    private class Copy(val id: String, val file: AtomicFile, val output: FileOutputStream) { var next = 0 }
    private var copy: Copy? = null

    /**
     * جزء من نسخة الحساب. رسالة الجسر تُحلَّل كاملة على خيط الواجهة (`onPostMessage`)، فنسخة في رسالة واحدة كانت توقف اللمس والتمرير
     * 45–211ms بحساب حقيقي الحجم على المحاكي، والأجزاء لا وقفة لها (رحلة «نسخة الحساب»). والجزء الذي لا يلي ما قبله يلغي النسخة كلها، فلا يُبدَّل الملف إلا بنسخة كاملة بترتيبها.
     */
    @PluginMethod
    fun writePart(call: PluginCall) = io.execute {
        synchronized(lock) {
            try {
                val id = call.getString("id") ?: error("missing copy id")
                val index = call.getInt("index") ?: error("missing part index")
                val text = call.getString("text") ?: error("missing part")
                if (index == 0) {
                    abandon()
                    val target = file(call)
                    copy = Copy(id, target, target.startWrite())
                }
                val open = copy
                check(open != null && open.id == id && open.next == index) { "backup part out of order" }
                open.output.write(text.toByteArray(Charsets.UTF_8))
                open.next += 1
                if (call.getBoolean("last", false) == true) {
                    // الوقت يُمحى قبل تبديل الملف ويُكتب بعده: موت بينهما يترك نسخة بلا وقت فتُقرأ كاملة، لا وقتًا أقدم منها
                    forgetStamp(call)
                    open.file.finishWrite(open.output)
                    copy = null
                    stamp(call).writeText("${call.getLong("savedAt") ?: 0L}\n")
                }
                call.resolve()
            } catch (error: Exception) {
                abandon()
                call.reject("account backup part failed", error)
            }
        }
    }

    /** هل توجد نسخة، ومتى حُفظت (0 إن لم يُعرف)؟ بلا قراءتها. */
    @PluginMethod
    fun peek(call: PluginCall) = io.execute {
        synchronized(lock) {
            try {
                val backup = file(call)
                val result = JSObject()
                result.put("exists", backup.baseFile.exists() || File(backup.baseFile.path + ".bak").exists())
                result.put("savedAt", stamp(call).takeIf { it.exists() }?.readText()?.takeIf { it.endsWith("\n") }?.trim()?.toLongOrNull() ?: 0L)
                call.resolve(result)
            } catch (error: Exception) {
                call.reject("account backup peek failed", error)
            }
        }
    }

    private fun stamp(call: PluginCall) = File(file(call).baseFile.path + ".at")

    private fun forgetStamp(call: PluginCall) { val at = stamp(call); check(!at.exists() || at.delete()) { "backup stamp unavailable" } }

    private fun abandon() {
        copy?.let { it.file.failWrite(it.output) }
        copy = null
    }

    companion object {
        private val PLAIN = Regex("[A-Za-z0-9_-]{1,80}")

        /**
         * اسم ملف الحساب. المعرّف الخام (نسخ قديمة) اسمه كما كان. ومفتاح الحساب المقصور على خادمه
         * (`srv:<serverId>:<account>`، `local:<account>`) فيه نقطتان ومعرّف يعلنه الخادم، فاسمه بصمته: كان يُرفض كله
         * فلا تُكتب نسخة أي حساب. الملف نفسه يحمل المفتاح كاملًا ويُطابق عند القراءة.
         */
        internal fun fileNameFor(userId: String): String {
            require(userId.isNotEmpty() && userId.length <= 512) { "invalid account" }
            if (userId.matches(PLAIN)) return userId
            val digest = MessageDigest.getInstance("SHA-256").digest(userId.toByteArray(Charsets.UTF_8))
            return "k." + digest.joinToString("") { "%02x".format(it) }
        }
    }
}
