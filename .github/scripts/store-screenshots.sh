#!/usr/bin/env bash
# Store screenshots from the real app in its demo mode, for every store locale, light and dark.
#   store-screenshots.sh ios <App.app> <out-dir>       iPhone 6.9" and iPad 13" simulators (macOS)
#   store-screenshots.sh ipad <App.app> <out-dir>      not for the store: every tab on three iPad sizes, to check the layout
#   store-screenshots.sh android <app.apk> <out-dir>   the running emulator (adb)
# Output: <out-dir>/<device>/<locale>/<theme>-<n>-<screen>.jpg, the layout of store/screenshots/.
# The screens are opened through the demo deep link (app/src/app/demo.tsx); SCHEME defaults to hermesui.
set -euo pipefail
platform=$1 bin=$2 out=$3
scheme=${SCHEME:-hermesui}
locales=(${LOCALES:-en-US de-DE})
# name|extra query for <scheme>://demo?paseo=on
screens=("board|" "thread|&thread=demo-site" "inbox|&tab=inbox")
themes=(light dark)
wait_s=${WAIT_S:-8}

ios_device() { # <folder> <device type names…>: create a simulator from the first type that exists
  local folder=$1; shift
  local runtime; runtime=$(xcrun simctl list runtimes -j | python3 -c "import json,sys;r=[x for x in json.load(sys.stdin)['runtimes'] if x['platform']=='iOS' and x['isAvailable']];print(r[-1]['identifier'])")
  for type in "$@"; do
    if udid=$(xcrun simctl create "shots-$folder" "$type" "$runtime" 2>/dev/null); then echo "$udid"; return; fi
  done
  echo "no simulator for $folder ($*)" >&2; return 1
}

ios() {
  local bundle; bundle=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$bin/Info.plist")
  shoot_ios() { # <folder> <simulator>
    local folder=$1 udid=$2
    for locale in "${locales[@]}"; do
      xcrun simctl boot "$udid" 2>/dev/null || true
      xcrun simctl bootstatus "$udid" -b >/dev/null
      xcrun simctl spawn "$udid" defaults write -g AppleLanguages -array "${locale%%-*}"
      xcrun simctl spawn "$udid" defaults write -g AppleLocale "${locale/-/_}"
      xcrun simctl shutdown "$udid"
      xcrun simctl boot "$udid"
      xcrun simctl bootstatus "$udid" -b >/dev/null
      xcrun simctl status_bar "$udid" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 \
        --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
      xcrun simctl install "$udid" "$bin"
      mkdir -p "$out/$folder/$locale"
      for theme in "${themes[@]}"; do
        xcrun simctl ui "$udid" appearance "$theme"
        local n=1
        for s in "${screens[@]}"; do
          # A fresh install per shot: on a relaunch the app restores the last demo state (board).
          xcrun simctl uninstall "$udid" "$bundle" 2>/dev/null || true
          xcrun simctl install "$udid" "$bin"
          # A launch argument instead of `simctl openurl`: openurl asks "Open in …?" first (_layout.tsx).
          xcrun simctl launch "$udid" "$bundle" -AgentboxDemo "paseo=on${s#*|}" >/dev/null
          sleep "$wait_s"
          local file="$out/$folder/$locale/$theme-$n-${s%%|*}"
          xcrun simctl io "$udid" screenshot "$file.png" >/dev/null
          sips -s format jpeg -s formatOptions 90 "$file.png" --out "$file.jpg" >/dev/null && rm "$file.png"
          n=$((n + 1))
        done
      done
      xcrun simctl shutdown "$udid"
    done
  }
  if [ "$platform" = ipad ]; then
    # 744 and 834 pt wide: the tablet layout; 1032 pt: the wide one.
    shoot_ios ipad-mini "$(ios_device ipad-mini 'iPad mini (A17 Pro)')"
    shoot_ios ipad-11 "$(ios_device ipad-11 'iPad Pro 11-inch (M5)' 'iPad Pro 11-inch (M4)')"
    shoot_ios ipad-13 "$(ios_device ipad-13 'iPad Pro 13-inch (M5)' 'iPad Pro 13-inch (M4)')"
    return
  fi
  shoot_ios ios-iphone-6.9 "$(ios_device iphone 'iPhone 17 Pro Max' 'iPhone 16 Pro Max')"
  shoot_ios ios-ipad-13 "$(ios_device ipad 'iPad Pro 13-inch (M5)' 'iPad Pro 13-inch (M4)')"
}

android() {
  local aapt; aapt=$(command -v aapt2 || ls -d "$ANDROID_HOME"/build-tools/*/aapt2 | sort -V | tail -1)
  local pkg; pkg=$("$aapt" dump packagename "$bin")
  # The emulator boots slowly on CI; wait until the launcher is idle and close an "isn't responding" dialog.
  adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
  sleep 30
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true
  in_front() {
    for _ in $(seq 1 30); do
      adb shell dumpsys activity activities | grep -E 'ResumedActivity' | grep -q "$pkg" && return 0
      adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true
      sleep 3
    done
    return 1
  }
  adb install -r "$bin"
  adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS || true
  adb shell wm density 480
  adb shell settings put global sysui_demo_allowed 1
  demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
  demo enter
  demo clock -e hhmm 0941
  demo battery -e level 100 -e plugged false
  demo network -e wifi show -e level 4 -e mobile show -e datatype none -e level 4
  demo notifications -e visible false
  for locale in "${locales[@]}"; do
    adb shell cmd locale set-app-locales "$pkg" --locales "$locale"
    mkdir -p "$out/android-phone/$locale"
    for theme in light dark; do
      adb shell cmd uimode night "$([ "$theme" = dark ] && echo yes || echo no)"
      local n=1
      for s in "${screens[@]}"; do
        adb shell am force-stop "$pkg"
        adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true
        adb shell am start -W -a android.intent.action.VIEW -d "'$scheme://demo?paseo=on${s#*|}'" "$pkg"
        if ! in_front; then
          echo "::error::$pkg is not in front after the deep link ($locale, $theme, ${s%%|*})"
          adb shell dumpsys activity activities | grep -E 'ResumedActivity' || true
          adb logcat -d > "$out/logcat.txt" || true
          adb exec-out screencap -p > "$out/failed.png" || true
          exit 1
        fi
        sleep "$wait_s"
        local file="$out/android-phone/$locale/$theme-$n-${s%%|*}"
        adb exec-out screencap -p > "$file.png"
        if command -v convert >/dev/null; then convert "$file.png" -quality 90 "$file.jpg" && rm "$file.png"; fi
        n=$((n + 1))
      done
    done
  done
}

ipad() {
  locales=(de-DE)
  themes=(light)
  screens=(
    "board|&places=1" "thread|&thread=demo-site" "chat|&tab=chat&bot=1" "inbox|&tab=inbox"
    "library|&tab=library" "skill|&tab=library&open=pdf" "add-mcp|&tab=library&dialog=add-mcp" "new-skill|&tab=library&dialog=new-skill"
    "artifacts|&tab=artifacts" "mails|&tab=plugin:mails" "new-chat|&dialog=new-chat"
    "settings-general|&settings=general" "settings-agents|&settings=agents" "settings-plugins|&settings=plugins" "onboarding|&onboarding=1"
  )
  ios
}

"$platform"
