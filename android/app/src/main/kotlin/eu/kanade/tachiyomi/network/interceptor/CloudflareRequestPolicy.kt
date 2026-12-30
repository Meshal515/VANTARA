package eu.kanade.tachiyomi.network.interceptor

import okhttp3.HttpUrl

internal enum class CloudflareRequestKind { HUMAN_CHALLENGE, IMAGE_FINGERPRINT, NONE }

/** Explicit mitigation outranks status and Server; a WAF denial alone is not a human challenge. */
internal fun classifyCloudflareRequest(
    status: Int,
    server: String?,
    mitigated: String?,
    isImage: Boolean,
): CloudflareRequestKind {
    if (mitigated?.trim().equals("challenge", ignoreCase = true)) return CloudflareRequestKind.HUMAN_CHALLENGE
    val fromCloudflare = server?.trim().let {
        it.equals("cloudflare", ignoreCase = true) || it.equals("cloudflare-nginx", ignoreCase = true)
    }
    return if (isImage && status in listOf(403, 503) && fromCloudflare) CloudflareRequestKind.IMAGE_FINGERPRINT else CloudflareRequestKind.NONE
}

/**
 * تحدٍّ يطلب إنسانًا: هل يُجرَّب الحل الصامت؟ لا لصورة (غلاف أو صفحة: تُطلب بالعشرات، وWebView مخفي لكل واحدة
 * يجمّد السكرول)، ولا لمضيف فشل حله الصامت قبل أقل من SILENT_RETRY_MS.
 */
internal fun silentSolveAllowed(isImage: Boolean, lastFailedAt: Long?, now: Long): Boolean =
    !isImage && (lastFailedAt == null || now - lastFailedAt >= SILENT_RETRY_MS)

internal const val SILENT_RETRY_MS = 10 * 60_000L

internal enum class HumanChallengeStep { RETRY_WITH_CLEARANCE, SILENT_SOLVE, NEEDS_HUMAN }

/**
 * أول ما يُجرَّب أمام تحدٍّ يطلب إنسانًا (حلقة «تحتاج تحقق» بعد النجاح، بلاغ المالك 22 نوفمبر): كوكي المضيف (تحقق ناجح)
 * أولًا دائمًا، ولو فشل حل صامت قبل التحقق بأقل من SILENT_RETRY_MS. كان الرفض بمهلة الحل الصامت يسبقه فيُطلب التحقق
 * مرة ثانية وثالثة عشر دقائق.
 */
internal fun humanChallengeFirstStep(hasClearance: Boolean, isImage: Boolean, lastFailedAt: Long?, now: Long): HumanChallengeStep = when {
    hasClearance -> HumanChallengeStep.RETRY_WITH_CLEARANCE
    silentSolveAllowed(isImage, lastFailedAt, now) -> HumanChallengeStep.SILENT_SOLVE
    else -> HumanChallengeStep.NEEDS_HUMAN
}

/** Why the hidden page stopped. */
internal enum class SolveOutcome { SOLVED, NOT_A_CHALLENGE, INTERACTIVE, RENDERER_GONE, ISOLATION_FAILED, CANCELLED, TIMEOUT }

internal enum class UnsolvedChallenge { ASK_USER, REJECTED, TRANSIENT }

/**
 * ما يُقال بعد أن طلب الموقع التحقق صراحة (cf-mitigated: challenge) ولم يمرّ المتصفح المخفي. كانت المهلة تُبلَّغ «تعذّر الاتصال»
 * بلا زر، وكذلك تحدٍّ على مسار واحد (البحث) والصفحة الرئيسية مفتوحة، فلا يعرف المستخدم أن الموقع ينتظره.
 * [userPassedAt]: أكمله المستخدم للتو والموقع ما زال يرفض التطبيق نفسه، فزر آخر لا ينفع.
 */
internal fun unsolvedChallenge(outcome: SolveOutcome, userPassedAt: Long?, now: Long): UnsolvedChallenge = when (outcome) {
    SolveOutcome.CANCELLED, SolveOutcome.RENDERER_GONE, SolveOutcome.ISOLATION_FAILED -> UnsolvedChallenge.TRANSIENT
    else -> if (userPassedAt != null && now - userPassedAt < SILENT_RETRY_MS) UnsolvedChallenge.REJECTED else UnsolvedChallenge.ASK_USER
}

/** Optional app-owned event sink. Shared probe code never launches an Activity. */
object SourceVerificationRequests {
    @Volatile var reporter: ((HttpUrl, String) -> Unit)? = null
    fun require(url: HttpUrl, userAgent: String) { reporter?.invoke(url, userAgent) }
}
