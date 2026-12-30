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
