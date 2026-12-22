#!/usr/bin/env bash
# Builds the iPhone app from app/ios (run `npx expo prebuild --platform ios` first).
#
#   ios-build.sh check    unsigned Release build, only checks that the app compiles
#   ios-build.sh upload   signed archive, uploaded to App Store Connect for TestFlight
#
# upload needs APPLE_TEAM_ID, ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 (content of the .p8 file of an
# App Store Connect team key with the Admin role). With IOS_DIST_P12 (base64 of an Apple Distribution
# certificate as .p12), IOS_DIST_PASSWORD and IOS_PROFILE (base64 of an App Store provisioning profile)
# it signs manually; without them Xcode signs automatically, which needs a registered device on the team.
# BUILD_NUMBER becomes CFBundleVersion and has to grow with every upload.
set -euo pipefail
cd "$(dirname "$0")/../../app/ios"

workspace=$(ls -d *.xcworkspace | head -1)
scheme=${workspace%.xcworkspace}
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${BUILD_NUMBER:-1}" "$scheme/Info.plist"
build=(-workspace "$workspace" -scheme "$scheme" -configuration Release -destination generic/platform=iOS -quiet)

if [ "${1:-check}" = check ]; then
  xcodebuild "${build[@]}" CODE_SIGNING_ALLOWED=NO build
  exit
fi

key="$RUNNER_TEMP/AuthKey_$ASC_KEY_ID.p8"
printf '%s\n' "$ASC_KEY_P8" > "$key"
auth=(-allowProvisioningUpdates -authenticationKeyPath "$key" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
archive="$RUNNER_TEMP/$scheme.xcarchive"

if [ -n "${IOS_DIST_P12:-}" ] && [ -n "${IOS_PROFILE:-}" ]; then
  # Manual signing: an Apple Distribution certificate and an App Store profile. Automatic signing would
  # first need a development profile, and Apple creates none for a team without registered devices.
  kc="$RUNNER_TEMP/ios-signing.keychain-db"; kcpw=$(openssl rand -hex 16)
  security create-keychain -p "$kcpw" "$kc"
  security set-keychain-settings -lut 3600 "$kc"
  security unlock-keychain -p "$kcpw" "$kc"
  printf '%s' "$IOS_DIST_P12" | base64 -d > "$RUNNER_TEMP/dist.p12"
  if ! security import "$RUNNER_TEMP/dist.p12" -k "$kc" -P "$IOS_DIST_PASSWORD" -T /usr/bin/codesign 2>/dev/null; then
    # macOS' importer only reads the legacy PKCS12 format (3DES, SHA-1 MAC). A .p12 exported with
    # OpenSSL 3 defaults (AES, SHA-256 MAC) fails with "MAC verification failed", so re-wrap it once with
    # the same password. The key stays in RUNNER_TEMP and is deleted right after.
    ossl=/opt/homebrew/opt/openssl@3/bin/openssl; [ -x "$ossl" ] || ossl=openssl
    export IOS_DIST_PASSWORD
    if ! "$ossl" pkcs12 -in "$RUNNER_TEMP/dist.p12" -passin env:IOS_DIST_PASSWORD -noout 2>/dev/null; then
      rm -f "$RUNNER_TEMP/dist.p12"
      echo "::error::IOS_DIST_P12 cannot be opened with IOS_DIST_PASSWORD (also not with OpenSSL): wrong password or damaged base64"
      exit 1
    fi
    echo "IOS_DIST_P12 is in the OpenSSL 3 format; converting it to the legacy format for the keychain"
    (umask 077
     "$ossl" pkcs12 -in "$RUNNER_TEMP/dist.p12" -passin env:IOS_DIST_PASSWORD -nodes -out "$RUNNER_TEMP/dist.pem"
     "$ossl" pkcs12 -export -legacy -in "$RUNNER_TEMP/dist.pem" -passout env:IOS_DIST_PASSWORD -out "$RUNNER_TEMP/dist.p12")
    rm -f "$RUNNER_TEMP/dist.pem"
    security import "$RUNNER_TEMP/dist.p12" -k "$kc" -P "$IOS_DIST_PASSWORD" -T /usr/bin/codesign
  fi
  rm "$RUNNER_TEMP/dist.p12"
  security set-key-partition-list -S apple-tool:,apple: -s -k "$kcpw" "$kc" > /dev/null
  security list-keychains -d user -s "$kc" $(security list-keychains -d user | tr -d '"')
  profile="$RUNNER_TEMP/app-store.mobileprovision"
  printf '%s' "$IOS_PROFILE" | base64 -d > "$profile"
  security cms -D -i "$profile" > "$RUNNER_TEMP/profile.plist"
  uuid=$(/usr/libexec/PlistBuddy -c 'Print :UUID' "$RUNNER_TEMP/profile.plist")
  mkdir -p ~/Library/MobileDevice/Provisioning\ Profiles
  cp "$profile" ~/Library/MobileDevice/Provisioning\ Profiles/"$uuid".mobileprovision
  bundle_id=$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$RUNNER_TEMP/profile.plist" | cut -d. -f2-)
  # Only the app target: on the command line the settings would reach the Pods targets too, which take
  # no profile. xcodeproj comes with CocoaPods.
  ruby -rxcodeproj -e '
    project = Xcodeproj::Project.open(ARGV[0])
    project.targets.find { |t| t.name == ARGV[1] }.build_configurations.each do |c|
      c.build_settings.merge!("CODE_SIGN_STYLE" => "Manual", "DEVELOPMENT_TEAM" => ARGV[2],
        "CODE_SIGN_IDENTITY" => "Apple Distribution", "CODE_SIGN_IDENTITY[sdk=iphoneos*]" => "Apple Distribution",
        "PROVISIONING_PROFILE_SPECIFIER" => ARGV[3])
    end
    project.save' "$scheme.xcodeproj" "$scheme" "$APPLE_TEAM_ID" "$uuid"
  xcodebuild "${build[@]}" -archivePath "$archive" archive
  signing="<key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key><dict><key>$bundle_id</key><string>$uuid</string></dict>"
else
  xcodebuild "${build[@]}" "${auth[@]}" -archivePath "$archive" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic archive
  signing="<key>signingStyle</key><string>automatic</string>"
fi

cat > "$RUNNER_TEMP/export.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  $signing
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
EOF

xcodebuild -exportArchive "${auth[@]}" -archivePath "$archive" -exportOptionsPlist "$RUNNER_TEMP/export.plist" -exportPath "$RUNNER_TEMP/export"
echo "Build $BUILD_NUMBER uploaded. It shows up in TestFlight once App Store Connect has processed it."
