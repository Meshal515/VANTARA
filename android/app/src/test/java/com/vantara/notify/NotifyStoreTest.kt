package com.vantara.notify

import android.content.SharedPreferences
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotifyStoreTest {
    private class Prefs : SharedPreferences, SharedPreferences.Editor {
        val map = mutableMapOf<String, Any?>()
        override fun getAll(): MutableMap<String, *> = map
        override fun getString(k: String?, d: String?) = map[k] as String? ?: d
        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(k: String?, d: MutableSet<String>?) = map[k] as MutableSet<String>? ?: d
        override fun getInt(k: String?, d: Int) = map[k] as Int? ?: d
        override fun getLong(k: String?, d: Long) = map[k] as Long? ?: d
        override fun getFloat(k: String?, d: Float) = map[k] as Float? ?: d
        override fun getBoolean(k: String?, d: Boolean) = map[k] as Boolean? ?: d
        override fun contains(k: String?) = map.containsKey(k)
        override fun edit(): SharedPreferences.Editor = this
        override fun registerOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        private fun set(k: String?, v: Any?): SharedPreferences.Editor { map[k!!] = v; return this }
        override fun putString(k: String?, v: String?) = set(k, v)
        override fun putStringSet(k: String?, v: MutableSet<String>?) = set(k, v)
        override fun putInt(k: String?, v: Int) = set(k, v)
        override fun putLong(k: String?, v: Long) = set(k, v)
        override fun putFloat(k: String?, v: Float) = set(k, v)
        override fun putBoolean(k: String?, v: Boolean) = set(k, v)
        override fun remove(k: String?): SharedPreferences.Editor { map.remove(k); return this }
        override fun clear(): SharedPreferences.Editor { map.clear(); return this }
        override fun commit() = true
        override fun apply() = Unit
    }

    @Test fun aLateRejectionOfThePreviousAccountKeepsTheCurrentOne() {
        val store = NotifyStore(Prefs())
        store.endpoint = "https://b.test"; store.token = "vn_b"
        assertFalse(store.clearIf("https://a.test", "vn_a"))
        assertFalse(store.clearIf("https://b.test", "vn_a"))
        assertEquals("vn_b", store.token)
        assertTrue(store.clearIf("https://b.test", "vn_b"))
        assertNull(store.token)
    }
}
