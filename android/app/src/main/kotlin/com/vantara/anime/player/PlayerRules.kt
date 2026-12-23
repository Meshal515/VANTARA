package com.vantara.anime.player

/** قواعد صغيرة من PlayerActivity بلا أندرويد، حتى تُختبر وحدها. */

/**
 * مسار الترجمة في Media3 عُطّل من أجل ترجمة نعرضها نحن (إضافة أو ملف مرفق)، لا لأن المستخدم أطفأها: يعود مع انتهاء
 * ترجمتنا. كان يعود للملف المرفق وحده، فبعد ترجمة إضافة تختفي الترجمة المدمجة من كل حلقة وسيرفر بعدها في الجلسة.
 */
internal class TextTrackHold {
    private var held = false
    fun hold() { held = true }
    /** true: عطّلناه نحن فيُعاد الآن. */
    fun release(): Boolean = held.also { held = false }
}

/** اختيار الترجمة رقم يزيد: تحميل بدأ قبل اختيار أحدث لا يفرض نفسه فوقه. */
internal class SubtitlePick {
    private var number = 0
    fun changed() { number++ }
    fun ticket(): Int = number
    fun current(ticket: Int): Boolean = ticket == number
}

/** عدّاد «الحلقة التالية خلال…»: يقف والتطبيق في الخلفية، ويكمل من حيث وقف حين يرجع صاحبه. */
internal class NextCountdown(seconds: Int) {
    var left = seconds; private set
    /** true: حان الانتقال. */
    fun tick(watching: Boolean): Boolean {
        if (!watching) return false
        if (left <= 0) return true
        left--
        return false
    }
}

/** وقت المشاهدة: يعمل أو يخزّن وهو مطلوب التشغيل. الإيقاف المؤقت ليس مشاهدة. */
internal fun countsAsWatching(visible: Boolean, started: Boolean, playWhenReady: Boolean, readyOrBuffering: Boolean): Boolean =
    visible && started && playWhenReady && readyOrBuffering

internal object PlayerRules {
    /**
     * مفتاح ما شوهد من الحلقة. السينما والأنمي أرقامهما من مصدرين وقد تتساوى فيختلط عملان؛ مفتاح الأنمي كما كان
     * فلا يضيع المحفوظ.
     */
    fun coverageKey(user: String, section: String, workId: String, episode: Float): String =
        if (section == "anime") "coverage:$user:$workId:$episode" else "coverage:$user:$section:$workId:$episode"
}
