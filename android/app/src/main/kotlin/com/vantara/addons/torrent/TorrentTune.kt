package com.vantara.addons.torrent

import android.content.Context
import org.json.JSONObject

/**
 * ضبط التورنت من الإعدادات (lib/tune/torrent.js). كل قيمة تُقصّ إلى حدودها هنا مهما وصل، وبلا ضبط هي ما كان قبل هذه الصفحة:
 * بلا حد سرعة، و400 اتصال، والتجهيز على الواي فاي. حدود الأمان (الشبكة العامة، المساحة الدنيا، النافذة) ليست ضبطًا.
 */
data class TorrentTune(
    val on: Boolean = true, val wifiOnly: Boolean = false,
    /** بايت في الثانية. 0 = بلا حد. */
    val down: Int = 0, val up: Int = 0,
    val peers: Int = MAX_PEERS,
    /** wifi | always | never */
    val warm: String = "wifi",
    /** ما يبقى على الجهاز من تورنتات لا تعمل. */
    val idleBytes: Long = IDLE_DEFAULT,
) {
    /** أيُستعمل على هذه الشبكة؟ */
    fun allowed(unmetered: Boolean) = on && (!wifiOnly || unmetered)
    /** أتُجهَّز بياناته قبل الضغط؟ */
    fun warms(unmetered: Boolean) = allowed(unmetered) && warm != "never"
    fun json(): JSONObject = JSONObject().put("on", on).put("wifiOnly", wifiOnly).put("down", down).put("up", up).put("peers", peers).put("warm", warm).put("idleBytes", idleBytes)

    companion object {
        const val PREFS = "vantara.torrent"
        const val KEY = "tune.v1"
        const val MAX_PEERS = 400
        const val IDLE_DEFAULT = 64L * 1024 * 1024
        /** دون 256KB/s لا تعمل حلقة: حدٌّ أصغر يصير هذا. */
        private const val MIN_RATE = 256 * 1024
        private const val MAX_RATE = 100 * 1024 * 1024
        private fun rate(v: Int) = if (v <= 0) 0 else v.coerceIn(MIN_RATE, MAX_RATE)

        fun from(o: JSONObject?): TorrentTune {
            if (o == null) return TorrentTune()
            return TorrentTune(
                on = o.optBoolean("on", true), wifiOnly = o.optBoolean("wifiOnly", false),
                down = rate(o.optInt("down", 0)), up = rate(o.optInt("up", 0)),
                peers = o.optInt("peers", MAX_PEERS).coerceIn(40, MAX_PEERS),
                warm = o.optString("warm", "wifi").takeIf { it in setOf("wifi", "always", "never") } ?: "wifi",
                idleBytes = o.optLong("idleBytes", IDLE_DEFAULT).coerceIn(0L, 4L * 1024 * 1024 * 1024),
            )
        }
        /** من فعّل «التسخين على باقة الجوال» في المشغّل قبل هذه الصفحة يبقى مفعّلًا حتى يختار هنا. */
        fun read(context: Context): TorrentTune {
            val app = context.applicationContext
            val saved = runCatching { app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)?.let(::JSONObject) }.getOrNull()
            return first(saved, runCatching { app.getSharedPreferences(TorrentPrefetch.PREFS, Context.MODE_PRIVATE).getBoolean(TorrentPrefetch.WARM_ON_METERED, false) }.getOrDefault(false))
        }
        internal fun first(saved: JSONObject?, oldWarm: Boolean) = if (saved == null && oldWarm) TorrentTune(warm = "always") else from(saved)
        fun save(context: Context, o: JSONObject): TorrentTune = from(o).also {
            context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, it.json().toString()).apply()
        }
    }
}
