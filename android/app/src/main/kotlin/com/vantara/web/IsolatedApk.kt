package com.vantara.web

import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * الملف الذي يُحمَّل منه كود الإضافة: الأصل نفسه إن لم تفتح متصفحًا، وإلا نسخته التي صفحاتها معزولة ([PageRedirect]).
 *
 * تُصنع مرة لكل إصدار وتُحفظ بجانب الأصل باسم `<بصمة الأصل>.p<القاعدة>-<بصمتها>.apk`، ويُتحقق من بصمتها قبل كل تحميل. أي خطأ في صنعها يعيد
 * الأصل: إضافة تعمل كما كانت أهم من عزلها.
 */
internal object IsolatedApk {
    /** للاختبار: صلاحيات الملف نفسها حيث يعمل الاختبار بحساب يكتب في كل شيء. */
    internal var writable: (File) -> Boolean = File::canWrite

    fun of(apk: File, sha256: String): File = runCatching { prepare(apk, sha256.lowercase()) }
        .onFailure { runCatching { Log.w("IsolatedApk", "loading the original: ${it.javaClass.simpleName} ${it.message}") } }
        .getOrDefault(apk)

    private fun prepare(apk: File, sha: String): File {
        val home = apk.parentFile ?: return apk
        val prefix = "$sha.p${PageRedirect.VERSION}-"
        home.listFiles { f -> f.name.startsWith("$sha.p") && f.name.endsWith(".apk") }?.forEach { made ->
            if (made.name.startsWith(prefix) && !writable(made) && hash(made.readBytes()) == made.name.removePrefix(prefix).removeSuffix(".apk")) return made
            made.setWritable(true, true); made.delete()
        }
        val bytes = PageRedirect.apk(apk.readBytes()) ?: return apk
        val made = File(home, "$prefix${hash(bytes)}.apk")
        val part = File(home, "${made.name.take(80)}.${System.nanoTime()}.part")
        try {
            part.writeBytes(bytes)
            part.setWritable(false, false)
            // أندرويد 14+ لا يحمّل كودًا من ملف يُكتب فيه
            check(!writable(part)) { "still writable" }
            check(part.renameTo(made)) { "cannot place" }
        } finally {
            if (part.exists()) { part.setWritable(true, true); part.delete() }
        }
        return made
    }

    private fun hash(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
}
