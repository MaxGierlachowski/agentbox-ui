#!/usr/bin/env bash
# On a running emulator: the unpaired app opens on a QR code that a scanner can read. Screenshot in shots/.
set -euo pipefail
mkdir -p shots
adb shell wm size 1920x1080
adb shell wm density 160
adb install -r dist/*.apk
adb logcat -c
adb shell am start -W -n "$PACKAGE_NAME/io.mxgi.agentbox.car.SettingsActivity"
for _ in $(seq 1 24); do
  sleep 5
  adb exec-out screencap -p > shots/qr.png
  text=$(zbarimg --quiet --raw shots/qr.png || true)
  # The code carries a one-time secret: say that it is right, never what it is.
  if [[ "$text" == "https://maxgierlachowski.github.io/agentbox-ui/car/#car="*"&s="* ]]; then echo "QR code is on screen and readable"; exit 0; fi
done
adb logcat -d -t 400 > shots/logcat.txt
echo "::error::no readable QR code on screen after two minutes"
exit 1
