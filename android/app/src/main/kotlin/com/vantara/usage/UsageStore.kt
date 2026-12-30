package com.vantara.usage

import android.content.Context
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

object UsageStore {
    @Volatile private var journal: UsageJournal? = null
    fun get(context: Context): UsageJournal = journal ?: synchronized(this) {
        journal ?: UsageJournal(File(context.applicationContext.filesDir, "follow-time.json")).also { journal = it }
    }

    @Volatile private var watched: WatchJournal? = null
    fun watch(context: Context): WatchJournal = watched ?: synchronized(this) {
        watched ?: WatchJournal(File(context.applicationContext.filesDir, "watch-points.json")).also { watched = it }
    }

    /** خيط السجل الواحد للقارئ والمشغّل معًا: الكتابة تنتهي بـfsync فلا تكون على الخيط الرئيسي، والقراءة بعدها بالترتيب. */
    val io: ExecutorService by lazy { Executors.newSingleThreadExecutor { r -> Thread(r, "vantara-follow-time").apply { isDaemon = true } } }
    @Volatile private var shared: UsageWriter? = null
    fun writer(context: Context): UsageWriter = shared ?: synchronized(this) {
        val app = context.applicationContext
        shared ?: UsageWriter({ owner, ms, at -> get(app).credit(owner, ms, at) }, io).also { shared = it }
    }
}
