#!/usr/bin/env bash
set -euo pipefail
app="$1"
apk="$2"
activity="$app/com.vantara.app.MainActivity"
mkdir -p evidence
adb install "$apk"
adb logcat -c
for i in $(seq 1 5); do
  adb shell am force-stop "$app"
  adb shell am start -W -n "$activity" | tee -a evidence/launches.txt
  sleep 2
  adb shell pidof "$app" | grep -E '[0-9]+'
done
sleep 5
adb shell dumpsys activity activities > evidence/activities-entry.txt
adb exec-out screencap -p > evidence/entry.png
tesseract evidence/entry.png stdout -l ara+eng --psm 6 > evidence/entry-ocr.txt
tesseract evidence/entry.png stdout -l ara+eng --psm 6 tsv > evidence/entry.tsv
grep -q 'الأرشيف' evidence/entry-ocr.txt
grep -q 'المزامنة' evidence/entry-ocr.txt
# Locate the actual button using screenshot text, rather than hard-coded Pixel coordinates.
read -r x y < <(python3 - <<'PY'
import csv
rows=list(csv.DictReader(open('evidence/entry.tsv'),delimiter='\t'))
found=[r for r in rows if 'فتح' in r.get('text','') or 'الأرشيف' in r.get('text','')]
assert found,'Archive button not recognized'
r=max(found,key=lambda r:int(r['top']))
assert int(r['top'])>0
print(int(r['left'])+int(r['width'])//2,int(r['top'])+int(r['height'])//2)
PY
)
adb shell input tap "$x" "$y"
sleep 8
adb shell pidof "$app" | grep -E '[0-9]+'
adb shell dumpsys activity activities > evidence/activities-home.txt
adb exec-out screencap -p > evidence/home.png
tesseract evidence/home.png stdout -l ara+eng --psm 6 > evidence/home-ocr.txt
adb logcat -d > evidence/logcat.txt
python3 - "$app" <<'PY'
import pathlib,sys,re
app=sys.argv[1]
for file in ['activities-entry.txt','activities-home.txt']:
    s=pathlib.Path('evidence',file).read_text(errors='replace')
    assert any(app+'/com.vantara.app.MainActivity' in x and ('topResumedActivity' in x or 'mResumedActivity' in x) for x in s.splitlines()), 'Archive not foreground: '+file
home=pathlib.Path('evidence/home-ocr.txt').read_text()
assert 'فتح الأرشيف' not in home and 'المزامنة متوقفة' not in home,'Did not leave entry gate'
assert len(home.strip())>=12,'Home has no readable content'
log=pathlib.Path('evidence/logcat.txt').read_text(errors='replace')
assert not re.search(r'FATAL EXCEPTION[^\n]*\n[^\n]*Process: '+re.escape(app),log),'Archive crash'
PY
echo 'PASS: five cold launches, foreground entry and guest home, no recorded fatal crash. Live source/clipboard/device-specific issues not certified.'
