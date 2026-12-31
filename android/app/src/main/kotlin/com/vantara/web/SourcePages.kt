package com.vantara.web

import android.content.Context
import android.os.Build
import android.util.AttributeSet
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import com.vantara.verification.VantaraProfiles

/**
 * صفحة متصفح تفتحها إضافة من كودها («new WebView(context)»، تحقق موقع أو رمز قراءة).
 *
 * أندرويد يعطي كل صفحات التطبيق التي في ملف متصفح واحد **خيطًا واحدًا**. فصفحة الإضافة كانت تعمل على خيط واجهة فانتارا نفسه: تحقق
 * Cloudflare في موقع مصدر يحبس كل زر في التطبيق ثواني (مقطع المالك، 31 ديسمبر 2026: السهم 14 ثانية بلا رد، وقيس على المحاكي 21 ثانية من
 * 30). هنا تنتقل إلى ملف المصادر، فتأخذ عملية وخيطًا لها، وكوكيزها هي نفسها كوكيز طلبات المصادر.
 *
 * كود الإضافة لا يعرف هذا الصنف: [PageRedirect] يبدّل اسم الصنف في نسختها على الجهاز.
 */
open class SourcePage : WebView {
    constructor(context: Context) : super(context)
    constructor(context: Context, attrs: AttributeSet?) : super(context, attrs)
    constructor(context: Context, attrs: AttributeSet?, defStyleAttr: Int) : super(context, attrs, defStyleAttr)

    init {
        SourcePages.isolate(this)
    }
}

object SourcePages {
    /** قبل أي استعمال للصفحة. متصفح لا يدعم الملفات (قبل 2024): تبقى كما كانت، فالقراءة أهم. */
    @JvmOverloads
    fun isolate(view: WebView, profile: String = VantaraProfiles.tachiyomiProfileName()) {
        if (!VantaraProfiles.multiProfileSupported()) return
        runCatching { WebViewCompat.setProfile(view, profile) }
            .onFailure { Log.w("SourcePages", "page stays on the interface thread: ${it.javaClass.simpleName}") }
        calm(view)
    }

    /** صفحة لا يراها أحد لا تسبق الواجهة على المعالج. */
    fun calm(view: WebView) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) runCatching { view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_BOUND, false) }
    }

    /** «CookieManager.getInstance()» في كود الإضافة: كوكيز صفحاتها وطلباتها، لا كوكيز الواجهة. */
    @JvmStatic
    fun cookies(): CookieManager =
        runCatching { VantaraProfiles.tachiyomiCookieManager() }.getOrElse { CookieManager.getInstance() }
}
