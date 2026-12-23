package com.vantara.anime.bridge

import kotlinx.coroutines.Job
import java.util.concurrent.ConcurrentHashMap

/** بحث واحد حي لكل معرّف. بحث استُبدل أو أُلغي لا يرسل نتائجه ولا نهايته باسم البحث الذي حل محله. */
internal class StreamSearches {
    private val live = ConcurrentHashMap<String, Job>()

    fun begin(id: String, job: Job) { live.put(id, job)?.cancel() }

    fun owns(id: String, job: Job?): Boolean = job != null && live[id] === job

    /** `true` لصاحب المعرّف وحده: هو من يعلن النهاية. */
    fun finish(id: String, job: Job?): Boolean = job != null && live.remove(id, job)

    fun cancel(id: String) { live.remove(id)?.cancel() }
}
