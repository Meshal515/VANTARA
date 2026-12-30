package com.vantara.anime.player

import java.io.File
import java.security.MessageDigest

/**
 * إطارات معاينة الشريط على القرص: حلقة فُتحت من قبل، أو أُعيد فتحها، أو بُدّل سيرفرها تُسحب فورًا بصورها بلا شبكة ولا فك فيديو
 * (المالك، 30 ديسمبر: «تيجي شاشة مصغرة… بطيئة، أبيها سريعة»). مجلد لكل حلقة، والملف اسمه موضعه. مخبأ صغير: الأقدم استعمالًا يُحذف.
 */
internal class PreviewShelf(private val root: File, private val maxBytes: Long = 48L * 1024 * 1024) {
    private fun dir(key: String): File =
        File(root, MessageDigest.getInstance("SHA-1").digest(key.toByteArray()).joinToString("") { "%02x".format(it) })

    /** مواضع ما حُفظ من هذه الحلقة، وتُحسب الآن أحدث ما استُعمل. */
    fun times(key: String): List<Long> {
        val d = dir(key)
        val found = d.list().orEmpty().mapNotNull { name -> name.removeSuffix(".jpg").takeIf { it != name }?.toLongOrNull() }.sorted()
        if (found.isNotEmpty()) d.setLastModified(System.currentTimeMillis())
        return found
    }

    fun read(key: String, atMs: Long): ByteArray? = File(dir(key), "$atMs.jpg").takeIf { it.isFile }?.let { f -> runCatching { f.readBytes() }.getOrNull() }

    /** كتابة كاملة أو لا شيء: إغلاق التطبيق في منتصفها لا يترك صورة مقطوعة. */
    fun put(key: String, atMs: Long, jpeg: ByteArray) {
        val d = dir(key)
        if (!d.isDirectory && !d.mkdirs()) return
        val next = File(d, "$atMs.part")
        runCatching { next.writeBytes(jpeg); if (!next.renameTo(File(d, "$atMs.jpg"))) next.delete() }.onFailure { next.delete() }
    }

    /** تُستدعى مرة لكل حلقة: ما زاد عن الحد يذهب بحلقاته كاملة، والأقدم أولًا. الحلقة المفتوحة لا تُمس. */
    fun trim(keep: String) {
        val mine = dir(keep).name
        val shows = root.listFiles { f -> f.isDirectory }.orEmpty().map { d -> d to (d.listFiles().orEmpty().sumOf { it.length() }) }
        var total = shows.sumOf { it.second }
        for ((d, bytes) in shows.filter { it.first.name != mine }.sortedBy { it.first.lastModified() }) {
            if (total <= maxBytes) return
            if (d.deleteRecursively()) total -= bytes
        }
    }

    companion object {
        /**
         * الحلقة نفسها من أي سيرفر بالمدة نفسها تقريبًا: نسخة بمقدمة أطول أو ملخص زائد مدتها غير هذه، فلا تأخذ صورها في غير مواضعها.
         */
        fun key(section: String, workId: String, season: Int?, episode: String, durationMs: Long): String? =
            if (workId.isBlank() || durationMs <= 0) null else "$section|$workId|${season ?: 0}|$episode|${durationMs / 4_000}"
    }
}
