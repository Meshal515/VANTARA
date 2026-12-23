package com.vantara.anime.player.together

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TogetherCloseTest {
    @Test fun `every final code of the server ends the room, a network drop reconnects`() {
        assertEquals(listOf("replaced", "full", "gone", "uninvited", "kicked", "revoked"), listOf(4001, 4003, 4004, 4005, 4006, 4007).map(::closeReason))
        assertNull(closeReason(1006))
        assertNull(closeReason(503))
    }
}
