@file:Suppress("unused", "UNUSED_PARAMETER", "PackageDirectoryMismatch")
/**
 * بديل ضئيل لأصناف أندرويد (AWT) كي يعمل `Pipeline.kt` الحقيقي نفسه على JVM للقياس. ليس محاكيًا: الفك والرسم
 * هنا غير فك أندرويد ورسمه، فلا يُقاس بهما إلا كود الخط والنماذج. لا يدخل أي APK.
 */
package android.content

import android.content.res.AssetManager
import java.io.File

class Context(val filesDir: File, val cacheDir: File, val assets: AssetManager) {
    fun getSystemService(name: String): Any = if (name == ACTIVITY_SERVICE) android.app.ActivityManager() else android.os.PowerManager()
    companion object { const val ACTIVITY_SERVICE = "activity"; const val POWER_SERVICE = "power" }
}
