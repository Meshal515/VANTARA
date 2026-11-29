#!/usr/bin/env python3
"""VANTARA collection: exact VANTARA 1 fixes only. narrowly backport only matching historical critical fixes.
Run from the control checkout against a clean pinned historical worktree BEFORE packaging.
This is not the complete 214 verification feature and does not claim runtime proof.
"""
import pathlib, subprocess, sys
root=pathlib.Path(sys.argv[1]).resolve()
sha=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
assert sha=={"40":"9a8099f389bd156c9974b00d26bc571ec62aa9d9","87":"1ce800c7165a8091aaed6d44cdc32bb8670cb05e","110":"763b59c92c35145e469a16b250e0f4459d234b4b","129":"956216e406bec236829ba9303447789ccb50e9a7","168":"c0db590cb7a544e37734b41b0d68c1cb4dc64022","186":"3b70ffdd79542918cf4f9d4a83e45475d2f4c000"}[sys.argv[2]],sha
def patch(path,changes):
    f=root/path
    s=f.read_text(encoding="utf-8")
    for old,new,n in changes:
        assert s.count(old)==n,(path,old,s.count(old),n)
        s=s.replace(old,new)
    f.write_text(s,encoding="utf-8")
# eea70b709277: exact upstream Android theme fix; do not change the window or splash color.
patch("android/app/src/main/res/values/styles.xml",[
    ('<item name="windowNoTitle">true</item>\n        <item name="android:windowBackground">@color/vantaraBlack</item>',
     '<item name="windowNoTitle">true</item>\n        <item name="android:windowBackground">@color/vantaraBlack</item>\n        <item name="android:background">@android:color/transparent</item>',1),
    ('<item name="android:background">@color/vantaraBlack</item>',
     '<item name="android:background">@android:color/transparent</item>',1)])
# 22da911558: identical automatic visible challenge opt-in exists in stable-3.
# Use the upstream fail-fast policy; do not transplant newer extension manager,
# coordinator, source IDs or UI. Explicit verification is not yet supported here.
patch("android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt",[
    ("CloudflareInteractionMode.batchProbe = false","CloudflareInteractionMode.batchProbe = true",1)])
# 22da911558: same two unguarded WebView construction sites on the main thread.
patch("android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt",[
    ("val view = newWebView(userAgent)",
     "val view = try { newWebView(userAgent) } catch (_: RuntimeException) {\n                latch.countDown()\n                return@post\n            }",2)])
print("Matched and applied only v001 critical source preimages: eea70b709277 and 22da911558")
