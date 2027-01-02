package com.vantara.anime.player

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** قناة واحدة من المشغّل إلى الجسر (والجسر يبثّها للواجهة). */
object PlaybackEvents {
    data class Progress(
        val session: String,
        val candidateId: String,
        val sourceId: String,
        val animeId: String,
        val episode: Float,
        val positionMs: Long,
        val durationMs: Long,
        val final: Boolean,
        /** رمز السيرفر الذي يعمل (HGC…): الواجهة تتذكّره لهذا الأنمي. */
        val code: String?,
        val watchedRatio: Double = 0.0,
        /** المشغّل ذهب للخلفية: الموضع يُرفع الآن، فالجهاز الآخر يكمل من ثانيته. */
        val leaving: Boolean = false,
    )

    @Volatile var listener: ((Progress) -> Unit)? = null

    /** أحداث عامة بالاسم: `server` (تفضيل)، `outbox` (شيء ينتظر الإرسال). */
    @Volatile var events: ((String, JSONObject) -> Unit)? = null

    fun emit(p: Progress) = listener?.invoke(p)

    fun emit(name: String, data: JSONObject) = events?.invoke(name, data)
}

/**
 * صندوق صادر محفوظ: «أرسل اللحظة لصديق» من المشغّل لا يضيع إن كانت الواجهة
 * نائمة خلفه أو أُغلق التطبيق. الواجهة تسحبه ([drain]) عند الحدث وعند كل عودة،
 * وترسله عبر طابور المزامنة الذي يعيد المحاولة وحده.
 */
object Outbox {
    private const val PREFS = "vantara.player.outbox"
    private const val KEY = "items"
    private const val STILL = "stillFile"

    private fun stills(context: Context) = java.io.File(context.filesDir, "moments")

    /** [still]: صورة الفريم، ملف بجانب الصندوق لا داخله. تعذّر حفظها لا يمنع الإرسال. */
    fun push(context: Context, item: JSONObject, still: android.graphics.Bitmap) {
        runCatching {
            val dir = stills(context).apply { mkdirs() }
            val file = java.io.File(dir, "m-${System.nanoTime()}.webp")
            @Suppress("DEPRECATION")
            val format = if (android.os.Build.VERSION.SDK_INT >= 30) android.graphics.Bitmap.CompressFormat.WEBP_LOSSY else android.graphics.Bitmap.CompressFormat.WEBP
            file.outputStream().use { still.compress(format, 82, it) }
            item.put(STILL, file.name).put("stillWidth", still.width).put("stillHeight", still.height)
        }
        push(context, item)
    }

    /** الصورة نصًا مع صاحبها، ثم يُحذف ملفها: سلّمناها للواجهة التي تقفلها وترسلها. */
    private fun attach(context: Context, item: JSONObject) {
        val name = item.optString(STILL).takeIf { it.isNotEmpty() && '/' !in it } ?: return
        item.remove(STILL)
        val file = java.io.File(stills(context), name)
        runCatching { item.put("still", "data:image/webp;base64," + android.util.Base64.encodeToString(file.readBytes(), android.util.Base64.NO_WRAP)) }
        file.delete()
    }

    @Synchronized
    fun push(context: Context, item: JSONObject) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = runCatching { JSONArray(prefs.getString(KEY, "[]")) }.getOrDefault(JSONArray())
        list.put(item.put("id", "o-${System.nanoTime()}").put("at", System.currentTimeMillis()))
        prefs.edit().putString(KEY, list.toString()).apply()
        PlaybackEvents.emit("outbox", JSONObject().put("count", list.length()))
    }

    @Synchronized
    fun drain(context: Context, userId: String): JSONArray {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = runCatching { JSONArray(prefs.getString(KEY, "[]")) }.getOrDefault(JSONArray())
        val mine = JSONArray()
        val others = JSONArray()
        for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            // Unowned legacy items stay quarantined: we cannot infer who sent them.
            if (item.optString("userId") == userId) mine.put(item.also { attach(context, it) }) else others.put(item)
        }
        prefs.edit().putString(KEY, others.toString()).apply()
        return mine
    }
}
