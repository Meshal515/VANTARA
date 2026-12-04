package com.vantara.anime.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** السهمان في المشغّل هما رسمة الهوية نفسها (seek.json «ب»)، كما اعتمدهما المالك: رأس الرجوع يسار، ورأس التقديم يمين. */
class SeekArrowsTest {
    private fun json(): String {
        var dir: File? = File("").absoluteFile
        while (dir != null && !File(dir, "docs/brand/icons/seek.json").exists()) dir = dir.parentFile
        return File(dir!!, "docs/brand/icons/seek.json").readText()
    }

    private fun d(variant: String, key: String): String {
        val block = json().substringAfter("\"$variant\":").substringAfter("{")
        return block.substringAfter("\"$key\": \"").substringBefore("\"")
    }

    @Test fun pathsAreTheBrandDrawing() {
        assertEquals(d("b", "back"), SeekArrows.REWIND)
        assertEquals(d("b", "fwd"), SeekArrows.FORWARD)
    }

    /** الرأس = أعلى نقاط الشكل (y أصغر). رأس الرجوع في النصف الأيسر من الشبكة، والتقديم في الأيمن. */
    @Test fun rewindHeadPointsLeftAndForwardHeadPointsRight() {
        fun headX(d: String) = SeekArrows.points(d).flatten().filter { it.second < 4f }.map { it.first }.average()
        assertTrue("رأس الرجوع يسار: ${headX(SeekArrows.REWIND)}", headX(SeekArrows.REWIND) < 12.0)
        assertTrue("رأس التقديم يمين: ${headX(SeekArrows.FORWARD)}", headX(SeekArrows.FORWARD) > 12.0)
        assertTrue(SeekArrows.points(SeekArrows.REWIND).flatten().size > 40)
    }
}
