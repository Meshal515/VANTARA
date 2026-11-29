#!/usr/bin/env bash
set -euo pipefail
app=com.vantara.archive.v003
activity="$app/com.vantara.app.MainActivity"
mkdir -p evidence
adb install candidate/VANTARA-1-0.0.3-candidate.apk
adb logcat -c
for i in $(seq 1 30); do
  adb shell am force-stop "$app"
  adb shell am start -W -n "$activity" | tee -a evidence/launches.txt
  sleep 2
  adb shell pidof "$app" | grep -E '[0-9]+'
done
sleep 8
adb shell uiautomator dump /sdcard/archive-v001.xml
adb pull /sdcard/archive-v001.xml evidence/entry.xml
python3 - <<'PY'
import xml.etree.ElementTree as ET, re, subprocess
root=ET.parse('evidence/entry.xml')
nodes=list(root.iter('node'))
texts=[n.get('text','')+' '+n.get('content-desc','') for n in nodes]
assert any('المزامنة متوقفة' in t for t in texts), 'archive entry not visible'
n=next(n for n in nodes if 'فتح الأرشيف' in n.get('text','') or 'فتح الأرشيف' in n.get('content-desc',''))
x1,y1,x2,y2=map(int,re.findall(r'\d+',n.attrib['bounds']))
subprocess.run(['adb','shell','input','tap',str((x1+x2)//2),str((y1+y2)//2)],check=True)
PY
sleep 8
adb shell pidof "$app" | grep -E '[0-9]+'
adb shell uiautomator dump /sdcard/archive-v001-home.xml
adb pull /sdcard/archive-v001-home.xml evidence/home.xml
adb shell screencap -p /sdcard/archive-v001.png
adb pull /sdcard/archive-v001.png evidence/home.png
adb logcat -d > evidence/logcat.txt
python3 - <<'PY'
import xml.etree.ElementTree as ET,re,pathlib
root=ET.parse('evidence/home.xml')
text=' '.join(n.get('text','')+' '+n.get('content-desc','') for n in root.iter('node'))
assert 'المصادر متوقفة' in text, 'historical home was not verified'
log=pathlib.Path('evidence/logcat.txt').read_text(errors='replace')
assert not re.search(r'FATAL EXCEPTION[^\n]*\n[^\n]*Process: com\.vantara\.archive\.v003',log), 'archive process crashed'
PY
echo "PASS: 30 cold starts, archive entry, historical home, no fatal process crash."
