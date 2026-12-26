# Releasing

Two kinds of release: an **Agentbox release** `vX.Y.Z` (backend, web app and desktop app, on GitHub
Releases; [below](#release-vxyz)), and the **phone app** in Google Play and the App Store under **your
own** accounts (the rest of this document). Nothing here needs a service of the project: every account,
key and listing is yours.

Related: [app.md](app.md) (build, signing, pairing, push) ·
[secrets-and-state.md](secrets-and-state.md) (what to back up) · [`store/`](../store/README.md)
(listing texts, review notes, privacy answers, graphics) · [`CHANGELOG.md`](../CHANGELOG.md).

> Facts about store rules were checked on 2026-11-19. Stores change their rules often; check the
> linked pages again before the first upload.

## Release vX.Y.Z

One version for everything in the repository (semver; pre-releases `X.Y.Z-rc.N`). From `main`:

1. **Version** (the release tarball refuses a mismatch between the first two):
   - `package.json` and `server/package.json` (`version`);
   - `desktop-app/src-tauri/tauri.conf.json`, `desktop-app/src-tauri/Cargo.toml` and
     `desktop-app/package.json`.

   Then `npm install --package-lock-only` (root and `desktop-app/`) and `cargo update -p agentbox-ui-desktop`
   (or a build) so `package-lock.json` and `Cargo.lock` agree. `app/version.json` is the phone app's
   store line (version + build, shown in its Settings → About; web and desktop show the release); raise it only when a phone build ships
   ([Version and build number](#3-version-and-build-number)).
2. **`CHANGELOG.md`:** turn the top section into `## X.Y.Z – YYYY-MM-DD` (add "(pre-release)" for an
   rc); mark changes that need a backend update ("**Backend changed.**"). Add the same version and date at the top of
   `app/src/lib/changelog.ts` with a few short lines for users (new, configurable, fixed; German and English):
   Settings → About shows them, and `npm run test:app` fails without them.
3. **Check:** `npm run verify`, `npm run test:ui`, `npm run release:tarball` (its smoke test serves the
   unpacked tarball at `/` and below `/hermes`).
4. **Tag and push:** `git tag vX.Y.Z && git push origin vX.Y.Z`. `.github/workflows/release.yml` runs the
   backend checks, builds and attaches to the GitHub Release of the tag (created as a draft
   pre-release if missing):
   - `agentbox-ui-X.Y.Z.tgz` + `.sha256`: backend + the prebuilt web app (`app/dist-web`),
     [agentbox.md](agentbox.md#release-tarball);
   - `agentbox-ui-web-X.Y.Z.zip` + `.sha256`: the static web app for any host, base path `/` (another
     path: `node app/scripts/web-base.mjs <dir> /path`).
5. **Desktop app:** the `dmg` job of `release.yml` builds it on a macOS runner (Apple silicon, signed
   with the Developer ID and notarized, [Desktop app (macOS)](#desktop-app-macos)) and attaches `Agentbox-vX.Y.Z-aarch64.dmg` and its `.sha256` to the same draft, the asset
   name agentbox's installer pins. With the updater key set up it also attaches the signed self-update files
   (`Agentbox-vX.Y.Z-aarch64.app.tar.gz`, `.sig`, `latest.json`; [desktop-app-updates.md](desktop-app-updates.md)). To build it by hand on a Mac with Node 24, Rust and Xcode's command
   line tools:

   ```bash
   cd desktop-app && npm ci && npm run build     # web export, sidecar, tauri build, sign-adhoc.sh → DMG
   f=Agentbox-vX.Y.Z-aarch64.dmg
   cp "src-tauri/target/release/bundle/dmg/Agentbox_X.Y.Z_aarch64.dmg" "$f"
   shasum -a 256 "$f" > "$f.sha256"
   gh release upload vX.Y.Z "$f" "$f.sha256" --clobber
   ```

   Install it once from the DMG and check pairing, the built-in backend, a voice message and a
   notification ([desktop-app.md](desktop-app.md)).
6. **Publish:** edit the draft (notes from `CHANGELOG.md`; keep *pre-release* for an rc) and publish.
   GitHub Pages already serves `main`'s web app. Publishing is what backends see: git checkouts find the
   release in their daily check (inbox entry) and `agentbox-ui update` installs it
   ([self-hosting.md](self-hosting.md#updating), [ADR 0039](decisions/0039-updating-a-self-hosted-backend.md)); a
   draft is invisible to them. The GitHub "pre-release" box does not matter, the version does: `X.Y.Z-rc.N`
   reaches only backends with `AGENTBOX_UI_UPDATE_PRERELEASE=on`. Publishing a `vX.Y.Z`
   release also offers it to the installed desktop apps (`.github/workflows/desktop-update.yml`, once the updater
   key is set up).

The phone app keeps its own tag `app-vX.Y.Z` for store builds (below, [Version and build
number](#3-version-and-build-number)); tag it on the same commit when the phone app is part of the
release. Pre-releases of the desktop app up to 0.4.0 were tagged `desktop-spike-N`.

## 0. Decide first (cannot be changed later)

| Decision | Where | Why it is permanent |
|---|---|---|
| **App id** (`AGENTBOX_UI_APP_ID`, e.g. `com.example.hermesui`) | `app/.env` | Play package names and iOS bundle ids are permanent once uploaded. A different id is a different app: users reinstall, reviews and installs start from zero. Use reverse DNS of a domain you own. The default `app.hermesui.mobile` is fine for local builds, but you do not own `hermesui.app`. |
| **Store name** | `AGENTBOX_UI_APP_NAME`, `store/metadata/ios/*/name.txt`, `store/metadata/android/*/title.txt` | The name can change later, but the first one shapes the listing. See [Naming](#naming). |
| **Upload key** | `app/.secrets/` | Updates must be signed with it. With Play App Signing a lost upload key can be reset through Google support, but the old key is still what installed APKs outside Play check. Back it up now ([secrets-and-state.md](secrets-and-state.md)). |

Changing the app id later also means the sideloaded APKs (the `mobile-app-v0.x` / `app-v0.x` pre-releases) cannot update
to the store version: uninstall them first.

## Naming

"Hermes" and "Hermes Agent" are Nous Research's names. As of 2026-11-19:

- **Nous Research has its own app, "Hermes Mobile"** (beta via TestFlight / Firebase since ~2026-10-30,
  not in the public stores yet). Do not use "Hermes Mobile" and do not look official.
- More than ten third-party clients exist, several with the pattern "… for Hermes Agent" (App Store:
  "Hermes Client for Hermes Agent", "Companion for Hermes Agent", "ERMIS - Client for Hermes", "Hermex",
  "HermesPilot", "Hermes Conduit", "Hermes HQ"; Play: "Hermes Agent WebUI", "Pomelu for Hermes Agent",
  "Hermes-Relay", "Hermes Mobile: AI Agent Leash", …). Apple lets the pattern through.
- The name "Agentbox" is not unique (checked 2026-12-22): the App Store has "Agentbox: AI Agent Inbox", an
  unrelated inbox for coding agents, and Google Play has several apps called "AgentBox". Our titles keep the
  "for Hermes Agent" suffix. The npm name `agentbox-ui` is taken (an empty placeholder
  from 2024), so the backend is not published to npm under that name.
- Other risks: "HERMES" is a famous mark of Hermès International, there is a pending US application
  "HERMES" for AI chatbot software (class 9/42), and React Native's JavaScript engine is called Hermes.
- Apple 4.1 / 5.2.1 and Google's impersonation policy forbid implying an affiliation.

**Recommendation:** an own product name as the title, "for Hermes Agent" only in the subtitle /
short description, and in every listing: *"Unofficial client. Not affiliated with or endorsed by Nous
Research."* (already in `store/metadata/`). Check the name in the USPTO, EUIPO (TMview) and WIPO
databases before you settle on it. Renaming the repo or the app is a separate decision.

## 1. Accounts

### Apple Developer Program (US$99 / year)

- **Individual:** enrol with your Apple Account and an ID check; your legal name is shown as the seller.
  No D-U-N-S number needed. Good for a personal project.
- **Organisation:** needs a legal entity, a **D-U-N-S number** (free, takes days to weeks), a domain
  e-mail address and a public website. The company name is shown as the seller.
- **EU Digital Services Act:** App Store Connect asks whether you are a *trader*. As an individual
  trader your address, phone and e-mail are shown on EU product pages; as a non-trader nothing is shown,
  but you may not act commercially.
- Then: Certificates, Identifiers & Profiles → **Identifiers** → register the bundle id
  (`AGENTBOX_UI_APP_ID`) with the capabilities **Push Notifications** and, if you use verified links,
  **Associated Domains**. Note the **Team ID** (Membership page) → `AGENTBOX_UI_APPLE_TEAM_ID`.

### Google Play Console (US$25 once)

- **Personal account:** identity check with an ID and a card in your name. Accounts created after
  2023-11-13 must run a **closed test with at least 12 testers who stay opted in for 14 consecutive
  days** before applying for production. Plan about three weeks for the first launch. Organisation
  accounts (D-U-N-S) are exempt.
- Create the app (name, default language, app or game: app, free).
- **Play App Signing** is mandatory for app bundles: Google keeps the app signing key, you upload with
  your **upload key** = the keystore in `app/.secrets/`. On first upload, choose "Use Google-
  generated key".

### Firebase (optional: push with the app closed)

1. console.firebase.google.com → new project (no Analytics needed).
2. Add an **Android app** with the package name `AGENTBOX_UI_APP_ID` → download `google-services.json`
   → keep it in `app/.secrets/` and set `GOOGLE_SERVICES_JSON` to its path.
3. Project settings → Service accounts → **Generate new private key** → keep the JSON outside the repo
   and set `AGENTBOX_UI_FCM_SERVICE_ACCOUNT` for the backend.
4. iOS (later): FCM can deliver to iOS through APNs: upload an APNs auth key (.p8, from the Apple
   developer account) in Firebase → Cloud Messaging, add an iOS app and set `GOOGLE_SERVICES_PLIST`.
5. **App Distribution** (optional): distribute APKs to testers without Play: Firebase → App
   Distribution → upload `dist/*-arm64-v8a.apk`.

## 2. Files and keys: what goes where

| What | Where it lives (never in git) | Used by |
|---|---|---|
| Upload keystore + `keystore.properties` | `app/.secrets/` | Gradle release signing |
| Play service account JSON | `app/.secrets/play-service-account.json` | `eas submit`, CI upload |
| App Store Connect API key (.p8 + key id + issuer id) | `app/.secrets/AuthKey_<id>.p8` | `eas submit`, Xcode/Transporter |
| `google-services.json` | `app/.secrets/`, path in `GOOGLE_SERVICES_JSON` | app build (FCM) |
| Firebase service account | outside the repo, `AGENTBOX_UI_FCM_SERVICE_ACCOUNT` | backend (sends push) |
| App identity | `app/.env` (from `.env.example`) | `app.config.ts` |

`scripts/export-secrets.sh` puts all of these into one encrypted backup.

### GitHub Actions secrets (optional, for CI releases)

`.github/workflows/android.yml` builds on a tag `app-v*`. Without secrets it produces
debug-signed artifacts; with them it signs, attaches the files to a draft pre-release and uploads the
AAB to Play's internal track:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -i app/.secrets/release.keystore` |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | from `keystore.properties` |
| `PLAY_SERVICE_ACCOUNT_JSON` | Play Console → Setup → API access → service account with "Release to testing tracks" |
| `GOOGLE_SERVICES_JSON` | content of `google-services.json` |
| `ANALYTICS_CLIENT_SECRET` | secret of OpenPanel's write client "App" of the project Agentbox (`android.yml` and `ios.yml`; without it the build sends no usage data, [analytics.md](analytics.md)) |

Repository **variables**: `AGENTBOX_UI_APP_ID`, `AGENTBOX_UI_APP_NAME`, `AGENTBOX_UI_LINK_HOST`, `AGENTBOX_UI_LINK_PATH`,
`ANALYTICS_URL` (default `https://analytics.hosting.home.mxgi.io/api`).

## 3. Version and build number

One place: [`app/version.json`](../app/version.json) — `version` (shown to users,
`0.3.0`) and `build` (Android `versionCode`, iOS `CFBundleVersion`; must grow with every upload).
Raise both for a release, add a section to `CHANGELOG.md`, tag `app-vX.Y.Z` (until 0.3.0 the tags were
`mobile-app-vX.Y.Z`, before the folder was renamed to `app/`).
EAS cloud builds keep their own counter (`appVersionSource: remote`, `autoIncrement` in the production
profile); after the first EAS build run `eas build:version:set` once to start it at `build`.

## 4. Build

Prerequisites: `scripts/bootstrap.sh --mobile` ([development.md](development.md)).

### Android (local, recommended)

```bash
cd app
npm run release:android     # Rust lib → prebuild → AAB + one APK per ABI → dist/ (+ SHA-256 list)
```

Check the signature: `keytool -printcert -jarfile dist/agentbox-ui-<v>-<b>-arm64-v8a.apk` must show your
upload key (SHA-256 also in `store/templates/` for `assetlinks.json`).

### iOS (local, Xcode)

```bash
cd app
npm run iroh:ios
npx expo prebuild --platform ios --clean && (cd ios && pod install)
open ios/AgentboxUI.xcworkspace   # Signing & Capabilities: your team; Product → Archive → Distribute
```

Uploads need Xcode 26+ with the iOS 26 SDK (Apple's rule since 2026-04-28), from April 2027 the iOS 27 SDK. CI builds with Xcode 27.

### iOS (CI)

`.github/workflows/ios.yml` builds on a macOS runner: unsigned compile check for every change on main and for pull requests that touch more than screens and tests (those are bundled for iOS in `ci.yml`), signed archive
uploaded to TestFlight for a tag `app-v*` or a manual start. It needs the variable `APPLE_TEAM_ID` and the secrets
`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (team key with the Admin role, so Xcode manages certificates and
profiles itself). The CI uses the workflow run number as `CFBundleVersion`, not `version.json`.
After an upload `.github/workflows/testflight-feed.yml` waits for Apple and announces the build to installed TestFlight
copies ([app-updates.md](app-updates.md#testflight-file)); keep the workflow name `iOS`, it listens to it.

### EAS (Expo's cloud builder, optional)

`app/eas.json` has profiles `development` (dev client), `preview` (internal APK) and
`production` (AAB / App Store archive). The native Rust library is built on the build machine by the
`eas-build-post-install` hook (`scripts/eas-build-post-install.sh`, installs rustup + targets). Untested
in the cloud so far; `eas build --local` runs the same steps on your machine.

```bash
npm i -g eas-cli && eas login && eas init          # writes the project id → EAS_PROJECT_ID
eas build -p android --profile production
eas submit -p android --profile production         # needs the Play service account JSON
```

## 5. First upload

### Google Play

1. Play Console → your app → **Test and release → Internal testing** → create release → upload
   `dist/agentbox-ui-<v>-<b>.aab` → release notes from `store/metadata/ios/<locale>/release_notes.txt`.
2. **App content** (all required before review): privacy policy URL
   (`https://<you>.github.io/agentbox-ui/privacy/`), app access (→ `store/review-notes.md`: "Try the
   demo" needs no login), ads: no, content rating questionnaire, target audience (18+ or 13+; not for
   children), data safety (→ `store/play/data-safety.md`), government app: no, financial features: no,
   health: no, **foreground service permissions** (→ `store/play/foreground-service.md`, with the video).
3. **Store listing**: texts from `store/metadata/android/`, icon `store/graphics/icon-512.png`, feature graphic
   `store/graphics/feature-graphic.png`, phone + tablet screenshots `store/screenshots/` (or run the Store listing workflow).
4. Closed testing (personal accounts): a track with ≥ 12 testers (a Google Group or e-mail list),
   14 days continuously opted in, then **Apply for production**.

### App Store

1. App Store Connect → Apps → **+** → new app: platform iOS, name, primary language, bundle id, SKU.
2. **App Privacy**: answers in `store/apple/app-privacy.md` (support chat and opt-in usage data, [analytics.md](analytics.md)); privacy policy URL.
3. **Export compliance**: the iroh library brings its own TLS 1.3 / QUIC (rustls) = standard algorithms
   outside Apple's OS. Answer *uses encryption: yes → standard algorithms*; App Store Connect then wants
   the **French encryption declaration** only if the app is offered in France (or leave France out).
   Answered for io.mxgi.agentbox (France excluded): App Store Connect requires no documents, so the build sets
   `ITSAppUsesNonExemptEncryption = NO` (`AGENTBOX_UI_IOS_NON_EXEMPT_ENCRYPTION=false`, the default) and this
   is answered once per app, not per build. Details and the US self-classification question:
   `store/apple/app-privacy.md`.
4. Archive in Xcode → Distribute App → App Store Connect (or Transporter) → **TestFlight**: internal
   testers (up to 100, no review) right away; external testers after a short beta review.
5. **App Review**: review notes from `store/metadata/ios/review_notes.txt`. The app needs a self-hosted backend, so
   reviewers use **Try the demo** on the first screen. Guideline 2.1 says a demo mode "in lieu of a
   demo account" needs Apple's prior approval: ask in the notes (text prepared), and be ready to offer
   a demo backend if they insist.

### Store listing upload

The texts, screenshots and graphics in `store/` are uploaded by the manual workflow **Store listing**
(`.github/workflows/store.yml`: store, `all`/`texts`/`screenshots`, and a dry run, which is the default). It uses the
action [`store-listing`](https://github.com/MaxGierlachowski/app-kit/tree/main/actions/store-listing) of app-kit, whose
README explains the folder; it only sends what differs. For Apple it fills the version that is being prepared (creates it
if there is none: version string from `app/version.json`), app information, categories, content rights, age rating and App
Review information; for Google Play it saves texts, contact, icon, feature graphic and phone screenshots in one edit.
Settings that are not texts are in `store/store.json`. Screenshots go in `store/screenshots/<device>/<locale>/` (by name,
`dark-…` last); a locale without a folder keeps what the store has. The manual workflow **Store screenshots** takes them
from the real app in its demo mode (simulators and an Android emulator, every locale, light and dark) and leaves them as an
artifact in that layout. The upload selects no build, submits nothing for review and touches no release track. Not covered
by the APIs and done in the browser: App Privacy (Apple), App content (Play), export compliance documentation (Apple).

## 6. Store-specific details

### Foreground service (Android)

"Stay connected in the background" runs a foreground service while the agent works on a chat (default)
or always. Type **`dataSync`** by default (Play: "transfer data between device and network"; Android 15+
limits it to 6 h per 24 h, the service stops itself at the limit and restarts with the next app
start). Alternatives via `AGENTBOX_UI_FGS_TYPE`: `remoteMessaging` (no time limit, but Google describes it
as message continuity between devices) or `specialUse` (free-text subtype, reviewed strictly). The
declaration text and the video shot list are in `store/play/foreground-service.md`. Without the service,
or if Google rejects it: push through FCM.

### Permissions

| Permission | Why | Asked |
|---|---|---|
| Camera | scan the pairing QR code, photos for a chat | on first scan |
| Microphone | voice messages | on first recording |
| Photos | attach images (Android uses the system photo picker: no storage permission) | iOS on first pick |
| Notifications | replies and approvals | Settings → test notification |
| Foreground service (dataSync) | keep-alive, see above | — |
| iOS local network | direct connection when backend and phone share a network | on the first direct path |

No "Nearby devices" permission: at target SDK 36 local network access needs none. Android 17
(target 37, expected as Play requirement around August 2027) blocks LAN access without the new runtime
permission `ACCESS_LOCAL_NETWORK`; the relay path keeps working without it. Blocked on purpose:
storage, overlay, background media playback, biometrics.

### Verified pairing links (optional)

Pairing links are `https://<ui-host>/<path>/#iroh=…`. To open them in the app without a chooser
(Android App Links, iOS Universal Links) you need a domain whose **root** you control:
`/.well-known/assetlinks.json` and `/.well-known/apple-app-site-association` (templates in
`store/templates/`). A GitHub *project* page (`<you>.github.io/agentbox-ui`) cannot serve the root, a
custom domain can. Then set `AGENTBOX_UI_VERIFIED_LINK_HOST`.

## 7. Release checklist

- [ ] `app/version.json`: version + build raised; `CHANGELOG.md` section
- [ ] `npm run verify` and `npm run test:ui` green
- [ ] `npm run release:android` → AAB + APKs signed with the upload key
- [ ] Demo mode checked on a phone (pairing screen → Try the demo)
- [ ] Tag `app-vX.Y.Z`, push; pre-release with APKs + AAB + SHA-256 list
- [ ] Play: internal → closed → production; App Store: TestFlight → review

## Desktop app (macOS)

The desktop app ([desktop-app.md](desktop-app.md)) ships as a DMG for Apple silicon, **signed with a
Developer ID and notarized** by the `dmg` job of `release.yml` ([Release vX.Y.Z](#release-vxyz)). It opens
with a double click, without Gatekeeper's warning.

1. **Developer ID**: certificate "Developer ID Application" (developer.apple.com → Certificates; only the
   Account Holder can create it). Identity e.g. `Developer ID Application: <Name> (<TEAMID>)`.
2. **CI secrets**: `MACOS_DEVELOPER_ID_P12` (base64 of the certificate with its private key as .p12) and
   `MACOS_DEVELOPER_ID_PASSWORD`. Notarization uses the App Store Connect key that the iOS upload uses
   (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`). Without the certificate secrets the job falls back to
   the ad-hoc signature.
3. **What happens**: `scripts/sign-adhoc.sh` signs the Node sidecar, the executable and the bundle with
   the hardened runtime and `Entitlements.plist` (JIT, microphone, camera), builds the DMG, signs it,
   notarizes it with `notarytool` and staples the ticket. By hand on a Mac with the certificate in the
   keychain: `AGENTBOX_UI_SIGNING_IDENTITY="Developer ID Application: …"` plus `AGENTBOX_UI_NOTARY_KEY_ID`,
   `AGENTBOX_UI_NOTARY_ISSUER`, `AGENTBOX_UI_NOTARY_KEY_PATH` (the .p8), then `npm run build` in
   `desktop-app/`. Not the `APPLE_*` names: `tauri build` would sign and notarize with those itself.
   The first Developer ID build replaces the ad-hoc identity: users are asked once more for
   microphone, camera, notifications and Keychain access; after that the decisions stay across updates
   (same Team ID + identifier).
4. **Check**: `spctl -a -vvv -t open --context context:primary-signature Agentbox-vX.Y.Z-aarch64.dmg`
   and `spctl -a -vvv "Agentbox.app"` say "Notarized Developer ID".
5. **Universal binary** (Intel + Apple silicon): `rustup target add x86_64-apple-darwin`,
   `tauri build --target universal-apple-darwin`, and a universal Node binary for the sidecar
   (`lipo -create` of the arm64 and x64 builds).
6. **Updates**: Tauri's updater plugin with a signed archive and its `latest.json`; wired up, switched on by the maintainer's
   one-time key setup ([desktop-app-updates.md](desktop-app-updates.md#setup-once-maintainer)). After
   switching to a Developer ID, keep `scripts/updater-artifacts.mjs` after the final signing step.


