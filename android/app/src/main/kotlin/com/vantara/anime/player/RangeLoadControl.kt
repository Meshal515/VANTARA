package com.vantara.anime.player

import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.upstream.DefaultAllocator

/**
 * مخزن المشاهدة نفسه ([PlaybackBuffering]) وعليه حدّ يُرفع: «اللحظة» تنزّل مداها وحده وهي بطاقة، وحين تكبر إلى المشغّل
 * يُرفع الحد فيكمل المشغّل نفسه بمخزنه الكامل، بلا مشغّل ثانٍ ولا تحميل ثانٍ.
 */
@UnstableApi
internal class RangeLoadControl(bytes: Int, backMs: Int) : DefaultLoadControl(
    DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
    50_000, 120_000, 1_500, 3_000, bytes, false, backMs, true,
) {
    /** أقصى ما يُنزَّل قدّام الموضع (ميكروثانية)؛ null = مخزن المشاهدة. */
    @Volatile var limitUs: Long? = null

    override fun shouldContinueLoading(parameters: LoadControl.Parameters): Boolean {
        val limit = limitUs
        if (limit != null && parameters.bufferedDurationUs >= limit) return false
        return super.shouldContinueLoading(parameters)
    }

    /** المدى قصير وموقوف: يكفيه ربع ثانية ليبدأ، والباقي ينزل وهو يعمل. */
    override fun shouldStartPlayback(parameters: LoadControl.Parameters): Boolean =
        super.shouldStartPlayback(parameters) || (limitUs != null && !parameters.rebuffering && parameters.bufferedDurationUs >= 250_000L)
}
