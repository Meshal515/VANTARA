#!/usr/bin/env bash
set -euo pipefail
# media: اختبارات المشغّل والمحرك. webview: شاشة التطبيق وبياناته بعد إعادة التشغيل. لكل مرحلة محاكيها (runtime-app-debug.yml).
phase="${1:?media or webview}"
case "$phase" in media) log=runtime-app-logcat.txt;; webview) log=runtime-webview-logcat.txt;; *) echo "unknown phase: $phase" >&2; exit 2;; esac
trap 'timeout 15s adb logcat -d VantaraRuntime:V AndroidRuntime:E ActivityManager:I TestRunner:I "*:S" > "$log" 2>&1 || true' EXIT
if ! adb logcat -c; then printf '%s\n' 'Unable to clear old logs; still running the required integration test.' >&2; fi
# Render a realistic phone-size surface (360dp x 640dp) on the 2-vCPU hosted runner.
# This changes only the disposable emulator display; never player quality,
# clock budgets, seek requirements or any installed-device behavior.
adb shell wm size 540x960
adb shell wm density 240
adb shell wm size
adb shell wm density
if [ "$phase" = media ]; then
# The VANTARA repository is private: raw.githubusercontent.com/vu1a/VANTARA
# is NOT a public HTTPS fixture, even when the test job can check out the repo.
# Use public, independently hosted samples to exercise the real HTTPS transport.
video_fixture="https://media.w3.org/2010/05/sintel/trailer.mp4"
subtitle_fixture="https://raw.githubusercontent.com/code100x/cms/957546d2e4e3afd0946d5314ebe4fc5e5db53145/public/subs.vtt"
bash android/gradlew -p android :app:connectedDebugAndroidTest \
  -Pandroid.testInstrumentationRunnerArguments.class=com.vantara.runtime.RuntimeAppIntegrationTest,com.vantara.addons.PreparedHttpPlaybackDeviceTest,com.vantara.addons.NativeAddonHttpPlaybackDeviceTest,com.vantara.anime.player.CandidateExternalAudioDeviceTest,com.vantara.anime.player.PlayerStartupDeviceTest \
  "-Pandroid.testInstrumentationRunnerArguments.addonHttpFixtureUrl=$video_fixture" \
  "-Pandroid.testInstrumentationRunnerArguments.addonSubtitleFixtureUrl=$subtitle_fixture" --no-daemon --stacktrace
exit 0
fi
# Same candidate APK throughout: these phases prove bootstrap/UI/process restart,
# not an upgrade from another signed APK. No account authentication is simulated.
export DEBUG_EVIDENCE=runtime-app-webview
mkdir -p "$DEBUG_EVIDENCE"
# Gradle UTP removes its test installation during teardown. Install the exact
# candidate APK again before starting the separate real-WebView acceptance phase.
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am force-stop com.vantara.app.debug
adb shell am start -W -n com.vantara.app.debug/com.vantara.app.MainActivity
node tools/android-debug/webview-proof.mjs baseline
node tools/android-debug/webview-proof.mjs candidate
adb shell am force-stop com.vantara.app.debug
adb shell am start -W -n com.vantara.app.debug/com.vantara.app.MainActivity
node tools/android-debug/webview-proof.mjs restart
