# Update prompts of the phone app

The native iOS and Android app tells the user when a newer version is there for the way **this copy** was installed.
The web app, the desktop app ([desktop-app-updates.md](desktop-app-updates.md)) and the backend
([self-hosting.md](self-hosting.md#updating)) have their own hints; the car app has none.

| Installed from | Newest version from | What the user sees |
|---|---|---|
| Google Play (internal testing or production) | Play In-App Updates, flexible | Google's dialog; after the download our sheet offers the restart |
| TestFlight | `testflight.json` (below), higher build number | our sheet; *Aktualisieren* opens TestFlight |
| App Store | Apple's lookup for the user's storefront, higher version | our sheet; *Aktualisieren* opens the App Store. Not published = empty answer = nothing |
| anything else (APK from GitHub, `adb`, Xcode, ad hoc, simulator) | – | nothing, and nothing is contacted |

## Rules

- Looks on start and on every return to the app (at most every 15 minutes), once a backend is paired; not in the demo.
- Any answer keeps that version quiet for 24 hours (`hk_app_update_later` in AsyncStorage). A newer one asks again.
- Asks only in a quiet moment: not over the pairing, onboarding, tour, camera or a picker, an open sheet or keyboard,
  unsent text, attachments, recordings or plugin edits, nor while the backend hint or the usage-data question is open.
  An unsent draft in any chat holds it back, because updating ends the app and drafts live only in memory.
- Offline, without Google Play, or with a broken answer it stays silent and tries again on the next return.

## Parts

- `app/modules/app-update/`: the native module. Android: the installing package and `com.google.android.play:app-update`
  2.1.0. iOS: embedded provisioning profile, receipt file name (`sandboxReceipt` = TestFlight), storefront. It avoids
  `AppTransaction`, which can ask for the Apple Account's password.
- `app/src/lib/app-update-core.ts` (rules, unit-tested), `app-update.ts` (wiring), `components/AppUpdatePrompt.tsx`.

Why an own module: the maintained libraries cover Google Play and the App Store lookup, none covers TestFlight, and the
native part is small.

## TestFlight file

Apple has no public API for the newest TestFlight build, so the repository publishes it:
`https://raw.githubusercontent.com/<owner>/<repo>/app-updates/testflight.json`

```json
{ "bundleId": "com.example.app", "appId": "123", "version": "0.21.0", "build": 191, "minOs": "16.4", "expires": "…" }
```

`.github/workflows/testflight-feed.yml` runs after an `iOS` run that uploads (tag `app-v*` or manual start), asks App
Store Connect every 30 seconds until the build is `VALID` and `IN_BETA_TESTING` for internal testers, then writes the file
to the branch `app-updates` (created the first time; it holds only this file). It never goes back to an older build.
The branch triggers no workflow. If testers do not have the build within an hour, the run ends with a warning: start the
workflow by hand with the build number once they do. External testers get a build later than internal ones; the file does
not tell them apart.

**Forks:** `ios.yml` builds the address of its own repository into the app (`AGENTBOX_UI_TESTFLIGHT_FEED`), and the app
ignores a file for another bundle id. Local builds have no address. Google Play and the lookup go by the installed app's
own id.

## Testing

`npm run test:app` covers versions, sources, "Later" and the workflow's script. The rest needs real installs:

- **Google Play:** install from the internal testing track, upload a build with a higher `versionCode`, wait until the
  Play Store page shows *Update*, then open the app. An APK installed by hand must show nothing.
- **TestFlight:** install a build that has this feature, upload the next one, wait for the *TestFlight feed* run, open
  the app without updating in TestFlight first (turn automatic updates off).
- **App Store:** after the second published version; the lookup can lag behind the store by some hours.
- **"Later" again:** delete the app's data, or wait a day.

App Review also runs with a sandbox receipt, so a reviewer who pairs a backend could see the TestFlight sheet if a newer
build was uploaded meanwhile. The demo mode they use shows nothing.
