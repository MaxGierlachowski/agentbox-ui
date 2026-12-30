#!/usr/bin/env bash
# Signs the app bundle (Developer ID or ad hoc), then builds the DMG; with a Developer ID it also signs,
# notarizes and staples the DMG.
#
#   scripts/sign-adhoc.sh            after `tauri build --bundles app`
#
# Developer ID (releases): set AGENTBOX_UI_SIGNING_IDENTITY ("Developer ID Application: <Name>
# (<TEAMID>)", in the keychain). To notarize as well, set an App Store Connect API key:
# AGENTBOX_UI_NOTARY_KEY_ID, AGENTBOX_UI_NOTARY_ISSUER and AGENTBOX_UI_NOTARY_KEY_PATH (the .p8 file).
# Without them the DMG is signed but not notarized. Not the APPLE_* names: `tauri build` would sign and
# notarize with those itself, before this script re-signs. docs/releasing.md#desktop-app-macos.
#
# Ad hoc (no AGENTBOX_UI_SIGNING_IDENTITY): a stable identity for local and unsigned builds. macOS remembers
# privacy decisions (microphone, camera, notifications; TCC) per code signature. A plain ad-hoc
# signature is identified by its code hash, which changes with every build, so every new build would ask
# again (or keep a stale "denied"). Here the designated requirement is the bundle identifier only, so
# decisions survive rebuilds.
#
#   AGENTBOX_UI_DESKTOP_IDENTIFIER=…   when the build used another identifier (tauri build --config)
set -euo pipefail
cd "$(dirname "$0")/.."
app="src-tauri/target/release/bundle/macos/Agentbox.app"
id="${AGENTBOX_UI_DESKTOP_IDENTIFIER:-${HERMES_UI_DESKTOP_IDENTIFIER:-$(node -p "require('./src-tauri/tauri.conf.json').identifier")}}"
version="$(node -p "require('./src-tauri/tauri.conf.json').version")"
ent="src-tauri/Entitlements.plist"
identity="${AGENTBOX_UI_SIGNING_IDENTITY:-}"
[[ -d "$app" ]] || { echo "no app bundle at $app (run tauri build --bundles app first)" >&2; exit 1; }

# Inside out: the Node sidecar, the dictation helper, the main executable, then the bundle (hardened runtime + entitlements).
if [[ -n "$identity" ]]; then
  sign=(codesign --force --options runtime --timestamp --entitlements "$ent" --sign "$identity")
  "${sign[@]}" --identifier "$id.node" "$app/Contents/MacOS/node"
  "${sign[@]}" --identifier "$id.dictation" "$app/Contents/MacOS/dictation"
  "${sign[@]}" --identifier "$id" "$app/Contents/MacOS/agentbox-ui-desktop"
  "${sign[@]}" --identifier "$id" "$app"
else
  req="designated => identifier \"$id\""
  sign=(codesign --force --options runtime --entitlements "$ent" --sign -)
  "${sign[@]}" --identifier "$id.node" "$app/Contents/MacOS/node"
  "${sign[@]}" --identifier "$id.dictation" "$app/Contents/MacOS/dictation"
  "${sign[@]}" --identifier "$id" -r="$req" "$app/Contents/MacOS/agentbox-ui-desktop"
  "${sign[@]}" --identifier "$id" -r="$req" "$app"
fi
codesign --verify --strict --verbose=1 "$app"
codesign -d -r- "$app" 2>&1 | grep designated

# DMG: the app and a link to /Applications.
arch="$(uname -m | sed 's/arm64/aarch64/')"
out="src-tauri/target/release/bundle/dmg/Agentbox_${version}_${arch}.dmg"
stage="$(mktemp -d)"; trap 'rm -rf "$stage"' EXIT
cp -R "$app" "$stage/" && ln -s /Applications "$stage/Applications"
mkdir -p "$(dirname "$out")" && rm -f "$out"
hdiutil create -quiet -volname "Agentbox" -srcfolder "$stage" -fs HFS+ -format UDZO -ov "$out"

if [[ -n "$identity" ]]; then
  codesign --force --timestamp --sign "$identity" "$out"
  if [[ -n "${AGENTBOX_UI_NOTARY_KEY_ID:-}" && -n "${AGENTBOX_UI_NOTARY_ISSUER:-}" && -n "${AGENTBOX_UI_NOTARY_KEY_PATH:-}" ]]; then
    # Notarizing the DMG covers the app inside it; stapling lets Gatekeeper check offline.
    xcrun notarytool submit "$out" --key "$AGENTBOX_UI_NOTARY_KEY_PATH" --key-id "$AGENTBOX_UI_NOTARY_KEY_ID" --issuer "$AGENTBOX_UI_NOTARY_ISSUER" --wait --timeout 30m
    xcrun stapler staple "$out"
    spctl -a -vvv -t open --context context:primary-signature "$out"
  else
    echo "warning: DMG signed but not notarized (no AGENTBOX_UI_NOTARY_KEY_ID / AGENTBOX_UI_NOTARY_ISSUER / AGENTBOX_UI_NOTARY_KEY_PATH)" >&2
  fi
fi
echo "dmg: $out ($(du -h "$out" | cut -f1))"
