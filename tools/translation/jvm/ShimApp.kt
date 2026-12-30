@file:Suppress("unused", "PackageDirectoryMismatch")
package android.app
class ActivityManager {
    class MemoryInfo { @JvmField var availMem = 4L shl 30; @JvmField var lowMemory = false; @JvmField var totalMem = 8L shl 30; @JvmField var threshold = 0L }
    fun getMemoryInfo(@Suppress("UNUSED_PARAMETER") m: MemoryInfo) = Unit
}
