package com.vantara.addons

import com.vantara.plugins.CoverShrink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.InetAddress
import java.net.UnknownHostException

class Phase3NativeHardeningTest {

    @Test
    fun `BE-17 publicAddresses blocks IPv4-mapped IPv6 and NAT64 private addresses`() {
        val ipv4MappedLoopback = InetAddress.getByAddress(
            byteArrayOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 127, 0, 0, 1),
        )
        val nat64Private = InetAddress.getByAddress(
            byteArrayOf(0, 0x64, -1, 0x9b.toByte(), 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1),
        )
        val publicV4 = InetAddress.getByAddress(byteArrayOf(93, 184.toByte(), 216.toByte(), 34))

        assertThrows(UnknownHostException::class.java) {
            RemoteAddonClient.publicAddresses(listOf(ipv4MappedLoopback))
        }
        assertThrows(UnknownHostException::class.java) {
            RemoteAddonClient.publicAddresses(listOf(nat64Private))
        }
        assertEquals(listOf(publicV4), RemoteAddonClient.publicAddresses(listOf(publicV4)))
    }

    @Test
    fun `BE-20 CoverShrink skips oversized GIF8 payloads without flattening`() {
        val gif = ByteArray(CoverShrink.LIMIT_BYTES + 1024)
        gif[0] = 'G'.code.toByte()
        gif[1] = 'I'.code.toByte()
        gif[2] = 'F'.code.toByte()
        gif[3] = '8'.code.toByte()
        gif[4] = '9'.code.toByte()
        gif[5] = 'a'.code.toByte()
        assertNull(CoverShrink.shrink(gif))
    }
}
