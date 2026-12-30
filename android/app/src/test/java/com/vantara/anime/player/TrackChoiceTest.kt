package com.vantara.anime.player

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** ما يختاره المشغّل من أصوات الملف هو ما رتّبه الشخص: الحالات نفسها التي تمر على نسخة الويب (track-choice.test.js). */
class TrackChoiceTest {
    private val names = mapOf(
        "ja" to (listOf("ja", "jpn", "jp") to listOf("japanese", "日本語", "اليابانية", "يابانية", "ياباني", "jpn")),
        "en" to (listOf("en", "eng") to listOf("english", "الإنجليزية", "eng")),
        "ru" to (listOf("ru", "rus") to listOf("russian", "русский", "rus")),
        "ko" to (listOf("ko", "kor", "kr") to listOf("korean", "한국어", "kor")),
        "ar" to (listOf("ar", "ara") to listOf("arabic", "العربية", "عربية", "عربي", "ara")),
    )
    private fun wish(id: String) = if (id == "file") PlayerTune.Wish("file", file = true) else names.getValue(id).let { PlayerTune.Wish(id, it.first, it.second) }
    private fun tracks(a: JSONArray) = (0 until a.length()).map { i -> a.getJSONObject(i).let { TrackChoice.Track(it.text("lang"), it.text("name"), it.optBoolean("isDefault")) } }
    private fun JSONObject.text(key: String) = if (isNull(key)) null else optString(key)

    @Test fun sameChoiceAsTheSettingsPreview() {
        val cases = JSONArray(File("../../apps/web/test-support/track-choice.json").readText())
        assertTrue(cases.length() > 15)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val order = c.getJSONArray("order").let { a -> (0 until a.length()).map { wish(a.getString(it)) } }
            val original = c.text("original")?.let { id -> wish(id).let { it.copy(names = it.names + listOf("original", "оригинал", "أصلي")) } }
            val pick = TrackChoice.audio(tracks(c.getJSONArray("tracks")), PlayerTune.Audio(order, original))!!
            assertEquals(c.getString("name"), c.getInt("id") to c.getString("why"), pick.index to pick.why.name.lowercase())
        }
    }

    private val file = listOf(TrackChoice.Track("ru", null, true), TrackChoice.Track("ja"), TrackChoice.Track("en"))

    @Test fun changingTheOrderChangesWhatPlays() {
        val tune = PlayerTune.parse("""{"work":"anime:21","section":"anime","audio":{"order":[{"id":"ja","codes":["ja","jpn"],"names":[]},{"id":"en","codes":["en"],"names":[]}],"ask":true},"subs":{"order":[],"when":"never"}}""")
        assertEquals(1, TrackChoice.audio(file, tune.audio)!!.index)
        assertEquals(2, TrackChoice.audio(file, tune.audioFirst(PlayerTune.Wish("en", listOf("en"))).audio)!!.index)
        assertEquals(0, TrackChoice.audio(file, tune.audioFirst(PlayerTune.Wish("ru", listOf("ru"))).audio)!!.index)
        // جواب «اسألني» يُقبل بعد لغاته لا قبلها
        assertEquals(1, TrackChoice.audio(file, tune.audioFirst(PlayerTune.Wish("ru", listOf("ru")), last = true).audio)!!.index)
    }

    @Test fun anOlderInterfaceKeepsTheOldBehaviour() {
        for (text in listOf(null, "", "{", "[]")) {
            val tune = PlayerTune.parse(text)
            assertEquals(TrackChoice.Pick(0, TrackChoice.Why.FILE), TrackChoice.audio(file, tune.audio))
            assertEquals(listOf("ar"), TrackChoice.autoSubtitles(file[1], tune.subs).map { it.id })
        }
    }

    @Test fun subtitlesFollowWhenTheyShouldShow() {
        val order = listOf(wish("ar"), wish("en"))
        val arabic = TrackChoice.Track("ara")
        assertEquals(order, TrackChoice.autoSubtitles(arabic, PlayerTune.Subs(order, "always")))
        assertEquals(emptyList<PlayerTune.Wish>(), TrackChoice.autoSubtitles(arabic, PlayerTune.Subs(order, "other")))
        assertEquals(order, TrackChoice.autoSubtitles(file[1], PlayerTune.Subs(order, "other")))
        assertEquals(emptyList<PlayerTune.Wish>(), TrackChoice.autoSubtitles(file[1], PlayerTune.Subs(order, "never")))
    }
}
