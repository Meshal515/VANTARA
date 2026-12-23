package com.vantara.addons.torrent

/**
 * ما يبقى من مشاهدة تورنت لفتحه القادم: المشاركون الذين نزّلنا منهم، والبايت الذي كان العرض عنده. منطق صافٍ بلا أندرويد؛
 * الحفظ والقراءة في TorrentEngine.State.
 */
internal object TorrentMemory {
    const val SAVE_EVERY_MS = 20_000L
    const val MAX_FILE_BYTES = 64L * 1024
    private const val MAX_PEERS = 60
    private const val MiB = 1024L * 1024

    data class Peer(val ip: String, val port: Int, val bytesPerSecond: Int)
    data class Point(val byte: Long, val bytesPerSecond: Long)

    /** الأسرع أولًا؛ null إن لم يبق مشارك صالح، فلا تُستبدل قائمة سابقة بفراغ. */
    fun encodePeers(peers: List<Peer>): String? = peers.asSequence()
        .filter { it.ip.isNotBlank() && it.ip.none(Char::isWhitespace) && it.port in 1..65535 }
        .sortedByDescending { it.bytesPerSecond }.distinctBy { it.ip to it.port }.take(MAX_PEERS)
        .joinToString("\n") { "${it.ip} ${it.port}" }.ifEmpty { null }

    fun decodePeers(text: String?): List<Pair<String, Int>> = text.orEmpty().lineSequence().mapNotNull { line ->
        val parts = line.trim().split(' ')
        val port = parts.getOrNull(1)?.toIntOrNull()
        if (parts.size == 2 && parts[0].isNotEmpty() && port != null && port in 1..65535) parts[0] to port else null
    }.take(MAX_PEERS).toList()

    /**
     * من وقت إلى بايت. المشغّل يقرأ قبل العرض بدقيقة أو أكثر، ونسبة الوقت من الحجم تخطئ مع معدل البت المتغيّر. لكن حين تنتهي
     * ذاكرته عند الوقت ب وقد قرأ حتى البايت ق، فبايت الوقت ب هو ق: نحفظ الأزواج، والعرض يصل إليها لاحقًا.
     */
    class Track {
        private val samples = ArrayDeque<Pair<Long, Long>>()
        fun clear() = samples.clear()
        fun sample(bufferedMs: Long, readByte: Long) {
            if (bufferedMs < 0 || readByte <= 0) return
            // قفزة للخلف (أو إعادة قراءة الفهرس): الأزواج القديمة من مسار آخر
            val last = samples.lastOrNull()
            if (last != null && (bufferedMs < last.first || readByte < last.second)) samples.clear()
            else if (last != null && bufferedMs == last.first) samples.removeLast()
            samples.addLast(bufferedMs to readByte)
            while (samples.size > MAX_SAMPLES) samples.removeFirst()
        }
        /** null ما لم يصل العرض إلى زوج محفوظ: لا تخمين. */
        fun byteAt(positionMs: Long): Long? {
            val at = samples.indexOfLast { it.first <= positionMs }
            if (at < 0) return null
            val (time, byte) = samples[at]
            val (nextTime, nextByte) = samples.getOrNull(at + 1) ?: return byte
            return byte + (nextByte - byte) * (positionMs - time) / (nextTime - time)
        }
        private companion object { const val MAX_SAMPLES = 400 }
    }

    /** لا يُحفظ أول نصف دقيقة (الرأس مسخَّن أصلًا) ولا آخر 5% (الحلقة انتهت). */
    fun point(byte: Long?, positionMs: Long, durationMs: Long, size: Long): Point? {
        if (byte == null || durationMs <= 0 || byte !in 1 until size) return null
        if (positionMs < 30_000 || positionMs > durationMs * 95 / 100) return null
        return Point(byte, maxOf(1L, size * 1000 / durationMs))
    }

    fun encodeResume(fileIndex: Int, point: Point) = "$fileIndex ${point.byte} ${point.bytesPerSecond}"
    fun decodeResume(text: String?, fileIndex: Int): Point? {
        val parts = text.orEmpty().trim().split(' ')
        if (parts.size != 3 || parts[0].toIntOrNull() != fileIndex) return null
        val byte = parts[1].toLongOrNull() ?: return null
        val rate = parts[2].toLongOrNull() ?: return null
        return if (byte > 0 && rate > 0) Point(byte, rate) else null
    }

    /** قطعة الموضع أولًا ثم ما بعدها (6 ث) ثم ما قبلها (12 ث: القفز يرجع إلى إطار مفتاحي سابق). */
    fun resumePieces(point: Point, file: TorrentFile, pieceLength: Int): List<Int> {
        if (pieceLength <= 0 || point.byte !in 1 until file.size) return emptyList()
        fun piece(byte: Long) = ((file.offset + byte.coerceIn(0, file.size - 1)) / pieceLength).toInt()
        val at = piece(point.byte)
        val from = piece(point.byte - (point.bytesPerSecond * 12).coerceIn(2 * MiB, 24 * MiB))
        val to = piece(point.byte + (point.bytesPerSecond * 6).coerceIn(4 * MiB, 16 * MiB))
        return (at..to).toList() + (at - 1 downTo from)
    }
}
