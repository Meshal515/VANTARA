package com.vantara.anime.player

/** قواعد «الإعدادات › المشغّل» بلا أندرويد، حتى تُختبر وحدها. */

/** «تُتخطى وحدها»: مرة لكل مقطع. من رجع إليه بنفسه يريد أن يشاهده، فيبقى له الزر. */
internal class AutoSkip {
    private val done = HashSet<String>()
    fun reset() = done.clear()
    /** ما يُفعل بالمقطع الحالي: تخطٍّ الآن، أو زر، أو لا شيء. */
    enum class Act { SKIP, ASK, NONE }
    fun act(segment: IntroSkip.Segment, play: PlayerTune.Play): Act = when (if (segment.opening) play.intro else play.outro) {
        "off" -> Act.NONE
        "auto" -> if (done.add("${segment.opening}:${segment.interval.startMs}")) Act.SKIP else Act.ASK
        else -> Act.ASK
    }
}

/** مؤقت النوم: بالدقائق من الآن، أو نهاية الحلقة. */
internal class SleepTimer(private val now: () -> Long) {
    private var at = 0L
    var atEnd = false; private set
    var choice = "0"; private set
    fun set(value: String) {
        choice = value
        atEnd = value == "end"
        at = value.toIntOrNull()?.takeIf { it > 0 }?.let { now() + it * 60_000L } ?: 0L
    }
    val leftMinutes: Int? get() = if (at == 0L) null else ((at - now()).coerceAtLeast(0) / 60_000L).toInt() + 1
    /** true مرة واحدة: حان الوقت، والمؤقت انتهى. */
    fun due(): Boolean = (at != 0L && now() >= at).also { if (it) set("0") }
}

/** السقف على هذه الشبكة، أو null = بلا سقف. */
internal fun videoCap(play: PlayerTune.Play, metered: Boolean): Int? = (if (metered) play.capMobile else play.capWifi).takeIf { it > 0 }
