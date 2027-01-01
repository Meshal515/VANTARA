package com.vantara.visitor

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.SharedPreferences
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import com.vantara.app.BuildConfig
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID

/**
 * «وضع أول زائر» (المالك، 1 يناير 2027): التطبيق كأنه حُمّل الآن، في نسخة Debug وحدها.
 *
 * كل ما يحفظه التطبيق (الملفات والإعدادات وقواعد البيانات والمتصفح) يُسأل عن مكانه من [Context]. فنلفّ سياق التطبيق وسياق كل
 * شاشة وخدمة بـ[VisitorContext] الذي يعطي مكانًا آخر، ولا يُلمس شيء من نسخة صاحب الجهاز: لا نسخ ولا نقل ولا حذف. وكل إقلاع
 * يبدأ من الصفر بحذف مكان الزائر وحده.
 */
object VisitorMode {
    private const val FLAG = "visitor-mode.on"
    internal const val ROOT = "visitor"
    internal const val PREFS = "visitor--"
    @Volatile private var on: Boolean? = null

    /** الاختيار ملف بجانب بيانات التطبيق الأصلية، فيُقرأ قبل أي شيء وبلا إعدادات. */
    private fun flag(context: Context) = File(context.applicationInfo.dataDir, FLAG)

    fun active(context: Context): Boolean = BuildConfig.DEBUG && (on ?: flag(context).exists().also { on = it })

    fun wrap(base: Context): Context = if (active(base)) VisitorContext(base) else base

    /** أول ما يعمل في العملية: زائر جديد كل مرة. */
    internal fun start(base: Context): Context {
        if (!active(base)) return base
        wipe(base)
        return VisitorContext(base)
    }

    internal fun wipe(base: Context) {
        val data = File(base.applicationInfo.dataDir)
        File(data, ROOT).deleteRecursively()
        File(data, "shared_prefs").listFiles { f -> f.name.startsWith(PREFS) }?.forEach { it.delete() }
        base.getExternalFilesDir(null)?.let { File(it, ROOT).deleteRecursively() }
    }

    /** اسم مفتاح الجهاز: مخزن المفاتيح للتطبيق كله لا لمجلد، فللزائر مفاتيحه. */
    fun key(name: String): String = if (BuildConfig.DEBUG && on == true) "$name.visitor" else name

    /** هوية جهاز الزائر: غير هوية صاحب الجهاز، وإلا طرد دخوله بحسابه نسختَه الأخرى (الخادم يحفظ اعتمادًا واحدًا لكل جهاز وحساب). */
    fun deviceId(context: Context): String {
        val prefs = context.getSharedPreferences("identity", Context.MODE_PRIVATE)
        return prefs.getString("device", null) ?: UUID.randomUUID().toString().replace("-", "").take(16).also { prefs.edit().putString("device", it).commit() }
    }

    /** يبدّل الوضع ويعيد فتح التطبيق من أوله. */
    fun switch(activity: Activity, want: Boolean) {
        check(BuildConfig.DEBUG) { "وضع الزائر في نسخة الاختبار وحدها" }
        val mark = flag(activity)
        if (want) check(mark.exists() || mark.createNewFile()) { "تعذر بدء وضع الزائر" } else check(!mark.exists() || mark.delete()) { "تعذر الرجوع من وضع الزائر" }
        val launch = checkNotNull(activity.packageManager.getLaunchIntentForPackage(activity.packageName)).component
        activity.startActivity(Intent.makeRestartActivityTask(launch))
        Runtime.getRuntime().exit(0)
    }
}

class VantaraApplication : Application() {
    override fun attachBaseContext(base: Context) = super.attachBaseContext(VisitorMode.start(base))
}

/** السياق نفسه بأماكن حفظ أخرى. كل دالة تعيد مكانًا في [Context] هنا، فلا يتسرب ملف إلى بيانات صاحب الجهاز. */
internal class VisitorContext(base: Context) : ContextWrapper(base) {
    private val root = File(base.applicationInfo.dataDir, VisitorMode.ROOT)
    private fun dir(name: String) = File(root, name).apply { mkdirs() }

    override fun getDataDir(): File = root.apply { mkdirs() }
    override fun getFilesDir(): File = dir("files")
    override fun getNoBackupFilesDir(): File = dir("no_backup")
    override fun getCacheDir(): File = dir("cache")
    override fun getCodeCacheDir(): File = dir("code_cache")
    override fun getDir(name: String, mode: Int): File = dir("app_$name")
    override fun getExternalFilesDir(type: String?): File? = outside(super.getExternalFilesDir(null), type)
    override fun getExternalFilesDirs(type: String?): Array<File?> = super.getExternalFilesDirs(null).map { outside(it, type) }.toTypedArray()
    override fun getExternalCacheDir(): File? = outside(super.getExternalFilesDir(null), "cache")
    override fun getExternalCacheDirs(): Array<File?> = super.getExternalFilesDirs(null).map { outside(it, "cache") }.toTypedArray()
    private fun outside(at: File?, type: String?) = at?.let { File(File(it, VisitorMode.ROOT), type ?: "files").apply { mkdirs() } }

    override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences = super.getSharedPreferences(VisitorMode.PREFS + name, mode)
    override fun deleteSharedPreferences(name: String?): Boolean = super.deleteSharedPreferences(VisitorMode.PREFS + name)

    override fun getDatabasePath(name: String): File = File(name).takeIf { it.isAbsolute } ?: File(dir("databases"), name)
    override fun openOrCreateDatabase(name: String, mode: Int, factory: SQLiteDatabase.CursorFactory?): SQLiteDatabase = openOrCreateDatabase(name, mode, factory, null)
    override fun openOrCreateDatabase(name: String, mode: Int, factory: SQLiteDatabase.CursorFactory?, errorHandler: DatabaseErrorHandler?): SQLiteDatabase {
        var flags = SQLiteDatabase.CREATE_IF_NECESSARY
        if (mode and MODE_ENABLE_WRITE_AHEAD_LOGGING != 0) flags = flags or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING
        if (mode and MODE_NO_LOCALIZED_COLLATORS != 0) flags = flags or SQLiteDatabase.NO_LOCALIZED_COLLATORS
        return SQLiteDatabase.openDatabase(getDatabasePath(name).path, factory, flags, errorHandler)
    }
    override fun deleteDatabase(name: String): Boolean = SQLiteDatabase.deleteDatabase(getDatabasePath(name))
    override fun databaseList(): Array<String> = dir("databases").list() ?: emptyArray()

    override fun getFileStreamPath(name: String): File = File(filesDir, name)
    override fun openFileInput(name: String): FileInputStream = FileInputStream(getFileStreamPath(name))
    override fun openFileOutput(name: String, mode: Int): FileOutputStream = FileOutputStream(getFileStreamPath(name), mode and MODE_APPEND != 0)
    override fun deleteFile(name: String): Boolean = getFileStreamPath(name).delete()
    override fun fileList(): Array<String> = filesDir.list() ?: emptyArray()
}
