package com.vantara.downloads

/** قرارات خدمة التنزيل بلا أندرويد، فتُختبر على JVM. */
internal object DownloadRules {
    /** النظام أو الشبكة أوقفته لا المستخدم: يرجع إلى الطابور ويكمل وحده. */
    const val REQUEUE = "requeue"

    /**
     * «Wi-Fi فقط» والجهاز انتقل إلى شبكة محدودة: الجاري يتوقف الآن لا الجديد وحده. وبلا شبكة لحظة التبديل لا يُوقَف
     * شيء: النقل يعيد المحاولة وحده.
     */
    fun mustYield(wifiOnly: Boolean, connected: Boolean, metered: Boolean): Boolean = wifiOnly && connected && metered

    /** حالة ما توقف. الفيديو المكتمل يبقى جاهزًا حتى لو أُوقف جلب ترجماته. */
    fun stoppedState(job: DownloadJob, reason: String): String = when {
        job.state == "ready" && job.verified -> "ready"
        reason == REQUEUE -> "queued"
        else -> "paused"
    }

    /** جلسة المصدر (الكوكيز) للحساب الذي أضاف التنزيل وحده. تنزيل من نسخة قديمة بلا حساب مسجّل يبقى كما كان. */
    fun mayUseSession(jobScope: String, activeScope: String): Boolean = jobScope.isEmpty() || jobScope == activeScope
}
