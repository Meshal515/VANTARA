package com.vantara.usage

import kotlinx.serialization.Serializable

@Serializable data class WatchedRange(val from: Long, val to: Long)

/** Union of actually traversed media, separate from foreground elapsed time. */
class WatchedRanges(initial: List<WatchedRange> = emptyList()) {
    private var ranges: List<WatchedRange> = merge(initial.filter { it.from >= 0 && it.to > it.from })
    private var lastPosition: Long? = null
    private var lastPlaying = false

    fun sample(position: Long, playing: Boolean) {
        val pos = position.coerceAtLeast(0L)
        val previous = lastPosition
        if (lastPlaying && previous != null && pos > previous) add(previous, pos)
        lastPosition = pos
        lastPlaying = playing
    }

    /** Media3 supplies both sides of a seek: close the old span, skip the jump. */
    fun seek(oldPosition: Long, newPosition: Long, playing: Boolean) {
        sample(oldPosition.coerceAtLeast(0L), false)
        lastPosition = newPosition.coerceAtLeast(0L)
        lastPlaying = playing
    }

    /** Official intro/outro skip (AniSkip / official skip button): union interval without double-counting. */
    fun creditOfficialSkip(from: Long, to: Long) {
        val start = from.coerceAtLeast(0L)
        if (to > start) add(start, to)
    }

    private fun add(from: Long, to: Long) {
        ranges = merge(ranges + WatchedRange(from, to))
    }

    private fun merge(list: List<WatchedRange>): List<WatchedRange> {
        val sorted = list.sortedBy { it.from }
        val merged = mutableListOf<WatchedRange>()
        for (r in sorted) {
            val last = merged.lastOrNull()
            if (last != null && r.from <= last.to) merged[merged.lastIndex] = last.copy(to = maxOf(last.to, r.to))
            else merged += r
        }
        return merged
    }
    fun snapshot(): List<WatchedRange> = ranges.toList()
    fun ratio(duration: Long): Double = if (duration <= 0) 0.0 else
        (ranges.sumOf { (minOf(it.to, duration) - it.from).coerceAtLeast(0) }.toDouble() / duration).coerceIn(0.0, 1.0)
    fun isCompleted(duration: Long): Boolean = ratio(duration) >= COMPLETION_THRESHOLD

    companion object {
        const val COMPLETION_THRESHOLD = 0.80
    }
}
