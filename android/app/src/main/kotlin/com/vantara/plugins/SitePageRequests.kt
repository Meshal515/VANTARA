package com.vantara.plugins

import com.vantara.verification.VerificationCoordinator
import com.vantara.verification.VerificationLedger
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * مصدر ينتظر المستخدم في صفحة موقعه: يُسجَّل باسمه وموقعه ليظهر زر «تحقق» في مكانه. لا يفتح شيئًا بنفسه.
 * تحقق متصفح سجّله معترض الشبكة من قبل يُنسب للمصدر؛ وما طلبته الإضافة نفسها («Open in WebView») يُسجَّل هنا بعنوان
 * موقعها وهوية طلباتها، لأن الجلسة تُقبل بالهوية التي أخذتها.
 */
object SitePageRequests {
    fun report(failure: Throwable, sourceId: String, sourceName: String, site: String?, userAgent: String): String? {
        val url = site?.toHttpUrlOrNull() ?: return null
        if (generateSequence(failure) { it.cause }.take(6).any { ExtensionFailure.asksForSitePage(it.message) })
            VerificationCoordinator.require(url, userAgent, VerificationLedger.SITE_SESSION, sourceName, sourceId)
        else VerificationCoordinator.annotate(url.host, sourceId, sourceName)
        return url.host
    }
}
