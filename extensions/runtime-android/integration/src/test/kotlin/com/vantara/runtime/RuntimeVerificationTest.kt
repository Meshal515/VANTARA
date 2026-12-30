package com.vantara.runtime

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RuntimeVerificationTest {
    private val granted = RuntimeNetworkPolicy.sourceOrigins("any", "https://site.example")

    @Test fun theSessionTheUserTookIsAcceptedForASourceWithTheRealGrant() {
        assertTrue(RuntimeVerification.accepts(granted, "https://site.example", "https://site.example"))
        assertTrue(RuntimeVerification.accepts(granted, "https://site.example", "https://www.site.example"))
        assertTrue(RuntimeVerification.accepts(setOf("https://site.example"), "https://site.example", "https://site.example"))
    }

    @Test fun aSessionOfAnotherSiteOrOutsideTheGrantIsNot() {
        assertFalse(RuntimeVerification.accepts(granted, "https://site.example", "https://other.example"))
        assertFalse(RuntimeVerification.accepts(setOf("https://site.example"), "https://site.example", "https://www.site.example"))
        assertFalse(RuntimeVerification.accepts(granted, "https://site.example", "http://site.example"))
    }
}
