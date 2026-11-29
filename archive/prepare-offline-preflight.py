#!/usr/bin/env python3
"""Prepare an OFFLINE preflight candidate, NOT a release-ready archive."""
import argparse, json, re, pathlib, shutil
p=argparse.ArgumentParser()
p.add_argument("--manifest", required=True)
p.add_argument("--number", required=True, type=int)
p.add_argument("--root", required=True)
a=p.parse_args()
e=next(x for x in json.loads(pathlib.Path(a.manifest).read_text())["editions"] if x["number"]==a.number)
r=pathlib.Path(a.root)
def edit(path, fn, allow_same=False):
    f=r/path
    old=f.read_text(encoding="utf-8")
    new=fn(old)
    assert allow_same or new!=old, f"No change in {path}"
    f.write_text(new,encoding="utf-8")
def once(s,pat,repl):
    result,n=re.subn(pat,repl,s)
    assert n==1,(pat,n)
    return result
edit("android/app/build.gradle",lambda s:once(s,r'applicationId\s+"com\.vantara\.app"',f'applicationId "{e["applicationId"]}"'))
edit("capacitor.config.ts",lambda s:once(once(s,r"appId:\s*'com\.vantara\.app'",f"appId: '{e['applicationId']}'"),r"appName:\s*'VANTARA'",f"appName: '{e['label']}'"))
edit("android/app/src/main/res/values/strings.xml",lambda s:s.replace('>VANTARA</string>',f'>{e["label"]}</string>').replace('>com.vantara.app</string>',f'>{e["applicationId"]}</string>'))
edit("android/app/src/main/res/values/ic_launcher_background.xml",lambda s:once(s,r'(<color name="ic_launcher_background">)[^<]+',lambda m:m[1]+e["iconBackground"]), allow_same=True)
# Control branch is pinned to the stable-228 source tree (only archive files change).
# Copy the actual Stable 228 foreground, not a re-drawn or historical logo.
stable_res=pathlib.Path(a.manifest).resolve().parent.parent/"android/app/src/main/res"
res=r/"android/app/src/main/res"
for folder in sorted(stable_res.glob("mipmap-*")):
    for icon in folder.glob("ic_launcher_foreground.*"):
        dst=res/folder.name/icon.name
        dst.parent.mkdir(parents=True,exist_ok=True)
        for old in dst.parent.glob("ic_launcher_foreground.*"):
            if old.name!=dst.name:
                old.unlink()
        shutil.copyfile(icon,dst)
for filename in ("ic_launcher.xml","ic_launcher_round.xml"):
    src=stable_res/"mipmap-anydpi-v26"/filename
    shutil.copyfile(src,res/"mipmap-anydpi-v26"/filename)
# Legacy bitmap icon rendering and visual verification remain release gates.
# Hard fail closed: even embedded native clients or obsolete fallback endpoints cannot
# reach production from this preflight APK. Live-source support needs a separately
# reviewed archive-network implementation, not a relaxation of this temporary guard.
def manifest(s):
    s=once(s,r'<manifest xmlns:android="http://schemas.android.com/apk/res/android">','<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">')
    for perm in ["INTERNET","REQUEST_INSTALL_PACKAGES"]:
        pat=r'<uses-permission android:name="android\.permission\.'+perm+r'"\s*/>'
        s=once(s,pat,f'<uses-permission android:name="android.permission.{perm}" tools:node="remove" />')
    s=once(s,r'android:scheme="vantara"',f'android:scheme="vantara-archive-{a.number}"')
    return s
edit("android/app/src/main/AndroidManifest.xml",manifest)
def config(s):
    # Keep historical exports. Disable editable endpoints, all production fallbacks
    # and update discovery. The manifest is the independent hard network barrier.
    s=once(s,r"const PRODUCTION_SYNC\s*=\s*'[^']*';","const PRODUCTION_SYNC = '';")
    s=once(s,r'export function endpoints\(\)\s*\{[\s\S]*?\n\}',"export function endpoints() {\n  return { sync: '', api: '', updates: '' };\n}")
    s=once(s,r'export function setEndpoints\(next\)\s*\{[\s\S]*?\n\}',"export function setEndpoints(next) {\n  return endpoints();\n}")
    for token,val in [('__VANTARA_VERSION__',e['historicalVersion']),('__VANTARA_SYNC_URL__',''),('__VANTARA_API_URL__',''),('__VANTARA_UPDATES_URL__','')]:
        s=s.replace("'"+token+"'", "'"+val+"'")
    return s
edit("apps/web/lib/config.js",config)
print(json.dumps(e))
