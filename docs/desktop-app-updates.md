# Desktop app updates

How the macOS app ([desktop-app.md](desktop-app.md)) updates itself, and the one-time setup that switches it on.
Related: [releasing.md](releasing.md#release-vxyz) · Tauri's [updater plugin](https://v2.tauri.app/plugin/updater/).

**Status: active since 0.20.0.** [The setup](#setup-once-maintainer) below is done: the public key is in
`tauri.conf.json`, the private key and its password are repository secrets (and with the maintainer). Desktop apps
older than 0.20.0 need the DMG once.

## How it works

```
 tag vX.Y.Z ─▶ release.yml (dmg job)                 publish the draft ─▶ desktop-update.yml
              tauri build → sign-adhoc.sh → DMG                          latest.json of vX.Y.Z
              Agentbox-vX.Y.Z-aarch64.app.tar.gz (+ .sig)             → release "desktop-latest"
              latest.json → attached to the draft                                │
                                                                                  ▼
 installed app: 20 s after start, then every 6 h ── GET releases/download/desktop-latest/latest.json
              newer version? → notice "Agentbox X.Y.Z is available" → Install and restart
              download → check the signature (+ the version it was signed for) → replace the app → restart
```

- **Signed with the maintainer's key.** The app holds the public key (`plugins.updater.pubkey` in
  `desktop-app/src-tauri/tauri.conf.json`) and installs only an archive signed with the matching private key,
  signed for exactly the version `latest.json` announces (`requireSignedVersion`: no downgrade through a forged
  manifest). The private key lives only with the maintainer and in the repository's Actions secrets.
- **Signed after the ad-hoc signature.** `desktop-app/scripts/updater-artifacts.mjs` archives the app *after*
  `scripts/sign-adhoc.sh` has re-signed it, so the update keeps the stable identity and with it the microphone,
  camera, notification and Keychain decisions. (That is why `bundle.createUpdaterArtifacts` stays off: `tauri
  build` would archive the bundle before the re-signing.)
- **Publishing is the gate.** Every `vX.Y.Z` release is a GitHub pre-release, so GitHub's `releases/latest` does
  not work; the apps read the fixed release `desktop-latest` instead, which `.github/workflows/desktop-update.yml`
  refreshes when a release is published. Drafts reach nobody; release candidates (`vX.Y.Z-rc.N`) and older
  versions are never offered.
- **Everything updates together.** The built-in backend is part of the app and updates with it; the update
  stops it, and the restarted app starts the new one.
- **A connected box follows.** After the restart its update starts by itself ([app-updates.md](app-updates.md#the-box-follows-the-app)).
- **In the app.** The notice at the bottom right (*Install and restart* / *Later*; *Later* hides that version
  until the next start), *Agentbox → Check for Updates…* in the menu bar, and Settings → About → Updates. The
  restart asks first if a composer holds something unsent once the download is done. Code:
  `desktop-app/src-tauri/src/updates.rs` (commands `update_check`, `update_download`, `update_install`), `app/src/lib/desktop-update.ts`.

## Setup (once, maintainer)

Only the maintainer does this: whoever holds the private key can ship code to every installed app.

1. **Generate the key pair** on your own machine (it asks for a password; use one and keep it):

   ```bash
   cd desktop-app && npm ci
   npm run tauri signer generate -- -w ~/.tauri/agentbox-ui.key
   ```

   This writes the private key `~/.tauri/agentbox-ui.key` and the public key `~/.tauri/agentbox-ui.key.pub`.
   **Back up the private key and its password** (password manager, offline backup). Lost key = the installed
   apps can no longer verify any update; every user has to install a DMG by hand once more.
2. **Public key into the app:** replace the `PLACEHOLDER: …` text of `plugins.updater.pubkey` in
   `desktop-app/src-tauri/tauri.conf.json` with the content of `~/.tauri/agentbox-ui.key.pub` (one line), and
   commit it. The public key is not a secret.
3. **Private key and password as repository secrets** (Settings → Secrets and variables → Actions, or):

   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY -R MaxGierlachowski/agentbox-ui < ~/.tauri/agentbox-ui.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD -R MaxGierlachowski/agentbox-ui   # paste the password
   ```

4. **Release as usual** ([releasing.md](releasing.md#release-vxyz)). The draft now also carries
   `Agentbox-vX.Y.Z-aarch64.app.tar.gz`, its `.sig` and `latest.json`; publishing it runs *Desktop update*,
   which creates the release `desktop-latest` the first time (leave it in place). Check:
   `curl -sL https://github.com/MaxGierlachowski/agentbox-ui/releases/download/desktop-latest/latest.json`.

From then on every published `vX.Y.Z` release reaches the installed apps by itself. Builds from before the
setup have no updater (or the placeholder key): users install the first release with the key from its DMG once.

Without the secrets or with the placeholder still in `tauri.conf.json`, the release's dmg job skips the update
files with a notice ("Desktop updates skipped") and nothing else changes. To offer an already published release
(again), e.g. after fixing the secrets: first re-run its dmg job (it makes the update files and their signature),
then *Actions → Desktop update → Run workflow* with its tag. A bad release
cannot be rolled back on installed apps (no downgrades): publish a fixed `vX.Y.(Z+1)`.

A fork or a renamed repository changes the URL in `plugins.updater.endpoints` as well.

## Suggestion: Developer ID signing and notarization

Separate from the updates, and the maintainer's call; nothing in this setup needs it. The DMG is ad-hoc signed
today, so Gatekeeper treats the app as coming from an unidentified developer: the first start needs right-click →
Open, and macOS warns that the app is not trusted. With an Apple Developer Program membership (US$99 / year), a
**Developer ID Application** certificate plus **notarization** removes that warning: the app opens with a double
click like any other. The steps are in [releasing.md](releasing.md#desktop-app-macos), 1–5. The updater works
either way; when switching, keep `scripts/updater-artifacts.mjs` running after the final signing step, and expect
users to be asked once more for microphone, camera, notifications and Keychain (new signing identity).
