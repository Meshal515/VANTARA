#!/usr/bin/env bash
set -euo pipefail
app="$1"
apk="$2"
activity="$app/com.vantara.app.MainActivity"
mkdir -p evidence
trap 'adb logcat -d > evidence/logcat.txt || true; adb shell dumpsys activity activities > evidence/activities-last.txt || true' EXIT
adb install "$apk"
adb logcat -c
# Earlier signed builds passed all five cold launches; this run rechecks the
# newly built bytes, and keeps the signed APK separately if UI checks fail.
for i in $(seq 1 5); do
  adb shell am force-stop "$app"
  adb shell am start -W -n "$activity" | tee -a evidence/launches.txt
  sleep 2
  adb shell pidof "$app" | grep -E '[0-9]+'
done
capture() {
  adb exec-out screencap -p > "evidence/$1.png"
  tesseract "evidence/$1.png" stdout -l ara+eng --psm 6 > "evidence/$1-ocr.txt"
  tesseract "evidence/$1.png" stdout -l ara+eng --psm 6 tsv > "evidence/$1.tsv"
  cat "evidence/$1-ocr.txt"
}
# An observed Pixel Launcher ANR can overlay a healthy archive activity.
# Dismiss only the identified launcher dialog, never an archive ANR.
ready=0
for i in $(seq 1 5); do
  sleep 3
  capture "entry-$i"
  if grep -qi 'Pixel Launcher' "evidence/entry-$i-ocr.txt"; then
    read -r x y < <(/usr/bin/python3 - "evidence/entry-$i.tsv" <<'PY'
import csv,sys
rows=list(csv.DictReader(open(sys.argv[1]),delimiter='\t'))
r=next(r for r in rows if r.get('text','').strip().lower()=='close')
print(int(r['left'])+int(r['width'])//2,int(r['top'])+int(r['height'])//2)
PY
)
    adb shell input tap "$x" "$y"
    adb shell am start -W -n "$activity"
    continue
  fi
  if grep -q 'الأرشيف' "evidence/entry-$i-ocr.txt" && grep -q 'المزامنة' "evidence/entry-$i-ocr.txt"; then
    cp "evidence/entry-$i.png" evidence/entry.png
    cp "evidence/entry-$i.tsv" evidence/entry.tsv
    ready=1
    break
  fi
done
test "$ready" -eq 1 || { echo 'Archive entry not positively identified'; exit 1; }
adb shell dumpsys activity activities > evidence/activities-entry.txt
# OCR omitted the white text inside the purple button in actual evidence.
# Locate the saturated button body BELOW the sync-status line instead.
read -r x y < <(/usr/bin/python3 - <<'PY'
from PIL import Image
import csv
im=Image.open('evidence/entry.png').convert('RGB')
w,h=im.size
rows=list(csv.DictReader(open('evidence/entry.tsv'),delimiter='\t'))
status=[r for r in rows if 'المزامنة' in r.get('text','')]
assert len(status)==1, 'Sync status anchor not found'
r=status[0]
start=int(r['top'])+int(r['height'])
end=min(h-80,start+int(h*.16))
pix=im.load()
ys=[]
for y in range(start,end):
    count=0
    for x in range(int(w*.28),int(w*.72),3):
        c=pix[x,y]
        if max(c)-min(c)>65 and max(c)>130:
            count+=1
    if count>int(w*.14/3): ys.append(y)
groups=[]
for y in ys:
    if not groups or y>groups[-1][-1]+1: groups.append([])
    groups[-1].append(y)
groups=[g for g in groups if len(g)>=int(h*.012)]
assert groups,'Archive action button not visually detected'
g=max(groups,key=len)
assert len(g)<int(h*.10),'Unexpected button geometry'
print(w//2,(g[0]+g[-1])//2)
PY
)
echo "Tap actual archive button at $x,$y"
adb shell input tap "$x" "$y"
ready=0
for i in $(seq 1 5); do
  sleep 3
  adb shell pidof "$app" | grep -E '[0-9]+'
  capture "home-$i"
  # Both a negative gate check and positive historical home labels are required.
  if ! grep -Eq 'المزامنة متوقفة|فتح الأرشيف|تفعيل المصادر لهذه|Pixel Launcher' "evidence/home-$i-ocr.txt" && grep -Eq 'المصادر|الرئيسية|مكتبتي|مانجا|MANGA' "evidence/home-$i-ocr.txt"; then
    cp "evidence/home-$i.png" evidence/home.png
    cp "evidence/home-$i-ocr.txt" evidence/home-ocr.txt
    ready=1
    break
  fi
done
test "$ready" -eq 1 || { echo 'Historical home not positively identified'; exit 1; }
adb shell dumpsys activity activities > evidence/activities-home.txt
adb logcat -d > evidence/logcat.txt
python3 - "$app" <<'PY'
import pathlib,sys,re
app=sys.argv[1]
for file in ['activities-entry.txt','activities-home.txt']:
    s=pathlib.Path('evidence',file).read_text(errors='replace')
    assert any(app+'/com.vantara.app.MainActivity' in x and ('topResumedActivity' in x or 'mResumedActivity' in x) for x in s.splitlines()), 'Archive not foreground: '+file
log=pathlib.Path('evidence/logcat.txt').read_text(errors='replace')
assert not re.search(r'FATAL EXCEPTION[^\n]*\n[^\n]*Process: '+re.escape(app),log),'Archive crash'
PY
echo 'PASS: five cold launches, actual button tap, positively identified historical home, no archive fatal exception.'
