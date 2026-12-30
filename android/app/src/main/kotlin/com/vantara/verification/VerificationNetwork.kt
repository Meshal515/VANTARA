package com.vantara.verification

import android.content.Context
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import com.vantara.anime.net.AnimeDns
import com.vantara.anime.net.SniFragmentingSocketFactory
import java.net.UnknownHostException
import java.util.concurrent.Executor
import okhttp3.OkHttpClient

/**
 * شبكة صفحة التحقق. الافتراضي شبكة النظام كما كانت دائمًا؛ محرك المصادر وحده يصل موقعًا يحجبه مزوّد الإنترنت (DNS مشفّر
 * وتجزئة ClientHello)، فكان المصدر يعمل وصفحة تحققه لا تُفتح. قبل أن تصل الصفحة الموقع مرة واحدة: الفشل يعيدها عبر مسار
 * المحرك (VerificationTunnel). وإن فشل المسار أيضًا والاسم معروف فالموقع محجوب على هذه الشبكة، ويُقال ذلك.
 */
internal enum class VerificationRoute {
    ENGINE_ROUTE, BLOCKED, FAILED;
    companion object {
        fun afterFailure(landed: Boolean, viaEngine: Boolean, engineRouteSupported: Boolean, nameResolvesInEngine: Boolean): VerificationRoute = when {
            landed -> FAILED
            !viaEngine && engineRouteSupported && nameResolvesInEngine -> ENGINE_ROUTE
            nameResolvesInEngine -> BLOCKED
            else -> FAILED
        }
    }
}

/**
 * One verification page's network: the system's, until the page could not reach the site on it. All calls that resolve
 * names run off the main thread. The proxy rule reaches every WebView of the process while the page is open; it carries
 * public addresses on 443 unchanged and Chromium keeps local addresses out of it.
 */
internal class VerificationNetwork(private val context: Context) : AutoCloseable {
    @Volatile private var tunnel: VerificationTunnel? = null
    @Volatile private var closed = false

    val viaEngine: Boolean get() = tunnel != null

    fun reaches(host: String): Boolean = tunnel?.let { it.publicAddress(host) != null } ?: VerificationPolicy.publicDns(host)

    /** What to do after the page failed to show [host]; prepares the engine's path when it is the answer. */
    fun next(host: String, landed: Boolean): VerificationRoute {
        val route = tunnel ?: runCatching { VerificationTunnel(AnimeDns({ true })::lookup) }.getOrNull()
        val supported = runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE) }.getOrDefault(false)
        val answer = VerificationRoute.afterFailure(landed, viaEngine, supported, route?.publicAddress(host) != null)
        if (answer == VerificationRoute.ENGINE_ROUTE && !closed) tunnel = route?.start()
        else if (route !== tunnel) route?.close()
        return answer
    }

    /** Main thread. [ready] runs once pages loaded from now on take the engine's path. */
    fun apply(executor: Executor, ready: () -> Unit): Boolean = runCatching {
        ProxyController.getInstance().setProxyOverride(
            ProxyConfig.Builder().addProxyRule("127.0.0.1:${checkNotNull(tunnel).port}").build(), executor, ready)
    }.isSuccess

    fun client(builder: OkHttpClient.Builder): OkHttpClient.Builder = tunnel?.let { route ->
        builder.dns { host -> listOf(route.publicAddress(host) ?: throw UnknownHostException(host)) }.socketFactory(SniFragmentingSocketFactory())
    } ?: builder

    override fun close() {
        closed = true
        val route = tunnel ?: return
        tunnel = null
        runCatching { ProxyController.getInstance().clearProxyOverride(context.mainExecutor) {} }
        // Closing sockets is network work: never on the main thread.
        Thread({ route.close() }, "verification-route-close").start()
    }
}
