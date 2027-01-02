#!/usr/bin/env bash
# The box's browser screen (ADR 0059) in a release APK on the running emulator, against a throwaway backend on this
# runner (box-browser-smoke.yml: its own data dir and iroh identity, nothing of a real box). Pairs through the deep
# link, then opens the screen through hermesui://box-browser and goes in and out of it every way there is: Done,
# the back button, reload, background and back, again and again, and with the backend gone. Fails when the app
# crashes or is not in front; logcat, the crash buffer, tombstones and screenshots go to <out-dir>.
#   box-browser-smoke.sh <app.apk> <out-dir>
# Env: PAIR_LINK (the backend's pairing link), BACKEND_PID_FILE (to take the backend away), SCHEME (hermesui).
set -uo pipefail
apk=$1 out=$2
scheme=${SCHEME:-hermesui}
mkdir -p "$out"
aapt=$(command -v aapt2 || ls -d "$ANDROID_HOME"/build-tools/*/aapt2 | sort -V | tail -1)
pkg=$("$aapt" dump packagename "$apk")
step=0

collect() {
  adb logcat -d -b all > "$out/logcat.txt" 2>/dev/null || true
  adb logcat -d -b crash > "$out/crash.txt" 2>/dev/null || true
  adb shell dumpsys dropbox --print data_app_crash data_app_native_crash system_app_native_crash > "$out/dropbox.txt" 2>/dev/null || true
  adb root >/dev/null 2>&1 && sleep 2 && adb pull /data/tombstones "$out/tombstones" >/dev/null 2>&1 || true
  adb shell dumpsys webviewupdate > "$out/webview.txt" 2>/dev/null || true
}
fail() {
  echo "::error::$*"
  adb exec-out screencap -p > "$out/failed.png" 2>/dev/null || true
  collect
  echo "--- crash buffer ---"; cat "$out/crash.txt"
  echo "--- fatal lines ---"; grep -E 'FATAL EXCEPTION|Fatal signal|AndroidRuntime|DEBUG   :|libc    :|Abort message|ReactNativeJS' "$out/logcat.txt" | head -150
  exit 1
}
shot() { adb exec-out screencap -p > "$out/$(printf %02d "$step")-$1.png" 2>/dev/null || true; }
pid() { adb shell pidof "$pkg" | tr -d '\r'; }
in_front() { adb shell dumpsys activity activities | grep -E 'ResumedActivity' | grep -q "$pkg"; }
# After every step: the same process, no crash, the app in front (unless the step left it in the background).
check() { # <name> [background]
  step=$((step + 1))
  sleep "${WAIT_S:-6}"
  shot "$1"
  [ -n "$(adb logcat -d -b crash 2>/dev/null)" ] && fail "the app crashed at step $step ($1)"
  [ "$(pid)" = "$first_pid" ] || fail "the app's process is gone or new at step $step ($1): was $first_pid, now '$(pid)'"
  [ "${2:-}" = background ] || in_front || fail "the app is not in front at step $step ($1)"
  echo "ok $step $1"
}
# Taps the first view whose content-desc, resource-id or text matches <regex> (accessibilityLabel / testID).
tap() {
  for _ in 1 2 3 4 5; do
    if adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > "$out/ui.xml" 2>/dev/null; then
      xy=$(python3 -I - "$1" "$out/ui.xml" <<'PY'
import re, sys
import xml.etree.ElementTree as ET
want = re.compile(sys.argv[1])
for n in ET.parse(sys.argv[2]).iter('node'):
    if any(want.search(n.get(k) or '') for k in ('content-desc', 'resource-id', 'text')):
        x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds')))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY
)
      if [ -n "$xy" ]; then adb shell input tap $xy; return 0; fi
    fi
    sleep 2
  done
  fail "nothing to tap for /$1/ (see ui.xml)"
}
open_browser() { adb shell am start -W -a android.intent.action.VIEW -d "'$scheme://box-browser'" "$pkg" >/dev/null; }

adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true
adb shell getprop ro.build.version.release | sed 's/^/android /'
adb shell dumpsys webviewupdate | grep -E 'Current WebView package|versionName' | head -3 || true
adb install -r "$apk" >/dev/null || fail "install failed"
adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS || true
adb logcat -c -b all || true

# Pair with the backend on this runner: the deep link pairs right away (app/src/app/pair.tsx).
query=${PAIR_LINK#*#}
adb shell am start -W -a android.intent.action.VIEW -d "'$scheme://pair?$query'" "$pkg" >/dev/null
first_pid=""
for _ in $(seq 1 20); do first_pid=$(pid); [ -n "$first_pid" ] && break; sleep 1; done
[ -n "$first_pid" ] || fail "the app did not start"
paired=""
for _ in $(seq 1 40); do
  if node bin/agentbox-ui.mjs status 2>/dev/null | grep -q '(iroh'; then paired=1; break; fi
  sleep 3
done
[ -n "$paired" ] || fail "the app did not pair with the backend"
check paired

open_browser;              check open
tap 'Done|Fertig';         check done
open_browser;              check open-again
adb shell input keyevent 4; check back
open_browser;              check open-for-reload
tap 'Reload|Neu laden';    check reload
tap 'Reload|Neu laden';    check reload-again
adb shell input keyevent 3; check home background
sleep 65                   # longer than BACKGROUND_MS: the screen lets go of the proxy and control
check background-long background
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; check return
tap 'Done|Fertig';         check done-after-return
for i in 1 2 3 4 5; do
  open_browser; WAIT_S=3 check "open-$i"
  if [ $((i % 2)) = 0 ]; then adb shell input keyevent 4; else tap 'Done|Fertig'; fi
  WAIT_S=2 check "close-$i"
done
# Twice in a row without waiting, and a deep link while it is already open.
open_browser; open_browser; check open-twice
adb shell input keyevent 4; check back-twice

# The backend goes away: the screen shows the box as unreachable, the app stays.
if [ -n "${BACKEND_PID_FILE:-}" ] && [ -f "$BACKEND_PID_FILE" ]; then
  kill "$(cat "$BACKEND_PID_FILE")" 2>/dev/null || true
  sleep 5
  open_browser;              WAIT_S=15 check open-offline
  tap 'Reload|Neu laden';    WAIT_S=10 check reload-offline
  tap 'Done|Fertig';         check done-offline
fi

collect
echo "box browser smoke test passed ($step steps)"
