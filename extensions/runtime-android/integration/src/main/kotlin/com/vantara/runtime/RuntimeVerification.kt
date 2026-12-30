package com.vantara.runtime

import com.vantara.verification.VerificationPolicy

/** Which site session a CloudStream source may take from the page the user completed. */
internal object RuntimeVerification {
    /**
     * [answered] is the origin whose request the site refused, [landed] where the page ended. The session belongs to
     * that one site and to a source allowed to reach it. A source's grant is the public internet
     * ([RuntimeNetworkPolicy.PUBLIC_INTERNET]) or a list of origins; comparing only with the list refused every check
     * the user had passed.
     */
    fun accepts(allowedOrigins: Set<String>, answered: String, landed: String): Boolean {
        val from = VerificationPolicy.endpoint("$answered/") ?: return false
        val to = VerificationPolicy.endpoint("$landed/") ?: return false
        return (RuntimeNetworkPolicy.PUBLIC_INTERNET in allowedOrigins || landed in allowedOrigins) && VerificationPolicy.sameSite(from, to)
    }
}
