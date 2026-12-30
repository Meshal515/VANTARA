package com.vantara.addons.torrent

import java.util.concurrent.Executor

/**
 * آخر قيمة معروفة لشيء تكلفته انتظار: [get] لا يحبس من يسأل أبدًا. يعيد ما عنده فورًا، وإن مضى على آخر عيّنة [everyMs]
 * يطلب واحدة على [executor] (واحدة في كل لحظة). مفتاح جديد يبدأ من لا شيء، ولا تصل إليه عيّنة المفتاح السابق.
 */
internal class LatestSample<K : Any, V : Any>(
    private val executor: Executor,
    private val everyMs: Long,
    private val now: () -> Long,
    private val load: (K) -> V?,
) {
    private class Slot<K, V>(val key: K) {
        @Volatile var value: V? = null
        var askedAt = Long.MIN_VALUE
        var loading = false
    }

    private var slot: Slot<K, V>? = null

    fun get(key: K): V? {
        val current: Slot<K, V>
        synchronized(this) {
            current = slot?.takeIf { it.key == key } ?: Slot<K, V>(key).also { slot = it }
            val at = now()
            if (current.loading || (current.askedAt != Long.MIN_VALUE && at - current.askedAt < everyMs)) return current.value
            current.loading = true
            current.askedAt = at
        }
        runCatching {
            executor.execute {
                val fresh = runCatching { load(key) }
                synchronized(this) {
                    fresh.onSuccess { current.value = it }
                    current.loading = false
                }
            }
        }.onFailure { synchronized(this) { current.loading = false } }
        return current.value
    }
}
