package com.vantara.notify

import okhttp3.MediaType
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.Source
import okio.Timeout
import okio.buffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BoundedReadTest {
    /** رد لا يعلن طوله ولا ينتهي. */
    private class Endless : ResponseBody() {
        var served = 0L
        override fun contentType(): MediaType? = null
        override fun contentLength() = -1L
        private val data: BufferedSource = object : Source {
            override fun read(sink: Buffer, byteCount: Long): Long { sink.write(ByteArray(byteCount.toInt())); served += byteCount; return byteCount }
            override fun timeout() = Timeout.NONE
            override fun close() = Unit
        }.buffer()
        override fun source() = data
    }

    @Test fun anEndlessPictureStopsAtTheLimit() {
        val body = Endless()
        assertNull(PhoneNotifier.readBounded(body, 100_000))
        assertTrue(body.served < 200_000)
    }

    @Test fun aNormalPictureArrivesWhole() {
        val bytes = ByteArray(20_000) { it.toByte() }
        assertArrayEquals(bytes, PhoneNotifier.readBounded(ResponseBody.create(null, bytes), 100_000))
    }
}
