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
adb shell dumpsys activity activities > evidence/activities-entry.txt
adb shell screencap -p /sdcard/archive-v001-before.png
adb pull /sdcard/archive-v001-before.png evidence/entry-before.png
adb shell uiautomator dump /sdcard/archive-v001.xml
adb pull /sdcard/archive-v001.xml evidence/entry.xml
python3 - <<'PY'
import xml.etree.ElementTree as ET,re,subprocess,time
def nodes():
    return list(ET.parse('evidence/entry.xml').iter('node'))
ns=nodes()
texts=[n.get('text','')+' '+n.get('content-desc','') for n in ns]
if any("Pixel Launcher isn't responding" in t for t in texts):
    wait=next((n for n in ns if n.get('text')=='Wait'),None)
    assert wait is not None, 'Pixel Launcher ANR dialog has no Wait action'
    x1,y1,x2,y2=map(int,re.findall(r'\d+',wait.attrib['bounds']))
    subprocess.run(['adb','shell','input','tap',str((x1+x2)//2),str((y1+y2)//2)],check=True)
    time.sleep(8)
    subprocess.run(['adb','shell','uiautomator','dump','/sdcard/archive-v001-after-wait.xml'],check=True)
    subprocess.run(['adb','pull','/sdcard/archive-v001-after-wait.xml','evidence/entry-after-wait.xml'],check=True)
    ns=list(ET.parse('evidence/entry-after-wait.xml').iter('node'))
    texts=[n.get('text','')+' '+n.get('content-desc','') for n in ns]
assert not any("VANTARA isn't responding" in t for t in texts), 'VANTARA ANR dialog displayed'
assert any('المزامنة متوقفة' in t for t in texts), 'archive entry not visible after dismissing system launcher dialog'
n=next(n for n in ns if 'فتح الأرشيف' in n.get('text','') or 'فتح الأرشيف' in n.get('content-desc',''))
x1,y1,x2,y2=map(int,re.findall(r'\d+',n.attrib['bounds']))
subprocess.run(['adb','shell','input','tap',str((x1+x2)//2),str((y1+y2)//2)],check=True)
PY
sleep 8
adb shell pidof "$app" | grep -E '[0-9]+'
adb shell dumpsys activity activities > evidence/activities-home.txt
adb shell uiautomator dump /sdcard/archive-v001-home.xml
adb pull /sdcard/archive-v001-home.xml evidence/home.xml
adb shell screencap -p /sdcard/archive-v001-home.png
adb pull /sdcard/archive-v001-home.png evidence/home.png
adb logcat -d > evidence/logcat.txt
python3 - <<'PY'
import xml.etree.ElementTree as ET,re,pathlib
root=ET.parse('evidence/home.xml')
text=' '.join(n.get('text','')+' '+n.get('content-desc','') for n in root.iter('node'))
assert 'المصادر متوقفة' in text, 'historical home was not verified'
log=pathlib.Path('evidence/logcat.txt').read_text(errors='replace')
assert not re.search(r'FATAL EXCEPTION[^\n]*\n[^\n]*Process: com\.vantara\.archive\.v003',log), 'archive process crashed'
activities=pathlib.Path('evidence/activities-home.txt').read_text(errors='replace')
assert 'com.vantara.archive.v003/com.vantara.app.MainActivity' in activities, 'archive activity not present in Android activity stack'
PY
echo "PASS: 30 cold starts, archive entry, historical home, no fatal process crash."
