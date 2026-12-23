package com.vantara.verification

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VerificationStaleResultTest {
    @Test fun onlyAResultOfAnotherSessionIsStale() {
        assertTrue(VerificationPlugin.isStaleResult("new", "old"))
        assertFalse(VerificationPlugin.isStaleResult("new", "new"))
        assertFalse(VerificationPlugin.isStaleResult("new", null))
        assertFalse(VerificationPlugin.isStaleResult("new", ""))
    }
}
