package com.vantara.anime.player

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * ما ضبطه الشخص، كما ترسله الواجهة مع كل تشغيل (`lib/tune/player.js`). لغاته برموزها وأسمائها جاهزة، فلا جدول لغات هنا.
 * إصدار واجهة أقدم لا يرسله: القيم هنا سلوك المشغّل قبله (الترجمة العربية، والصوت كما في الملف).
 */
@Serializable
data class PlayerTune(
    /** مرجع العمل كله (`anime:21`)، أو null حين لا عمل يُحفظ له اختيار. */
    val work: String? = null,
    val section: String = "anime",
    val audio: Audio = Audio(),
    val subs: Subs = Subs(),
) {
    @Serializable data class Wish(val id: String = "", val codes: List<String> = emptyList(), val names: List<String> = emptyList(), val file: Boolean = false)
    @Serializable data class Audio(val order: List<Wish> = listOf(Wish(file = true)), val original: Wish? = null, val ask: Boolean = false)
    @Serializable data class Subs(val order: List<Wish> = listOf(Wish("ar", listOf("ar", "ara"), listOf("arabic", "العربية", "عربية", "عربي"))), val `when`: String = "always")

    /** اختيار من المشغّل يسري على ما بقي من الجلسة أيضًا: الحلقة التالية بلغته. */
    fun audioFirst(wish: Wish, last: Boolean = false): PlayerTune {
        val rest = audio.order.filter { it.id != wish.id }
        return copy(audio = audio.copy(order = if (last) rest.filter { !it.file } + wish else listOf(wish) + rest))
    }
    fun subsFirst(wish: Wish) = copy(subs = Subs(listOf(wish) + subs.order.filter { it.id != wish.id }, "always"))
    fun withoutSubs() = copy(subs = subs.copy(`when` = "never"))

    companion object {
        private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
        fun parse(text: String?): PlayerTune = text?.let { runCatching { json.decodeFromString(serializer(), it) }.getOrNull() } ?: PlayerTune()
    }
}

/**
 * أي مسار يعمل: أول ما في الملف من قائمة الشخص. نسخة `apps/web/lib/track-choice.js`، وحالات
 * `apps/web/test-support/track-choice.json` تمر على النسختين.
 */
object TrackChoice {
    data class Track(val lang: String? = null, val name: String? = null, val isDefault: Boolean = false)
    enum class Why { ORDER, FILE, ORIGINAL, UNKNOWN, OUTSIDE }
    data class Pick(val index: Int, val why: Why)

    private val SIDE = Regex("comment|комментар|コメンタリー|تعليق صوتي|تعليق المخرج|descripti|described|audio desc|وصف صوتي|karaoke|instrumental", RegexOption.IGNORE_CASE)
    private val WORDS = Regex("""[^\p{L}\p{M}\p{N}]+""")
    private val INSIDE = Regex("""[\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]""")
    private val CODE = Regex("^[a-z]{2,3}$")
    private val SAYS_NOTHING = setOf("und", "unk", "mis", "mul", "zxx")

    /** رمز لغة صريح، أو null لوسم فارغ أو يقول «لا أعرف» أو نص حر («عربي»). */
    fun known(tag: String?): String? = tag.orEmpty().trim().lowercase().split('-', '_').first().takeIf { CODE.matches(it) && it !in SAYS_NOTHING }

    /** المسار بهذه اللغة؟ الوسم يحسم، والاسم لمسار بلا وسم. */
    fun speaks(track: Track, want: PlayerTune.Wish): Boolean {
        known(track.lang)?.let { return it in want.codes }
        val text = "${track.lang.orEmpty()} ${track.name.orEmpty()}".lowercase()
        val words = text.split(WORDS)
        return want.names.any { it in words || (INSIDE.containsMatchIn(it) && text.contains(it)) }
    }

    fun audio(tracks: List<Track>, wish: PlayerTune.Audio): Pick? {
        if (tracks.isEmpty()) return null
        val all = tracks.withIndex().toList()
        val pool = all.filterNot { SIDE.containsMatchIn(it.value.name.orEmpty()) }.ifEmpty { all }
        fun first(list: List<IndexedValue<Track>>) = (list.firstOrNull { it.value.isDefault } ?: list.first()).index
        for (want in wish.order) {
            if (want.file) return Pick(first(pool), Why.FILE)
            val hits = pool.filter { speaks(it.value, want) }
            if (hits.isNotEmpty()) return Pick(first(hits), Why.ORDER)
        }
        wish.original?.let { own -> pool.filter { speaks(it.value, own) }.takeIf { it.isNotEmpty() }?.let { return Pick(first(it), Why.ORIGINAL) } }
        val silent = pool.filter { known(it.value.lang) == null }
        return if (silent.isNotEmpty()) Pick(first(silent), Why.UNKNOWN) else Pick(first(pool), Why.OUTSIDE)
    }

    /** لغات الترجمة التي تظهر وحدها مع هذا الصوت، بالترتيب. فارغة = لا تظهر وحدها. */
    fun autoSubtitles(audio: Track?, wish: PlayerTune.Subs): List<PlayerTune.Wish> = when (wish.`when`) {
        "never" -> emptyList()
        "other" -> if (audio != null && wish.order.any { speaks(audio, it) }) emptyList() else wish.order
        else -> wish.order
    }
}
