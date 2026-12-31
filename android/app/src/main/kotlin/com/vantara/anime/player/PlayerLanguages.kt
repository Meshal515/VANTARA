package com.vantara.anime.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi

/** لغات الشخص على Media3: قبل فتح الملف (فأول صوت يُسمع بلغته)، وبعد أن تُعرف مساراته لما لا وسم له. */
@OptIn(UnstableApi::class)
class PlayerLanguages(private val player: Player, var tune: PlayerTune) {
    class Item(val group: Tracks.Group, val index: Int) {
        val format: Format get() = group.getTrackFormat(index)
        val selected get() = group.isTrackSelected(index)
        val track get() = TrackChoice.Track(format.language, format.label, format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0)
    }

    private var audioFor: String? = null
    /** أطفأنا نحن الترجمة لأن الصوت بلغة لا يريد معها ترجمة: ترجع مع حلقة صوتها غيره. */
    private var textOff = false

    fun prefer() {
        fun codes(list: List<PlayerTune.Wish>) = list.mapNotNull { it.codes.firstOrNull() }.toTypedArray()
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguages(*codes(tune.audio.order.takeWhile { !it.file }))
            .setPreferredTextLanguages(*codes(TrackChoice.autoSubtitles(null, tune.subs)))
            // ترجمة جعلها صانع الملف افتراضية بلغة ليست في قائمة الشخص لا تظهر؛ وما هو في قائمته يُختار بلغته
            .setIgnoredTextSelectionFlags(C.SELECTION_FLAG_DEFAULT)
            .build()
    }

    private fun items(type: Int) = player.currentTracks.groups.filter { it.type == type }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { Item(g, it) } }
    fun audio(): List<Item> = items(C.TRACK_TYPE_AUDIO)
    /** ترجمات الفيديو نفسه، لا ملفات الإضافات. */
    fun text(): List<Item> = items(C.TRACK_TYPE_TEXT).filter { it.format.id?.startsWith("addon|") != true }

    fun select(item: Item, type: Int) {
        val next = player.trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(item.group.mediaTrackGroup, item.index))
        if (type == C.TRACK_TYPE_TEXT) { textOff = false; next.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false) }
        player.trackSelectionParameters = next.build()
    }

    /** مرة لكل فتح: يختار الصوت من القائمة. يرجع سبب الاختيار، أو null إن لم تُعرف المسارات أو سبق الاختيار. */
    fun chooseAudio(mediaId: String): TrackChoice.Why? {
        if (audioFor == mediaId) return null
        val list = audio().ifEmpty { return null }
        audioFor = mediaId
        val pick = TrackChoice.audio(list.map { it.track }, tune.audio) ?: return null
        list[pick.index].let { if (!it.selected) select(it, C.TRACK_TYPE_AUDIO) }
        return pick.why
    }

    fun wanted(): List<PlayerTune.Wish> = TrackChoice.autoSubtitles(audio().firstOrNull { it.selected }?.track, tune.subs)
    fun rank(wanted: List<PlayerTune.Wish>, track: TrackChoice.Track) = wanted.indexOfFirst { TrackChoice.speaks(track, it) }.let { if (it < 0) Int.MAX_VALUE else it }

    /** لا ترجمة مع هذا الصوت: ما اختاره Media3 وحده يُطفأ، ويرجع حين تلزم. */
    fun allowText(on: Boolean) {
        if (on != textOff) return
        textOff = !on
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !on).build()
    }

    companion object {
        /** لغة المسار كما تُحفظ في القائمة، أو null لمسار لا يقول لغته. */
        fun wishOf(tag: String?): PlayerTune.Wish? = TrackChoice.known(tag)?.let { code -> SubtitleLanguages.key(code).let { PlayerTune.Wish(it, listOf(it, code).distinct()) } }
    }
}
