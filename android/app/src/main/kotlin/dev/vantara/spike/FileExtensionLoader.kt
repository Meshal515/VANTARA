package dev.vantara.spike

import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import dalvik.system.DexClassLoader
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import java.io.File
import java.security.MessageDigest

/**
 * تحميل إضافة من **ملف** في تخزين التطبيق الخاص، لا من حزمة مثبَّتة.
 *
 * هذا هو الفرق الجوهري عن Mihon. Mihon يمسح الحزم المثبَّتة
 * (`getInstalledPackages`)، فكل إضافة تحتاج نافذة تثبيت يضغطها المستخدم —
 * ولهذا وُجد Shizuku. ونحن نريد عشرات المصادر جاهزة من أول تشغيل بلا ضغطة، فلا
 * نستطيع أن نقلّده.
 *
 * والمسار هنا: ننزّل الـAPK إلى مجلدنا الخاص، نتحقق من بصمته، نجعله
 * للقراءة فقط، ثم نحمّله بـ`DexClassLoader`. ولا نحتاج تثبيتًا ولا صلاحية.
 *
 * ثلاث حقائق منصّة تحكم هذا الملف:
 *
 * 1. **أندرويد ١٤ (API 34) يرفض تحميل كود من ملف قابل للكتابة.** لا مجال
 *    للاختيار: الملف يُجعل read-only **قبل** التحميل، ويُتحقق من ذلك فعلًا —
 *    لأن `setWritable` ترجع منطقيًّا ويمكن أن تفشل بصمت.
 *
 * 2. **`getPackageArchiveInfo` يعمل على مسار ملف** ويعطي `metaData`، ومنه
 *    نقرأ `tachiyomi.extension.class` وإصدار المكتبة. لكنه **لا يعطي
 *    التوقيع** لأرشيف غير مثبَّت. فالتحقق هنا بـSHA‑256 للملف نفسه مقابل
 *    بصمة مثبَّتة عندنا — وهو أقوى من تثبيت الشهادة: يثبّت البايتات ذاتها.
 *
 * 3. **الإضافة تشير إلى أسماء المستضيف الكاملة** (`eu.kanade.tachiyomi.*`)
 *    ولا تشحنها. فالمحمِّل يجب أن يرى أصنافنا: نمرّر `classLoader` الخاص بنا
 *    كأب. والعكس — أن نمنعه — يعني `NoClassDefFoundError` فورًا.
 */
class FileExtensionLoader(private val context: Context) {

    data class Loaded(
        val pkg: String,
        val libVersion: Double,
        val sources: List<Source>,
    )

    sealed class Result {
        data class Ok(val loaded: Loaded) : Result()
        /** `stage` يقول أين سقط بالضبط، فالتشخيص لا يحتاج تخمينًا. */
        data class Fail(val stage: String, val reason: String, val cause: Throwable? = null) :
            Result()
    }

    private val dir: File by lazy {
        File(context.filesDir, "extensions").apply { mkdirs() }
    }

    /** مجلد التحسين الذي يطلبه `DexClassLoader`. لا يجوز أن يكون مشتركًا. */
    private val optDir: File by lazy {
        File(context.codeCacheDir, "ext-opt").apply { mkdirs() }
    }

    /**
     * مخزن الإضافات المستمر: كل إصدار في ملف باسم بصمته `vault/<pkg>/<sha256>.apk`، يُكتب مرة ولا
     * يُستبدل أبدًا. تحديث الإضافة يضيف ملفًا جديدًا بجانب القديم، فالنسخة العاملة السابقة تبقى على
     * الجهاز حتى يثبت الجديد (docs/addons/PERSISTENT_PLUGINS.md §3.1). كان الملف الواحد `<pkg>.apk`
     * يُحذف قبل التحقق من الجديد، فتحديث تالف كان يمحو آخر نسخة سليمة.
     */
    fun vaultFile(pkg: String, sha256: String): File {
        // الاسم يدخل في مسار ملف: «..» أو «/» من فهرس معادٍ كان سيكتب خارج المخزن
        require(PKG.matches(pkg)) { "invalid package name" }
        require(SHA.matches(sha256.lowercase())) { "invalid sha256" }
        return File(File(dir, "vault/$pkg"), "${sha256.lowercase()}.apk")
    }

    /**
     * يرجع APK المحلي فقط إذا بقيت بايتاته مطابقة للبصمة المثبّتة: من المخزن أولًا، ثم ملف الإصدار
     * السابق للمخزن (`<pkg>.apk`) لترحيل الأجهزة الحالية. لا نعتمد على GitHub في كل تشغيل، ولا نثق
     * بملف لمجرد وجوده.
     */
    fun readVerifiedCache(spec: SourceSpec): ByteArray? {
        if (!PKG.matches(spec.pkg) || !SHA.matches(spec.sha256.lowercase())) return null
        for (apk in listOf(vaultFile(spec.pkg, spec.sha256), File(dir, "${spec.pkg}.apk"))) {
            if (!apk.isFile) continue
            val bytes = runCatching { apk.readBytes() }.getOrNull() ?: continue
            if (spec.sha256.equals(sha256(bytes), ignoreCase = true)) return bytes
        }
        return null
    }

    /**
     * يحذف من مخزن الحزمة كل إصدار غير المذكور في [keep] (البصمات)، والملف القديم `<pkg>.apk`.
     * يُستدعى بعد تفعيل إصدار وثبوته فقط، فلا يُحذف ما قد نحتاج الرجوع إليه.
     */
    fun prune(pkg: String, keep: Set<String>) {
        if (!PKG.matches(pkg)) return
        val wanted = keep.map { it.lowercase() }.toSet()
        File(dir, "vault/$pkg").listFiles()?.forEach { f ->
            if (prunable(f.name, f.lastModified(), wanted, System.currentTimeMillis())) { f.setWritable(true, true); f.delete() }
        }
        File(dir, "$pkg.apk").let { if (it.exists()) { it.setWritable(true, true); it.delete() } }
    }

    /** يحذف كل إصدارات الحزمة من الجهاز (إزالة الإضافة بأمر المستخدم). */
    fun erase(pkg: String) {
        prune(pkg, emptySet())
        File(dir, "vault/$pkg").deleteRecursively()
    }

    fun load(spec: SourceSpec, apkBytes: ByteArray): Result {
        // ١) البصمة قبل أي شيء: لا نكتب بايتًا لم نتحقق منه في مكان نُحمّل منه
        val actual = sha256(apkBytes)
        if (!spec.sha256.equals(actual, ignoreCase = true)) {
            return Result.Fail(
                "verify",
                "sha256 mismatch: expected ${spec.sha256.take(16)}… got ${actual.take(16)}…",
            )
        }

        // بعنوان المحتوى: الملف إن وُجد هو نفس البايتات (تحققنا من البصمة)، فلا يُعاد كتابته ولا
        // يُمس إصدار آخر. الكتابة لملف مؤقت ثم إعادة تسمية: انقطاع الكهرباء لا يترك ملفًا نصفيًا.
        val apk = runCatching { vaultFile(spec.pkg, actual) }.getOrElse { return Result.Fail("identity", it.message ?: "invalid package") }
        var tmp: File? = null
        try {
            if (!apk.isFile || !sha256(apk.readBytes()).equals(actual, ignoreCase = true)) {
                apk.parentFile?.mkdirs()
                if (apk.exists()) { apk.setWritable(true, true); apk.delete() }
                val part = File(apk.parentFile, "${apk.name}.${System.nanoTime()}.part")
                tmp = part
                part.writeBytes(apkBytes)
                part.setWritable(false, false)
                if (!part.renameTo(apk)) { part.setWritable(true, true); part.delete(); return Result.Fail("write", "cannot place apk into the vault") }
            }
        } catch (t: Throwable) {
            tmp?.let { runCatching { it.setWritable(true, true); it.delete() } }
            return Result.Fail("write", "cannot write apk into private storage", t)
        }

        // ٢) للقراءة فقط، ويُتحقق. أندرويد ١٤+ يرمي عند التحميل لو بقي قابلًا
        //    للكتابة، و`setWritable` قد ترجع false بلا أن ترمي.
        apk.setWritable(false, false)
        if (apk.canWrite()) {
            return Result.Fail(
                "readonly",
                "apk is still writable; Android 14+ refuses to load writable dex",
            )
        }

        // ٣) البيانات الوصفية من الأرشيف نفسه، بلا تثبيت.
        //
        // لا يكفي أن «APK صالح»: في spike الكلّي ننزّل عشرات الحزم، فخلط
        // رابطٍ بحزمة أخرى يجب أن يسقط هنا بوضوح بدل أن يظهر لاحقًا كعطل مصدر.
        val info = try {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageArchiveInfo(
                apk.absolutePath,
                PackageManager.GET_META_DATA,
            ) ?: return Result.Fail("parse", "getPackageArchiveInfo returned null")
        } catch (t: Throwable) {
            return Result.Fail("parse", "cannot parse apk archive", t)
        }
        if (info.packageName != spec.pkg) {
            return Result.Fail(
                "identity",
                "package mismatch: expected ${spec.pkg}, archive says ${info.packageName}",
            )
        }
        val archiveVersion = info.versionName
        if (archiveVersion != null && archiveVersion != spec.versionName) {
            return Result.Fail(
                "identity",
                "version mismatch: expected ${spec.versionName}, archive says $archiveVersion",
            )
        }
        @Suppress("DEPRECATION")
        val meta: Bundle = info.applicationInfo?.metaData
            ?: return Result.Fail("parse", "apk carries no application metaData")

        val libVersion = readLibVersion(meta, archiveVersion)
            ?: return Result.Fail("lib", "no extension lib version in metaData")
        if (libVersion !in LIB_MIN..LIB_MAX) {
            return Result.Fail("lib", "unsupported extension lib $libVersion")
        }
        // expectedLib ليس للعرض. تغيّره تغيير عقد؛ لا نقبل 1.6 بينما البيان
        // الذي بنينا عليه يقول 1.4 حتى لو كلاهما داخل النطاق المدعوم.
        if (kotlin.math.abs(libVersion - spec.expectedLib) > 0.0001) {
            return Result.Fail(
                "lib",
                "extensionLib mismatch: index ${spec.expectedLib}, archive $libVersion",
            )
        }

        val classNames = meta.getString(METADATA_CLASS)
            ?: meta.getString(METADATA_FACTORY)
            ?: return Result.Fail("lib", "no $METADATA_CLASS in metaData")

        // ٤) المحمِّل. أبوه محمِّلنا، فترى الإضافة أصناف `eu.kanade.tachiyomi.*`
        val loader = try {
            // صفحات المتصفح التي تفتحها الإضافة تعمل على خيط غير خيط الواجهة
            DexClassLoader(com.vantara.web.IsolatedApk.of(apk, actual).absolutePath, optDir.absolutePath, null, javaClass.classLoader)
        } catch (t: Throwable) {
            return Result.Fail("classloader", "DexClassLoader refused the apk", t)
        }

        // ٥) الإنشاء. الأسماء مفصولة بفاصلة عند مصدرٍ متعدّد.
        val (sources, failure) = instantiateSources(spec.pkg, classNames, loader::loadClass)
        if (failure != null) return failure

        val catalogue = sources.filterIsInstance<CatalogueSource>()
        if (catalogue.isEmpty()) {
            return Result.Fail("instantiate", "extension exposed no CatalogueSource")
        }
        return Result.Ok(Loaded(spec.pkg, libVersion, sources))
    }

    /**
     * إصدار المكتبة.
     *
     * الحقل الصريح أولًا، وإلا فمن `versionName`: آخر جزء يُقطع فيبقى
     * `1.4.65` → `1.4`. وهذه قاعدة Mihon نفسها، لا اجتهاد.
     */
    private fun readLibVersion(meta: Bundle, versionName: String? = null): Double? {
        val explicit = meta.get(METADATA_LIB)
        when (explicit) {
            is Double -> return explicit
            // Android يخزّن tachiyomix.extensionLib كـ Float في هذه الإضافات.
            // تحويل Float مباشرةً إلى Double يكشف خطأ التمثيل الثنائي:
            // 1.4f -> 1.399999976158142 و 1.6f -> 1.600000023841858،
            // فيرفضهما فحص النطاق رغم أنهما 1.4/1.6 فعلًا.
            // Float.toString() يعيد التمثيل العشري المقصود ثم نقرأه Double.
            is Float -> return explicit.toString().toDoubleOrNull()
            is String -> explicit.toDoubleOrNull()?.let { return it }
        }
        val vn = versionName?.trim().orEmpty()
        if (vn.isNotEmpty()) {
            val parts = vn.split('.')
            if (parts.size >= 2) {
                "${parts[0]}.${parts[1]}".toDoubleOrNull()?.let { return it }
            }
        }
        return null
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString("") { "%02x".format(it) }

    internal companion object {
        /** ملف يُكتب الآن (`.part` حديث) لا يُحذف تحت كاتبه: تنظيف إصدار كان يُفشل تثبيتًا جاريًا للحزمة نفسها. */
        internal fun prunable(name: String, modifiedAt: Long, keep: Set<String>, now: Long): Boolean =
            if (name.endsWith(".part")) now - modifiedAt > 10 * 60_000L else name.substringBefore('.') !in keep // النسخة المعزولة تبقى مع أصلها

        /**
         * ينشئ مصادر الحزمة. كل ما يرميه كود الإضافة هنا (المُنشئ أو `createSources`) يعود [Result.Fail]: المستدعي
         * يرجع بعده لآخر إصدار سليم. كان استثناء `createSources` يخرج كما هو فيتخطى الرجوع، فيبقى التحديث التالف بلا بديل.
         */
        internal fun instantiateSources(pkg: String, classNames: String, load: (String) -> Class<*>): Pair<List<Source>, Result.Fail?> {
            val sources = mutableListOf<Source>()
            for (name in classNames.split(";", ",").map { it.trim() }.filter { it.isNotEmpty() }) {
                val fq = if (name.startsWith(".")) pkg + name else name
                try {
                    when (val instance = load(fq).getDeclaredConstructor().newInstance()) {
                        is SourceFactory -> sources += instance.createSources()
                        is Source -> sources += instance
                        else -> return sources to Result.Fail("instantiate", "$fq is neither Source nor SourceFactory")
                    }
                } catch (t: Throwable) {
                    return sources to Result.Fail("instantiate", "cannot construct $fq", t)
                }
            }
            return sources to null
        }

        const val METADATA_CLASS = "tachiyomi.extension.class"
        const val METADATA_FACTORY = "tachiyomi.extension.factory"
        const val METADATA_LIB = "tachiyomix.extensionLib"
        const val LIB_MIN = 1.4
        const val LIB_MAX = 1.6
        /** اسم حزمة Java/Android: مقاطع تبدأ بحرف، لا «..» ولا فواصل مسار. */
        val PKG = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")
        val SHA = Regex("^[0-9a-f]{64}$")
    }
}
