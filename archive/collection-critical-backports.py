#!/usr/bin/env python3
"""Historical collection stage 1 + selected stage 2 critical backports.
Usage: python3 collection-critical-backports.py --version 40 --root /path/to/clean/tag/worktree [--apply]
Default is read-only preflight. This is not a complete restoration or release gate.
No edits to Stable tags, production, or VANTARA 1. No new UI/features.
"""
import argparse
import json
import pathlib
import subprocess

PINS = {
    40: "9a8099f389bd156c9974b00d26bc571ec62aa9d9",
    87: "1ce800c7165a8091aaed6d44cdc32bb8670cb05e",
    110: "763b59c92c35145e469a16b250e0f4459d234b4b",
    129: "956216e406bec236829ba9303447789ccb50e9a7",
    168: "c0db590cb7a544e37734b41b0d68c1cb4dc64022",
    186: "3b70ffdd79542918cf4f9d4a83e45475d2f4c000",
}
p = argparse.ArgumentParser()
p.add_argument("--version", type=int, choices=PINS, required=True)
p.add_argument("--root", type=pathlib.Path, required=True)
p.add_argument("--apply", action="store_true")
a = p.parse_args()
root = a.root.resolve()
def git(*args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()
if git("rev-parse", "HEAD") != PINS[a.version]:
    raise SystemExit("Wrong historical commit")
if git("status", "--porcelain"):
    raise SystemExit("Expected clean historical worktree; run before archive packaging")
pending = {}
report = []
def edit(path, old, new, expected, fix):
    f = root / path
    s = pending.get(f)
    if s is None:
        s = f.read_text(encoding="utf-8")
    if s.count(old) != expected:
        raise SystemExit(f"Unmatched preimage: {fix} {path}: {s.count(old)} != {expected}")
    pending[f] = s.replace(old, new)
    report.append({"fix": fix, "path": path, "matches": expected, "status": "preimage_matched"})

# Stage 1: VANTARA 1's exact source edits. All six tag preimages were
# inspected; preserving original window/splash color is mandatory.
styles = "android/app/src/main/res/values/styles.xml"
edit(styles,
    '<item name="windowNoTitle">true</item>\n        <item name="android:windowBackground">@color/vantaraBlack</item>',
    '<item name="windowNoTitle">true</item>\n        <item name="android:windowBackground">@color/vantaraBlack</item>\n        <item name="android:background">@android:color/transparent</item>',
    1, "eea70b709277")
edit(styles, '<item name="android:background">@color/vantaraBlack</item>',
    '<item name="android:background">@android:color/transparent</item>', 1, "eea70b709277")
edit("android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt",
    "CloudflareInteractionMode.batchProbe = false",
    "CloudflareInteractionMode.batchProbe = true", 1, "22da911558-fail-fast")
edit("android/app/src/main/kotlin/eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt",
    "val view = newWebView(userAgent)",
    "val view = try { newWebView(userAgent) } catch (_: RuntimeException) {\n                latch.countDown()\n                return@post\n            }", 2, "22da911558-webview")

# Stage 2: owner-reported exit on WebView renderer death since first APK.
# Same BridgeActivity, onCreate anchor, declared Capacitor 6.2.2 range
# in all six. Runtime/compilation still required; no verification UI transplant.
pkg = json.loads((root / "package.json").read_text())
deps = {**pkg.get("devDependencies", {}), **pkg.get("dependencies", {})}
if deps.get("@capacitor/android") != "^6.2.2" or deps.get("@capacitor/core") != "^6.2.2":
    raise SystemExit("Unexpected Capacitor dependency: review renderer fix")
main = "android/app/src/main/java/com/vantara/app/MainActivity.java"
edit(main, "import android.os.Bundle;",
    "import android.os.Build;\nimport android.os.Bundle;\nimport android.webkit.RenderProcessGoneDetail;\nimport android.webkit.WebView;",
    1, "eb26c782-renderer")
edit(main, "import com.getcapacitor.BridgeActivity;",
    "import com.getcapacitor.BridgeActivity;\nimport com.getcapacitor.WebViewListener;", 1, "eb26c782-renderer")
edit(main, "        super.onCreate(savedInstanceState);",
    """        super.onCreate(savedInstanceState);
        keepRendererAlive();""", 1, "eb26c782-renderer")
f = root / main
s = pending[f]
anchor = "        keepRendererAlive();\n    }"
edit(main, anchor, anchor + """

    private void keepRendererAlive() {
        if (getBridge() == null) return;
        WebView view = getBridge().getWebView();
        if (view != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                runOnUiThread(() -> { if (!isFinishing() && !isDestroyed()) recreate(); });
                return true;
            }
        });
    }""", 1, "eb26c782-renderer")

# First torrent version needs the root-cause correction, not newer speed optimizations.
# 168 and 186 already contain this exact resume call. Versions before 129
# did not yet contain this historical native torrent feature.
if a.version >= 129:
    path = "android/app/src/main/kotlin/com/vantara/addons/torrent/TorrentEngine.kt"
    resume = "runCatching { found.unsetFlags(TorrentFlags.AUTO_MANAGED); found.resume() }"
    if a.version == 129:
        old = 'val found = waitFor(cancelled, METADATA_TIMEOUT_MS, "Torrent session unavailable") { manager.find(Sha1Hash(hash))?.takeIf { it.isValid } }\n            synchronized(monitor) { torrent = found; addTrackers(found, request) }'
        edit(path, old, old.replace("\n            synchronized", "\n            " + resume + "\n            synchronized"), 1, "aafbe101-magnet-resume")
    else:
        if resume not in (root / path).read_text():
            raise SystemExit("Expected already-fixed torrent startup; review manually")
        report.append({"fix": "aafbe101-magnet-resume", "path": path, "status": "already_present"})
# Validate every planned edit before writing any file.
if a.apply:
    for f, s in pending.items():
        f.write_text(s, encoding="utf-8")
    subprocess.run(["git", "-C", str(root), "diff", "--check"], check=True)
print(json.dumps({"version": a.version, "source": PINS[a.version], "applied": a.apply,
    "edits": report, "runtime_validated": False, "restoration_complete": False}, indent=2))
