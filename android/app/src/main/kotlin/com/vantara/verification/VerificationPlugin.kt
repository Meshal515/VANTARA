package com.vantara.verification

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "Verification")
class VerificationPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private var foreground = false
    private var active: VerificationPending? = null
    private var activeScopeSnapshot: ScopeSnapshot? = null
    private val retained = linkedMapOf<String, Pair<String, JSObject>>()

    private val reportChallenge: (okhttp3.HttpUrl, String) -> Unit = { url, userAgent ->
        VerificationCoordinator.require(url, userAgent)
        Unit
    }
    private val onScopeChanged: (String, String) -> Unit = { _, _ ->
        main.post {
            active = null
            activeScopeSnapshot = null
            retained.clear()
            VerificationCoordinator.resetForAccountSwitch()
        }
    }

    override fun load() {
        VantaraProfiles.hydrate(context)
        VantaraProfiles.onScopeChanged(onScopeChanged)
        eu.kanade.tachiyomi.network.interceptor.SourceVerificationRequests.reporter = reportChallenge
        VerificationCoordinator.attach(this) { item, state, reason ->
            val scope = VantaraProfiles.currentScopeSnapshot()
            // حدث من حساب سابق انتظر دوره على خيط الواجهة لا يُعرض للحساب الجديد
            main.post { if (VantaraProfiles.isScopeCurrent(scope)) emit(item, state, reason) }
        }
        VerificationCoordinator.pending().forEach { emit(it, it.state, null) }
    }
    override fun handleOnResume() { foreground = true }
    override fun handleOnPause() { foreground = false }
    override fun handleOnDestroy() {
        VantaraProfiles.removeScopeListener(onScopeChanged)
        if (eu.kanade.tachiyomi.network.interceptor.SourceVerificationRequests.reporter === reportChallenge)
            eu.kanade.tachiyomi.network.interceptor.SourceVerificationRequests.reporter = null
        VerificationCoordinator.detach(this)
    }

    private fun json(item: VerificationPending, state: String = item.state, reason: String? = null): JSObject = JSObject()
        .put("host", item.host).put("origin", item.origin).put("sourceName", item.sourceName)
        .put("sourceId", item.sourceId).put("kind", item.kind).put("token", item.token).put("state", state)
        .apply { if (reason != null) put("reason", reason) }

    private fun emit(item: VerificationPending, state: String, reason: String?) {
        val data = json(item, state, reason)
        val event = if (state == "required") "required" else "state"
        retained.remove(if (state == "required") "state:${item.host}" else "required:${item.host}")
        if (hasListeners(event)) notifyListeners(event, data)
        else {
            // Capacitor's default retained event list is unbounded. Keep only
            // the latest event per host, and at most sixteen host/event pairs.
            retained["$event:${item.host}"] = event to data
            while (retained.size > 16) retained.remove(retained.keys.first())
        }
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    override fun addListener(call: PluginCall) { main.post {
        super.addListener(call)
        val event = call.getString("eventName")
        retained.filterValues { it.first == event }.toMap().forEach { (key, value) ->
            retained.remove(key)
            notifyListeners(value.first, value.second)
        }
    } }

    @PluginMethod fun pending(call: PluginCall) {
        val list = JSArray()
        VerificationCoordinator.pending().forEach { list.put(json(it)) }
        call.resolve(JSObject().put("pending", list))
    }

    /** Called only by the visible verification button; never by interceptors. */
    @PluginMethod fun begin(call: PluginCall) { main.post {
        val host = call.getString("host") ?: return@post call.reject("المضيف مطلوب")
        if (!foreground || activity == null || activity.isFinishing || activity.isDestroyed) return@post call.reject("افتح التحقق من الشاشة الحالية")
        val scopeSnapshot = VantaraProfiles.currentScopeSnapshot()
        val item = VerificationCoordinator.begin(host) ?: return@post call.reject("التحقق غير متاح أو توجد جلسة مفتوحة")
        active = item
        activeScopeSnapshot = scopeSnapshot
        call.data.put(SESSION_TOKEN, item.token)
        try {
            startActivityForResult(call, Intent(context, VerificationActivity::class.java)
                .putExtra("host", item.host).putExtra("origin", item.origin).putExtra("url", item.url)
                .putExtra("userAgent", item.userAgent).putExtra("sourceName", item.sourceName)
                .putExtra("kind", item.kind)
                .putExtra("token", item.token)
                .putExtra("accountScope", scopeSnapshot.scope)
                .putExtra("scopeEpoch", scopeSnapshot.epoch), "verified")
        } catch (_: Exception) {
            active = null
            activeScopeSnapshot = null
            VerificationCoordinator.finish(item.host, item.token, "failed", "launch_failed")
            call.resolve(json(item, "failed", "launch_failed"))
        }
    } }

    @ActivityCallback private fun verified(call: PluginCall?, result: ActivityResult) { main.post {
        val item = active ?: VerificationCoordinator.pending().firstOrNull { it.state == "active" }
        val startedSnapshot = activeScopeSnapshot
        // نتيجة شاشة قديمة (بُدّل الحساب ثم فُتح تحقق جديد): لا تُنهي الجلسة الحالية
        if (item != null && isStaleResult(item.token, result.data?.getStringExtra("token") ?: call?.data?.optString(SESSION_TOKEN))) {
            call?.resolve(JSObject().put("state", "cancelled").put("reason", "superseded"))
            return@post
        }
        active = null
        activeScopeSnapshot = null
        if (item == null) { call?.resolve(JSObject().put("state", "cancelled")); return@post }
        if (startedSnapshot != null && !VantaraProfiles.isScopeCurrent(startedSnapshot)) {
            VerificationCoordinator.finish(item.host, item.token, "cancelled", "account_switched")
            call?.resolve(json(item, "cancelled", "account_switched"))
            return@post
        }
        if (VerificationCoordinator.pending().none { it.host == item.host && it.token == item.token && it.state == "active" }) {
            call?.resolve(json(item, "expired", "timeout")); return@post
        }
        val data = result.data
        val matches = data?.getStringExtra("host") == item.host && data?.getStringExtra("token") == item.token
        val state = if (matches) data?.getStringExtra("state") else "cancelled"
        val clearance = if (matches && state == "verified" && result.resultCode == Activity.RESULT_OK)
            data?.getStringExtra("clearance")?.let { VerificationPolicy.clearance("cf_clearance=$it") } else null
        val engineVerified = matches && state == "verified" && result.resultCode == Activity.RESULT_OK &&
            data?.getBooleanExtra("engineVerified", false) == true
        val verifiedOk = clearance != null || engineVerified
        fun finish(state: String, reason: String?) {
            VerificationCoordinator.finish(item.host, item.token, state, reason)
            call?.resolve(json(item, state, reason))
        }
        if (!verifiedOk) {
            finish(if (state == "cancelled") "cancelled" else "failed", if (matches) data?.getStringExtra("reason") else "interrupted")
        } else if (startedSnapshot != null && !VantaraProfiles.isScopeCurrent(startedSnapshot)) {
            finish("cancelled", "account_switched")
        } else {
            // النجاح يُقبل إما بصدور cf_clearance جديد أو بثبوت نجاح الطلب الأصلي عبر محرك HTTP بنفس ملف الحساب والكوكيز.
            // Single-process MULTI_PROFILE: VerificationActivity already persisted the authentic
            // site cookies (with original Domain, Expires, SameSite, HttpOnly) into the shared
            // account-scoped Chromium profile. Zero manual copying or Max-Age fabrication.
            try {
                VantaraProfiles.tachiyomiCookieManager().flush()
            } catch (_: ProfileIsolationException) {
                finish("failed", "isolation_failed")
                return@post
            } catch (_: RuntimeException) {
                finish("failed", "cookie_store_unavailable")
                return@post
            }
            if (startedSnapshot != null && !VantaraProfiles.isScopeCurrent(startedSnapshot)) {
                finish("cancelled", "account_switched")
                return@post
            }
            // تصفير قاطع الدائرة ومهل التبريد السلبية للمضيف فور نجاح التحقق الفعلي (Section 12)
            eu.kanade.tachiyomi.network.interceptor.HostCircuitBreaker.shared.resetHost(item.host)
            eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor.clearCooldown(item.host)
            eu.kanade.tachiyomi.network.interceptor.BrowserVerificationInterceptor.clearHost(item.host)
            com.vantara.anime.net.AnimeHostRouter.verified(item.host)
            finish("verified", null)
        }
    } }

    @PluginMethod fun setAccountScope(call: PluginCall) {
        val scope = call.getString("scope")
        val snapshot = VantaraProfiles.setActiveAccountScope(scope, context)
        call.resolve(JSObject().put("scope", snapshot.scope).put("epoch", snapshot.epoch))
    }

    @PluginMethod fun setPinGrant(call: PluginCall) {
        val scope = call.getString("scope") ?: VantaraProfiles.activeAccountScope()
        val grant = call.getString("grant")
        val ttlMs = call.getLong("ttlMs") ?: PinGrantVault.DEFAULT_TTL_MS
        val expectedEpoch = if (call.data.has("epoch") && !call.data.isNull("epoch")) {
            call.getLong("epoch")
        } else {
            null
        }
        val ok = applyPinGrantUpdate(scope, grant, ttlMs, expectedEpoch)
        call.resolve(JSObject().put("ok", ok).put("epoch", VantaraProfiles.currentScopeEpoch()))
    }

    @PluginMethod fun getPinGrant(call: PluginCall) {
        val scope = call.getString("scope") ?: VantaraProfiles.activeAccountScope()
        val grant = PinGrantVault.get(scope)
        call.resolve(JSObject().put("grant", grant).put("epoch", VantaraProfiles.currentScopeEpoch()))
    }

    @PluginMethod fun revokePinGrant(call: PluginCall) {
        val scope = call.getString("scope")
        val expectedEpoch = if (call.data.has("epoch") && !call.data.isNull("epoch")) {
            call.getLong("epoch")
        } else {
            null
        }
        if (scope.isNullOrBlank()) PinGrantVault.revokeAll() else PinGrantVault.revoke(scope, expectedEpoch)
        call.resolve(JSObject().put("ok", true))
    }

    companion object {
        private const val SESSION_TOKEN = "sessionToken"

        /** `null`/فارغ = النظام لم يقل لأي جلسة النتيجة: تُعامل كنتيجة الجلسة الحالية كما كانت. */
        internal fun isStaleResult(activeToken: String, resultToken: String?): Boolean =
            !resultToken.isNullOrEmpty() && resultToken != activeToken

        internal fun applyPinGrantUpdate(
            scope: String,
            grant: String?,
            ttlMs: Long = PinGrantVault.DEFAULT_TTL_MS,
            expectedEpoch: Long? = null,
        ): Boolean {
            return if (grant.isNullOrBlank()) {
                PinGrantVault.revoke(scope, expectedEpoch)
                true
            } else {
                PinGrantVault.put(scope, grant, ttlMs, expectedEpoch)
            }
        }
    }
}
