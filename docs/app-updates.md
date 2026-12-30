# Update prompts of the phone app

The native iOS and Android app tells the user when a newer version is there for the way **this copy** was installed.
The web app, the desktop app ([desktop-app-updates.md](desktop-app-updates.md)) and the backend
([self-hosting.md](self-hosting.md#updating)) have their own hints; the car app has none.

| Installed from | Newest version from | What the user sees |
|---|---|---|
| Google Play (internal testing or production) | Play In-App Updates, flexible | Google's dialog, then the banner: the download, then *Installieren* |
| TestFlight | `updates.json` (below), higher version or build number | our sheet; *Aktualisieren* opens TestFlight |
| App Store | Apple's lookup for the user's storefront, higher version | our sheet; *Aktualisieren* opens the App Store. Not published = empty answer = nothing |
| anything else (APK from GitHub, `adb`, Xcode, ad hoc, simulator) | – | nothing, and nothing is contacted |

## Rules

- Looks on start and on every return to the app (at most every 15 minutes), once a backend is paired; not in the demo.
- Any answer keeps that version quiet for 24 hours (`hk_app_update_later` in AsyncStorage). A newer one asks again.
- Asks only in a quiet moment: not over the pairing, onboarding, tour, camera or a picker, an open sheet or keyboard,
  unsent text, attachments, recordings or plugin edits, nor while the backend hint or the usage-data question is open.
  An unsent draft in any chat holds it back, because updating ends the app and drafts live only in memory.
- The banner stands above the bottom bar of the home screen until the update is installed, also after a restart of the app.
  *Installieren* asks first while there is unsent text or an unsaved edit. iOS reports no progress of TestFlight and App
  Store downloads, so it has no banner.
- Offline, without Google Play, or with a broken answer it stays silent and tries again on the next return.

## The box follows the app

An app newer than its box gets nothing new from it, so *Update* in the phone app or the desktop app means the box, too
(`app/src/lib/box-update.ts`, card: `components/BackendVersionHint.tsx`):

- The wish is kept across the restart of the app, per account. The new app then starts the update of the box by itself, as
  soon as an agentbox release is out and neither Ace nor a coding agent works. Until then the card says that it waits.
- An app that the store updated by itself leaves no wish, and boxes before 0.1.0-rc.19 do not say whether something works:
  there the card offers *Jetzt aktualisieren*.
- While the update runs the card shows its steps, also when it was started in Settings → About.
- Without a newer agentbox release nothing shows. Other installations link to the release or, for Git
  checkouts, offer to copy the command or start a new agent chat in the Default project. The chat uses the existing
  sessions API. The agent needs access to the checkout and permission to update it. It runs the non-interactive
  command through the separate gateway. After a backend restart the app refreshes the thread without resending.

## Parts

- [`@mxgi/app-kit`](https://github.com/MaxGierlachowski/app-kit) (MIT, shared by the maintainer's apps): the rules with
  their tests, and the native module. Android: the installing package and `com.google.android.play:app-update` 2.1.0.
  iOS: embedded provisioning profile, receipt file name (`sandboxReceipt` = TestFlight), storefront. It avoids
  `AppTransaction`, which can ask for the Apple Account's password.
- `app/src/lib/app-update.ts` (settings), `components/AppUpdatePrompt.tsx` (the sheet and the quiet moment),
  `components/UpdateBanner.tsx` (download and installation).

## TestFlight file

Apple has no public API for the newest TestFlight build, so the repository publishes it:
`https://raw.githubusercontent.com/<owner>/<repo>/app-updates/updates.json`

```json
{ "id": "com.example.app", "appId": "123", "testflight": { "ios": { "version": "0.21.0", "build": "191", "minOs": "16.4", "expires": "…" } } }
```

`.github/workflows/testflight-feed.yml` runs after an `iOS` run that uploads (tag `app-v*` or manual start), asks App
Store Connect every minute until the build is `VALID` and `IN_BETA_TESTING` for internal testers, then writes the file
to the branch `app-updates` (created the first time; it holds only this file). It names the newest build
testers can install.
The branch triggers no workflow. If testers do not have the build within 90 minutes, the run ends with a warning: start the
workflow by hand with the build number once they do. External testers get a build later than internal ones; the file does
not tell them apart.

**Forks:** `ios.yml` builds the address of its own repository into the app (`AGENTBOX_UI_TESTFLIGHT_FEED`), and the app
ignores a file for another bundle id. Local builds have no address. Google Play and the lookup go by the installed app's
own id.

## Testing

The tests of app-kit cover versions, sources, "Later" and the workflow's script. The rest needs real installs:

- **Google Play:** install from the internal testing track, upload a build with a higher `versionCode`, wait until the
  Play Store page shows *Update*, then open the app. An APK installed by hand must show nothing.
- **TestFlight:** install a build that has this feature, upload the next one, wait for the *TestFlight feed* run, open
  the app without updating in TestFlight first (turn automatic updates off).
- **App Store:** after the second published version; the lookup can lag behind the store by some hours.
- **"Later" again:** delete the app's data, or wait a day.

App Review also runs with a sandbox receipt, but without the TestFlight app; the prompt needs both, and the demo mode
reviewers use shows nothing.
