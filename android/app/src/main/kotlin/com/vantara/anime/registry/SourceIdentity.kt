package com.vantara.anime.registry

/**
 * أي مصدر في الحزمة الجديدة هو المصدر الأساسي المحفوظ. سجل قديم بلا رقم مصدر يُطابَق بلا لبس أو لا يُطابَق:
 * لا يُنقل معرّف المكتبة إلى موقع آخر بصمت.
 */
internal object SourceIdentity {
    data class Published(val id: String, val name: String, val lang: String, val baseUrl: String)

    fun match(old: UserAnimeExtension, sources: List<Published>): Published? {
        sources.firstOrNull { it.id == old.primarySourceId }?.let { return it }
        if (old.sourceName != null) {
            val same = sources.filter { it.name == old.sourceName && it.baseUrl == old.baseUrl }
            (same.singleOrNull() ?: same.singleOrNull { it.lang == old.sourceLang })?.let { return it }
        }
        sources.singleOrNull { it.baseUrl == old.baseUrl && it.lang == old.sourceLang }?.let { return it }
        // مصدر وحيد انتقل موقعه: هو نفسه إن بقي اسمه، لا لأنه الوحيد في الحزمة
        return sources.singleOrNull()?.takeIf { old.sourceName == null || it.name == old.sourceName }
    }
}
