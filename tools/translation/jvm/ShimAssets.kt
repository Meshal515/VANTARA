@file:Suppress("unused", "PackageDirectoryMismatch")
package android.content.res
class AssetManager(val root: java.io.File) { fun open(path: String): java.io.InputStream = java.io.File(root, path).inputStream() }
