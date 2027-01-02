package com.vantara.plugins.translation

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** الصورة النهائية تنضّد كما نضّدت الطبقة السريعة: الأسطر والأحجام والمواضع نفسها، من الحالات التي ثبّتها اختبار الويب. */
class TypesetterParityTest {
    private val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "apps/web/lib/lettering.js").exists() }
    private val manifest = JSONObject(File(root, "android/app/src/main/assets/fonts/translation-v2/manifest.json").readText())
    private val faces = FontCatalog.readFaces(manifest.getJSONObject("faces"))
    private val packs = FontCatalog.readPacks(manifest.getJSONObject("packs"))
    private val setter = Typesetter(faces, packs, manifest.getString("fallback")) { word, face ->
        val w = word.sumOf { c -> if (c == 'ـ') faces[face]!!.tatweel else if (c in '\u064b'..'\u0652' || c == '\u0670') 0.0 else 0.28 + (c.code % 7) * 0.05 }
        fun has(set: String) = word.any { it in set }
        if (word == "\u00a0") Typesetter.Extent(w, 0.0, 0.0) else Typesetter.Extent(w, if (word.any { it in '\u064b'..'\u0652' || it == '\u0670' }) 1.25 else if (has("أإآؤئ")) 0.95 else if (has("ابتثدذرزسشصضطظعغفقكلمنهويىةء")) 0.72 else 0.4, if (has("جحخعغيرزنسشصضقلم")) 0.48 else 0.1) }

    @Test fun `one bubble never mixes two font families`() {
        val families = manifest.getJSONObject("faces").let { all -> all.keys().asSequence().associateWith { all.getJSONObject(it).getString("from") } }
        val area = TextArea(540f, 600f, 440, 4, IntArray(80) { 250 })
        for (pack in packs.keys) for (mood in listOf(null, "calm", "tender", "playful", "broken", "angry", "rage", "vow", "menace", "shout", "scream", "whisper", "inhuman", "system", "epic", "lord", "memory", "fear", "blood", "page", "screen")) for (kind in listOf("speech", "thought")) for (role in listOf("speech", "thought", "narration", "shout", "whisper", "sign")) for (weight in listOf(500, 700, 900)) {
            val style = BubbleStyle(role, 42f, 0x111111, null, null, 0f, 0f, weight, 0xffffff, true, area)
            val plan = setter.fit(style, "لا يمكنني السماح لكم بالمجيء معي هذه المرة.", Tone(mood, listOf("يمكنني"), Recipe.from(JSONObject("{\"hit\":\"السماح\"}")), kind), pack, 1080)
            assertNotNull(plan); assertEquals("$pack $mood $kind $role $weight", 1, plan!!.lines.flatMap { l -> l.words.map { families[it.face] } }.toSet().size)
        }
    }

    @Test fun `native lines match the overlay lines case by case`() {
        val cases = JSONArray(File(root, "apps/web/lib/lettering.fixtures.json").readText())
        assertTrue(cases.length() > 70)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i); val name = c.getString("name")
            val style = BubbleStyle.from(c.getJSONObject("style"), 4000, 4000); assertNotNull(name, style)
            val pull = c.optJSONArray("emphasis")?.let { a -> (0 until a.length()).map(a::getString) } ?: emptyList()
            val plan = setter.fit(style!!, c.getString("text"), Tone(if (c.has("mood")) c.getString("mood") else null, pull, Recipe.from(c.optJSONObject("recipe")), if (c.has("kind")) c.getString("kind") else null, c.optDouble("force", 1.0)), c.getString("pack"), 1080)
            if (c.isNull("plan")) { assertNull(name, plan); continue }
            val want = c.getJSONObject("plan"); assertNotNull(name, plan); plan!!
            assertEquals(name, want.getDouble("size"), plan.size, 0.002); assertEquals(name, want.optBoolean("cramped"), plan.cramped)
            assertEquals(name, want.getDouble("slant"), plan.slant, 0.002)
            val g0 = want.optJSONObject("gradient"); assertEquals(name, g0?.let { it.getString("from") + it.getString("to") + it.getString("flow") }, plan.gradient?.let { BubbleStyle.hex(it.from) + BubbleStyle.hex(it.to) + (if (it.down) "down" else "across") })
            assertEquals(name, want.getString("fill"), BubbleStyle.hex(plan.fill)); assertEquals(name, want.getDouble("rotate"), plan.rotate, 0.002); assertEquals(name, want.getBoolean("art"), plan.recipe != null); assertEquals(name, want.getBoolean("shadow"), plan.shadow != null)
            assertEquals(name, want.optDouble("stroke", -1.0), plan.stroke?.width ?: -1.0, 0.002); assertEquals(name, want.optDouble("glow", -1.0), plan.glow?.width ?: -1.0, 0.002); assertEquals(name, want.getDouble("strength"), plan.glow?.strength ?: 1.0, 0.0)
            val s0 = want.optJSONObject("shake"); assertEquals("$name shake", s0?.getBoolean("upright"), plan.shake?.upright); assertEquals("$name shake", s0?.getDouble("reach") ?: 0.0, plan.shake?.reach ?: 0.0, 0.002)
            val lines = want.getJSONArray("lines"); assertEquals(name, lines.length(), plan.lines.size)
            for (k in plan.lines.indices) {
                val w = lines.getJSONObject(k); val g = plan.lines[k]
                assertEquals(name, w.getString("text"), g.text); assertEquals(name, w.getString("face"), g.face)
                for ((key, value) in listOf("x" to g.x, "y" to g.y, "width" to g.width, "size" to g.size)) assertEquals("$name $key", w.getDouble(key), value, 0.002)
                val words = w.getJSONArray("words"); assertEquals(name, words.length(), g.words.size)
                g.words.forEachIndexed { r, word -> val q = words.getJSONObject(r); assertEquals(name, q.getString("text"), word.text); assertEquals(name, q.getString("face"), word.face)
                    for ((key, value) in listOf("x" to word.x, "y" to word.y, "size" to word.size)) assertEquals("$name ${word.text} $key", q.getDouble(key), value, 0.002) }
            }
        }
    }

    @Test fun `style from javascript is data and out of range values drop it`() {
        val good = JSONArray(File(root, "apps/web/lib/lettering.fixtures.json").readText()).getJSONObject(0).getJSONObject("style")
        assertNotNull(BubbleStyle.from(good, 1080, 2000))
        fun with(key: String, value: Any?) = BubbleStyle.from(JSONObject(good.toString()).put(key, value), 1080, 2000)
        assertNull(with("role", "../../asset")); assertNull(with("size", 9999)); assertNull(with("size", "NaN")); assertNull(with("fill", "red;}"))
        assertNull(with("rows", JSONObject())); assertNull(with("rotate", 400)); assertNull(BubbleStyle.from(null, 1080, 2000))
    }
}
