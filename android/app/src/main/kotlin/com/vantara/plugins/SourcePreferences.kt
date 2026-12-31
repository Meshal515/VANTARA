package com.vantara.plugins

import android.content.Context
import android.os.Looper
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.Preference
import androidx.preference.PreferenceGroup
import androidx.preference.PreferenceManager
import androidx.preference.PreferenceScreen
import androidx.preference.TwoStatePreference
import org.json.JSONArray
import org.json.JSONObject

/**
 * شاشة إعدادات الإضافة نفسها (ConfigurableSource في كيوشي، وConfigurableAnimeSource في أنيومي): تُبنى كما كتبها صاحبها، وتُقرأ
 * قائمةً يرسمها التطبيق بلغته. التعديل يمر من الإضافة (قد ترفضه) ويُحفظ في ملفها `source_<id>` كما تتوقعه.
 *
 * كلمة مرور أو رمز لا تخرج قيمته: يُقال إنه مكتوب فقط.
 */
object SourcePreferences {
    private val SECRET = Regex("pass|token|secret|cookie|api.?key|كلمة|رمز|سر", RegexOption.IGNORE_CASE)

    @Suppress("RestrictedApi")
    private fun screen(context: Context, sourceId: String, setup: (PreferenceScreen) -> Unit): PreferenceScreen {
        check(Looper.myLooper() == Looper.getMainLooper()) { "SOURCE_PREFERENCES_THREAD" }
        val manager = PreferenceManager(context).apply { sharedPreferencesName = "source_$sourceId" }
        return manager.createPreferenceScreen(context).also(setup)
    }

    fun read(context: Context, sourceId: String, setup: (PreferenceScreen) -> Unit): JSONArray = JSONArray().also { list(screen(context, sourceId, setup), null, it) }

    /** يكتب قيمة واحدة. `false`: الإضافة رفضتها، أو ليست مما تعرضه. */
    fun write(context: Context, sourceId: String, key: String, value: Any?, setup: (PreferenceScreen) -> Unit): Boolean {
        val item = screen(context, sourceId, setup).findPreference<Preference>(key) ?: return false
        if (!item.isEnabled) return false
        return when (item) {
            is TwoStatePreference -> (value as? Boolean)?.takeIf { item.callChangeListener(it) }?.let { item.isChecked = it; true } ?: false
            is MultiSelectListPreference -> {
                val picked = (value as? JSONArray)?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: return false
                val known = item.entryValues.orEmpty().map { it.toString() }.toSet()
                if (!known.containsAll(picked) || !item.callChangeListener(picked)) false else { item.values = picked; true }
            }
            is ListPreference -> (value as? String)?.takeIf { v -> item.entryValues.orEmpty().any { it.toString() == v } && item.callChangeListener(v) }?.let { item.value = it; true } ?: false
            is EditTextPreference -> (value as? String)?.takeIf { it.length <= 4000 && item.callChangeListener(it) }?.let { item.text = it; true } ?: false
            else -> false
        }
    }

    private fun list(group: PreferenceGroup, title: String?, out: JSONArray) {
        for (i in 0 until group.preferenceCount) {
            val p = group.getPreference(i)
            if (!p.isVisible) continue
            if (p is PreferenceGroup) { list(p, p.title?.toString() ?: title, out); continue }
            out.put(describe(p, title) ?: continue)
        }
    }

    private fun describe(p: Preference, group: String?): JSONObject? {
        val name = p.title?.toString()?.trim().orEmpty()
        val out = JSONObject().put("key", p.key ?: "").put("title", name).put("group", group ?: JSONObject.NULL).put("enabled", p.isEnabled)
        fun options(entries: Array<CharSequence>?, values: Array<CharSequence>?) = JSONArray().also { a ->
            values.orEmpty().forEachIndexed { i, v -> a.put(JSONObject().put("id", v.toString()).put("name", entries?.getOrNull(i)?.toString()?.trim()?.ifEmpty { null } ?: v.toString())) }
        }
        when (p) {
            is TwoStatePreference -> out.put("type", "toggle").put("value", p.isChecked)
            is MultiSelectListPreference -> out.put("type", "many").put("options", options(p.entries, p.entryValues)).put("value", JSONArray(p.values.orEmpty().toList()))
            is ListPreference -> out.put("type", "choice").put("options", options(p.entries, p.entryValues)).put("value", p.value ?: JSONObject.NULL)
            is EditTextPreference -> {
                val secret = SECRET.containsMatchIn("${p.key} $name")
                out.put("type", "text").put("secret", secret).put("filled", !p.text.isNullOrEmpty()).put("value", if (secret) "" else p.text.orEmpty())
            }
            else -> return if (name.isEmpty() && p.summary.isNullOrBlank()) null else out.put("type", "note").put("note", p.summary?.toString().orEmpty())
        }
        if (p.key.isNullOrEmpty()) return null
        // «%s» في الملخص قيمة القائمة نفسها: تظهر بجانب اسمها
        val note = runCatching { p.summary?.toString() }.getOrNull().orEmpty().trim()
        return out.put("note", if (p is ListPreference || out.optBoolean("secret")) "" else note)
    }
}
