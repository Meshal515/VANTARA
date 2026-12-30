package com.vantara.plugins.translation

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** حبر اللحظة النادرة: من شكل الحرف، يُقرأ، ولا يغيّر حرفًا، ولا يخرج من ورقه، وهو هو كل مرة. */
class InkPressTest {
    private val w = 700; private val h = 460; private val em = 90.0
    /** سطران من «حروف»: أعمدة على خط كتابة، وتحت الثاني نقطة صغيرة منفصلة. */
    private val mask = FloatArray(w * h).also { m ->
        fun box(x0: Int, y0: Int, x1: Int, y1: Int) { for (y in y0 until y1) for (x in x0 until x1) m[y * w + x] = 1f }
        for (base in listOf(170, 320)) { for (k in 0 until 6) box(120 + k * 80, base - 60, 146 + k * 80, base); box(120, base - 22, 560, base) }
        box(300, 344, 312, 356)
    }
    private fun recipe(k: String?, amt: Double = 0.6, edge: String = "clean") = Recipe.from(JSONObject().put("ink", JSONArray(listOf("#a30d14"))).put("edge", edge).put("fx", JSONArray(if (k == null) emptyList<Any>() else listOf(JSONObject().put("k", k).put("amt", amt)))))!!
    private fun press(r: Recipe, seed: Int = 7, field: BooleanArray? = null) = InkPress(w, h, mask, em, doubleArrayOf(170.0, 320.0), seed, field).press(r, 0xa30d14, 0xa30d14, false, 0xffffff, doubleArrayOf(120.0, 110.0, 560.0, 330.0))
    private fun alpha(argb: IntArray, x: Int, y: Int) = argb[y * w + x] ushr 24

    @Test fun `every effect keeps the letters and the same text always presses the same ink`() {
        for (r in listOf("drip", "splatter", "crack", "frost", "flame", "lightning", "smoke").map { recipe(it) } + listOf(recipe(null, edge = "worn"))) for (seed in 1..12) {
            val name = "${r.edge} ${r.fx.map { it.k }} $seed"; val a = press(r, seed); assertNotNull(name, a); assertTrue(name, a!!.kept >= InkPress.KEEP); assertTrue(name, a.spill <= InkPress.SPILL)
            if (seed == 1) assertArrayEquals(name, a.argb, press(r, seed)!!.argb)
        }
    }
    @Test fun `blood starts at the letter runs down only and never from a dot`() {
        for (seed in 1..20) { val a = press(recipe("drip"), seed)!!.argb
            for (y in 0 until h) for (x in 0 until w) if (mask[y * w + x] == 0f && alpha(a, x, y) > 60) assertTrue("seed $seed above $x,$y", y > 160)
            // تحت النقطة نظيف: نقطة تسيل تصير فاصلة
            for (y in 358 until 400) for (x in 296..316) assertTrue("seed $seed dot $x,$y", alpha(a, x, y) < 60 || (y downTo 330).all { alpha(a, x, it) > 0 } && x !in 300..311) }
    }
    @Test fun `blood of a line stops before the letters under it`() {
        for (seed in 1..20) { val a = press(recipe("drip", 1.0), seed)!!.argb; for (x in 0 until w) { var y = 175; while (y < 320 && mask[y * w + x] == 0f && alpha(a, x, y) > 60) y++
            assertTrue("seed $seed x $x reached $y", (y until minOf(320, y + 9)).none { mask[it * w + x] > 0f } || y == 175) } }
    }
    @Test fun `blood is two or three threads and the long one falls from the struck word`() {
        for (seed in 1..20) { val a = InkPress(w, h, mask, em, doubleArrayOf(170.0, 320.0), seed, null, listOf(doubleArrayOf(400.0, 560.0, 320.0))).press(recipe("drip", 0.5), 0xa30d14, 0xa30d14, false, 0xffffff, doubleArrayOf(120.0, 110.0, 560.0, 330.0))!!.argb
            fun threads(y: Int): List<Int> { val out = ArrayList<Int>(); var x = 1; while (x < w) { if (mask[y * w + x] == 0f && alpha(a, x, y) > 120 && !(alpha(a, x - 1, y) > 120)) out.add(x); x++ }; return out }
            assertTrue("seed $seed ${threads(178)} ${threads(328)}", threads(178).size + threads(328).size in 1..3)
            val low = threads(320 + 60); assertTrue("seed $seed $low", low.size == 1 && low[0] in 390..565) }
    }
    @Test fun `ink stays on the bubble paper`() {
        val field = BooleanArray(w * h) { val x = it % w; val y = it / w; x in 100..580 && y in 90..380 }
        for (k in listOf("drip", "splatter", "flame", "lightning", "smoke", "frost")) for (seed in 1..6) { val a = press(recipe(k, 1.0), seed, field)?.argb ?: continue
            for (i in a.indices) if (!field[i]) assertEquals("$k $seed", 0, a[i] ushr 24) }
    }
    @Test fun `an effect louder than the letters is dropped`() {
        // حروف نحيلة: البرق حولها أكثر منها، فيسقط الأثر ويبقى النص
        val thin = FloatArray(w * h); for (k in 0 until 6) for (y in 110 until 170) for (x in 0 until 2) thin[y * w + 120 + k * 80 + x] = 1f
        assertNull(InkPress(w, h, thin, em, doubleArrayOf(170.0), 3).press(recipe("lightning", 1.0), 0x111111, 0x111111, false, 0xffffff, doubleArrayOf(120.0, 110.0, 560.0, 170.0)))
    }
    @Test fun `recipe is data`() {
        assertNull(Recipe.from(null)); assertNull(Recipe.from(JSONObject().put("why", "x"))); assertNull(Recipe.from(JSONObject().put("ink", "red").put("fx", "drip")))
        val r = Recipe.from(JSONObject("""{"ink":["#c1121f","url(x)"],"edge":"laser","fx":[{"k":"confetti"},{"k":"drip","amt":9}],"lean":400,"grow":[0,9]}"""))!!
        assertEquals(listOf(0xc1121f), r.ink); assertEquals("clean", r.edge); assertEquals(listOf("drip"), r.fx.map { it.k }); assertEquals(1.0, r.fx[0].amt, 0.0); assertEquals(12.0, r.lean, 0.0); assertEquals(1.5, r.grow!![1], 0.0)
    }
}
