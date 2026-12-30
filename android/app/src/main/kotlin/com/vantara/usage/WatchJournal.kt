package com.vantara.usage

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** آخر موضع مشاهدة لحلقة واحدة كما بلّغه المشغّل. [animeId] مفتاح العمل كما فتحته الواجهة (وفي السينما يحمل الموسم). */
@Serializable
data class WatchPoint(
    val userId: String,
    val section: String,
    val animeId: String,
    val title: String,
    val poster: String? = null,
    val episode: Float,
    val positionMs: Long,
    val durationMs: Long,
    val watchedRatio: Double,
    val at: Long,
) {
    /** نقطة أحدث للحلقة نفسها معرّفها آخر، فإقرار القديمة لا يمحوها. */
    val id: String get() = "$section|$animeId|$episode|$at"
}

/**
 * سجل المشاهدة يصل الواجهة أحداثًا حيّة ([com.vantara.anime.player.PlaybackEvents]) وتحفظه هي. لكن محرك رسم الـWebView قد يموت
 * والمشغّل فوقه (MainActivity.keepRendererAlive)، أو يُزال نشاطها، فما شوهد بعدها كان يضيع كله. هنا آخر موضع لكل حلقة على
 * القرص باسم صاحبه، يبقى حتى تقرّه الواجهة ([ack]). ليس مصدر حقيقة ثانيًا: الواجهة تأخذ منه ما هو أحدث مما عندها فقط.
 */
class WatchJournal(private val file: File) {
    private val json = Json { ignoreUnknownKeys = true }
    private var points: List<WatchPoint> = load()

    private fun load(): List<WatchPoint> = try {
        if (file.isFile) json.decodeFromString(file.readText()) else emptyList()
    } catch (_: IllegalArgumentException) { emptyList() }

    private fun save(next: List<WatchPoint>) {
        file.parentFile?.mkdirs()
        val temp = File(file.path + ".tmp")
        temp.writeText(json.encodeToString(next))
        Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        points = next
    }

    @Synchronized fun put(point: WatchPoint) {
        if (point.userId.isBlank() || point.animeId.isBlank() || point.positionMs <= 0 || point.durationMs <= 0) return
        val others = points.filterNot { it.userId == point.userId && it.section == point.section && it.animeId == point.animeId && it.episode == point.episode }
        save((others + point).takeLast(MAX))
    }

    @Synchronized fun pending(userId: String): List<WatchPoint> = points.filter { it.userId == userId }

    @Synchronized fun ack(userId: String, ids: Set<String>) {
        val next = points.filterNot { it.userId == userId && it.id in ids }
        if (next.size != points.size) save(next)
    }

    private companion object { const val MAX = 200 }
}
