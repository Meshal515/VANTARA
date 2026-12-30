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

    /**
     * انقطاع أثناء النقل يُعاد في الخدمة نفسها، لا بالواجهة وحدها: والتطبيق مغلق (تنزيل موسم ليلًا) كان انقطاع ثوانٍ يُسقط
     * الحلقة «فاشلة» حتى يُفتح التطبيق. المهلة التالية بالمللي ثانية، أو null حين تُستنفد فيُعلن الفشل. غير الشبكة (رابط
     * منتهٍ، مساحة، ملف مرفوض) لا يُصلحه الانتظار.
     */
    fun retryDelayMs(code: String, attempt: Int): Long? =
        if (code != "NETWORK") null else longArrayOf(5_000, 20_000, 60_000, 180_000, 300_000).getOrNull(attempt - 1)

    /** جلسة المصدر (الكوكيز) للحساب الذي أضاف التنزيل وحده. تنزيل من نسخة قديمة بلا حساب مسجّل يبقى كما كان. */
    fun mayUseSession(jobScope: String, activeScope: String): Boolean = jobScope.isEmpty() || jobScope == activeScope
}

/** محاولات كل تنزيل منذ آخر تقدّم فعلي: بايتات جديدة بعد الانقطاع تعيد المهلات من أولها، وعطل ثابت يستنفدها. */
internal class DownloadRetries {
    private class Entry(var attempt: Int, var bytes: Long)
    private val entries = HashMap<String, Entry>()

    /** انقطع [id] عند [bytes]: مهلة إعادته، أو null فيُعلن فشله. */
    @Synchronized fun next(id: String, code: String, bytes: Long): Long? {
        val entry = entries.getOrPut(id) { Entry(0, bytes) }
        if (bytes > entry.bytes) { entry.attempt = 0; entry.bytes = bytes }
        entry.attempt++
        return DownloadRules.retryDelayMs(code, entry.attempt).also { if (it == null) entries.remove(id) }
    }

    @Synchronized fun forget(id: String) { entries.remove(id) }
}
