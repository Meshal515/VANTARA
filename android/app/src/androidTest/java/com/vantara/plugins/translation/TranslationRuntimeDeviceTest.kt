package com.vantara.plugins.translation

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Real models and Android pixels; Arabic replies are controlled, not a Luna E2E claim. */
@RunWith(AndroidJUnit4::class)
class TranslationRuntimeDeviceTest {
    private val instrumentation get()=InstrumentationRegistry.getInstrumentation()
    private val context get()=instrumentation.targetContext
    private fun fixture(name:String):File = File(context.cacheDir,name).also {file->
        instrumentation.context.assets.open(name).use {input->file.outputStream().use {input.copyTo(it)}}
    }
    private fun english(page: QuickPage) = page.regions.joinToString(" ") { it.source.uppercase() }

    @Test fun originalModelsDetectRenderAndReopenAcceptedOutput() {
        val store=ModelStore(context)
        store.requireInstalled() // Caller must preload exact pinned model artifacts.
        val source=fixture("source-flat.png")
        val probe=Pipeline(context,store,InferenceWork.CONFIRM)
        val render=Pipeline(context,store,InferenceWork.CONFIRM)
        try {
            val quickPerf=Perf();val page=probe.quick(probe.open(source,quickPerf),quickPerf)
            assertFalse("real detector missed every English line",page.textless)
            assertTrue(probe.thumbnail(source).isNotEmpty())
            assertTrue("actual OCR must read English: ${english(page)}",page.regions.count {Regex("[A-Za-z]{2,}").containsMatchIn(it.source)}>=2)
            val replies=page.regions.filter {it.status=="pending"}.associate {r->r.id to when {
                r.source.contains("KING",true)->"الحاكم هنا"
                r.source.contains("GO",true)->"لا تذهب"
                else->"ساحرنا يعرف الحقيقة"
            }}
            val outputDir=File(context.filesDir,"translation-runtime-evidence").apply {mkdirs()}
            val renderPerf=Perf();val done=render.finish(source,page,replies,outputDir,renderPerf,emptySet(),Lettering())
            assertTrue("renderer accepted no Arabic regions: ${done.failed}",done.translated>=2)
            val original=BitmapFactory.decodeFile(source.absolutePath)!!
            val result=BitmapFactory.decodeFile(done.file.absolutePath)!!
            try {
                assertEquals(original.width,result.width);assertEquals(original.height,result.height)
                var changed=0
                for(y in 0 until original.height) for(x in 0 until original.width) {
                    if(original.getPixel(x,y)==result.getPixel(x,y)) continue
                    changed++
                    assertTrue("pixel outside known text/bubble bounds changed",page.regions.any {r->val b=r.holder?.union(r.box) ?: r.box;x>=b.x1-Regions.GLYPH_MARGIN && x<b.x2+Regions.GLYPH_MARGIN && y>=b.y1-Regions.GLYPH_MARGIN && y<b.y2+Regions.GLYPH_MARGIN})
                }
                assertTrue(changed>100)
                File(outputDir,"rendered-flat.png").outputStream().use {result.compress(Bitmap.CompressFormat.PNG,100,it)}
            } finally {original.recycle();result.recycle()}
            assertNoEnglishLeft(probe,page,done,replies.keys)
            File(outputDir,"evidence.json").writeText(JSONObject().put("device",android.os.Build.MODEL).put("physical",false).put("luna","controlled replies; UNVERIFIED live provider").put("rendered",done.translated).put("quick",JSONObject(quickPerf.millis())).put("render",JSONObject(renderPerf.millis())).put("counts",JSONObject(renderPerf.counts)).toString(2))
            val acceptedBytes=done.file.readBytes()
            render.finish(source,page,emptyMap(),outputDir,Perf(),emptySet(),Lettering()) // Worse refresh is rejected by reader.
            assertArrayEquals(acceptedBytes,done.file.readBytes())
            assertNotNull(BitmapFactory.decodeFile(done.file.absolutePath)?.also {it.recycle()})
        } finally {probe.unload();render.unload()}
    }

    /**
     * إعادة المحاولة على صفحة حقيقية: كل فقاعة كأن أثرها بقي، فتمر بالقراءة الثانية وقناع CTD. المسار السابق كان
     * يعلن هذه الصفحة مترجمة وتحت عربيّها «MAGIC / TH».
     */
    @Test fun realMangaPageRetriedAfterAnIncompleteRenderLeavesNoEnglish() {
        val store=ModelStore(context);store.requireInstalled()
        val source=fixture("source-real-magician.jpg")
        val probe=Pipeline(context,store,InferenceWork.CONFIRM);val render=Pipeline(context,store,InferenceWork.CONFIRM)
        try {
            val quick=probe.quick(probe.open(source,Perf()),Perf())
            val perf=Perf();val page=render.deepen(source,quick,perf,quick.regions.filter {it.status=="pending"}.associate {it.id to "skipped:residual"})
            assertTrue("the second read did not run",(perf.counts["deepRegions"] ?: 0)>0)
            assertTrue(english(page).contains("MAGICIAN"));assertTrue(english(page).contains("TRUTH"))
            assertEquals("the arabic that arrived must still fit its region",quick.regions.map {it.id},page.regions.map {it.id})
            val replies=page.regions.filter {it.status=="pending"}.associate {it.id to "ساحرنا يعرف الحقيقة"}
            val dir=File(context.filesDir,"translation-runtime-evidence").apply {mkdirs()}
            val done=render.finish(source,page,replies,dir,Perf(),emptySet(),Lettering())
            assertEquals("${done.failed}",replies.size,done.translated)
            assertNoEnglishLeft(probe,page,done,replies.keys)
            BitmapFactory.decodeFile(done.file.absolutePath)!!.let {b->File(dir,"rendered-real-magician.png").outputStream().use {b.compress(Bitmap.CompressFormat.PNG,100,it)};b.recycle()}
        } finally {probe.unload();render.unload()}
    }

    @Test fun textlessPageExitsWithoutHeavyModels() {
        val probe=Pipeline(context,ModelStore(context))
        try {
            val perf=Perf();assertTrue(probe.quick(probe.open(fixture("source-textless.png"),perf),perf).textless)
            assertFalse(perf.nanos.keys.any {it in setOf("glyphs","load:ctd","load:lama")})
        } finally {probe.unload()}
    }

    @Test fun everyLineOfAnOversizedHolderIsReadAndErased() {
        // سطران بينهما أكثر من 800 بكسل في فقاعة أكبر من لوحة CTD.
        val dir=File(context.filesDir,"translation-runtime-evidence").apply {mkdirs()}
        val source=File(dir,"source-rescue.png")
        val bitmap=Bitmap.createBitmap(720,1450,Bitmap.Config.ARGB_8888)
        val canvas=Canvas(bitmap)
        canvas.drawColor(Color.rgb(220,220,220))
        val paint=Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color=Color.WHITE;canvas.drawRect(80f,100f,640f,1350f,paint)
        paint.color=Color.BLACK;paint.textSize=38f;paint.textAlign=Paint.Align.CENTER
        canvas.drawText("MY KING KNOWS",360f,270f,paint)
        canvas.drawText("DO NOT GO",360f,1150f,paint)
        source.outputStream().use {bitmap.compress(Bitmap.CompressFormat.PNG,100,it)}
        bitmap.recycle()
        val store=ModelStore(context);store.requireInstalled()
        val probe=Pipeline(context,store,InferenceWork.CONFIRM);val render=Pipeline(context,store,InferenceWork.CONFIRM)
        try {
            val quick=probe.quick(probe.open(source,Perf()),Perf())
            val page=render.deepen(source,quick,Perf())
            assertTrue("missed far line must enter actual OCR: ${english(page)}",english(page).contains("GO"))
            assertTrue("upper line must also survive: ${english(page)}",english(page).contains("KING"))
            assertEquals(0,page.coverageUnknown)
            val replies=page.regions.filter {it.status=="pending"}.associate {it.id to "حاكمنا يعرف الحقيقة فلا تذهب"}
            val done=render.finish(source,page,replies,dir,Perf(),emptySet(),Lettering())
            assertEquals("complete holder must render: ${done.failed}",replies.size,done.translated)
            assertNoEnglishLeft(probe,page,done,replies.keys)
            BitmapFactory.decodeFile(done.file.absolutePath)!!.let {b->File(dir,"rendered-rescue.png").outputStream().use {b.compress(Bitmap.CompressFormat.PNG,100,it)};b.recycle()}
        } finally {probe.unload();render.unload()}
    }
}
