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
adb shell screencap -p /sdcard/archive-v001-entry.png
adb pull /sdcard/archive-v001-entry.png evidence/entry.png
tesseract evidence/entry.png stdout -l ara+eng --psm 6 > evidence/entry-ocr.txt
grep -q 'المزامنة' evidence/entry-ocr.txt
grep -q 'الأرشيف' evidence/entry-ocr.txt
grep -q 'تفعيل' evidence/entry-ocr.txt
python3 - <<'PY'
import pathlib
s=pathlib.Path('evidence/activities-entry.txt').read_text(errors='replace')
assert 'topResumedActivity=ActivityRecord' in s and 'com.vantara.archive.v003/com.vantara.app.MainActivity' in s, 'archive activity is not foreground'
PY
# Pixel 6 emulator is 1080x2400. Toggle the session-only source option,
# then open the historical archive. This does not contact the production sync service.
adb shell input tap 378 1270
sleep 1
adb shell input tap 540 1465
sleep 10
adb shell pidof "$app" | grep -E '[0-9]+'
adb shell dumpsys activity activities > evidence/activities-home.txt
adb shell screencap -p /sdcard/archive-v001-home.png
adb pull /sdcard/archive-v001-home.png evidence/home.png
tesseract evidence/home.png stdout -l ara+eng --psm 6 > evidence/home-ocr.txt
grep -q 'المصادر' evidence/home-ocr.txt
grep -q 'متوقفة' evidence/home-ocr.txt
adb logcat -d > evidence/logcat.txt
python3 - <<'PY'
import pathlib,re
log=pathlib.Path('evidence/logcat.txt').read_text(errors='replace')
assert not re.search(r'FATAL EXCEPTION[^\n]*\n[^\n]*Process: com\.vantara\.archive\.v003',log), 'archive process crashed'
activities=pathlib.Path('evidence/activities-home.txt').read_text(errors='replace')
assert 'com.vantara.archive.v003/com.vantara.app.MainActivity' in activities, 'archive activity not present in Android activity stack'
PY
echo "PASS: 30 cold starts, OCR-verified archive entry, source toggle interaction, historical home, no fatal process crash."
