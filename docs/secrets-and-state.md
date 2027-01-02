# Secrets and state

Everything the repository deliberately does **not** contain, and how to move it to another machine.
Code, docs and configuration templates are all in git; the files below are not, and some of them
cannot be recreated.

## What and why

| Path (repo-relative) | Contains | If lost |
|---|---|---|
| `app/.secrets/release.keystore` + `keystore.properties` | Android **upload / release key** and its passwords | **Not recreatable.** Installed APKs only update with the same key. On Play (with Play App Signing) the upload key can be reset through Google support, which takes days. |
| `data/iroh/gateway.key` | the backend's iroh secret key = its **endpoint id** | Every device must pair again; pairing links and QR codes change. |
| `data/devices.json` | paired devices (allow-list) and local browser sessions | Every device must pair again. |
| `data/push-gate.json` | Pending notifications, availability, session flags, state keys and daily count | Pending deliveries and recent push history are lost. Inbox entries remain. |
| `data/vapid.json`, `data/push.json` | Web Push key pair and push subscriptions | Browsers must enable notifications again. |
| `data/board.json` | manual column choices ("Done"), drafts, snoozed cards | Cards fall back to automatic columns. |
| `data/mcp-token` | token of the built-in MCP server (board tools for chats, ADR 0031) | A new one is made on the next start; Hermes chats pick it up on their next tool call. |
| `data/settings.json` | runtime settings: Ace (the system bot, ADR 0032) and default models | Defaults again (Ace off). |
| `data/system-bot.json` | Ace's queue, run log, action log, rules, posts' fingerprints, conversations on his posts (ADR 0034) | Ace starts without history and learned rules and conversations (his Hermes memory and skills stay in his profile); old actions can no longer be undone. |
| `data/system-bot-token` | Ace's token for the board tools (loopback, limited by his autonomy) | A new one is made on the next start. |
| `data/inbox.json` | inbox history (30 days) | History is empty; open requests come back from Hermes. |
| `data/people.json` | the people of a box as agentbox described them last, what each has read and wants to hear about (ADR 0053) | Comes back with the next requests; everything is unread again. |
| `data/cards.json` | who created a card and is in charge of it, who wrote which message, its history (ADR 0053) | Cards belong to nobody and have no history. |
| `data/media/` | uploaded images and voice messages | Old messages show placeholders. |
| `.env` | `AGENTBOX_UI_TOKEN` (local login) and your settings | A new token is generated; browsers sign in again. |
| `app/.env` | app identity (id, name, hosts, team id, EAS id) | Rebuild from `.env.example`; the app id must stay the same. |
| Firebase service account (path in `AGENTBOX_UI_FCM_SERVICE_ACCOUNT`) | lets the backend send FCM push | Generate a new key in Firebase. |
| `app/.secrets/google-services.json` | Firebase app config for the build | Download again from Firebase. |
| `app/.secrets/play-service-account.json`, `AuthKey_*.p8` | Play / App Store Connect API access | Create new keys in the consoles. |
| GitHub Actions secret `ANALYTICS_CLIENT_SECRET` | secret of the OpenPanel write client the store app sends usage data with ([analytics.md](analytics.md)) | Create a new client in the OpenPanel project "Agentbox" and update the client id in `app/src/lib/analytics.ts`. |

Not worth keeping: `data/bin/` (iroh-gateway, downloaded and verified again), logs, `node_modules/`,
`android/`, `ios/`, Rust `target/`, `dist/`.

Never in git: all of the above are in `.gitignore`. Do not paste their contents into issues, logs or
chats; push payloads and logs never contain them.

## Backup and restore

```bash
scripts/export-secrets.sh                     # → ~/agentbox-ui-secrets-<date>.tar.gz.age (asks for a passphrase)
scripts/export-secrets.sh -o /Volumes/USB/agentbox-ui-secrets.tar.gz.age
scripts/import-secrets.sh ~/agentbox-ui-secrets-<date>.tar.gz.age --list     # show contents
scripts/import-secrets.sh ~/agentbox-ui-secrets-<date>.tar.gz.age            # restore (keeps existing files)
scripts/import-secrets.sh <file> --force                                    # replace, old files → *.bak
```

- Encryption: [age](https://age-encryption.org) with a passphrase (`brew install age`); without age,
  `openssl enc` (AES-256-CBC, PBKDF2-SHA256, 600 000 iterations, file ending `.enc`). Both ask for the
  passphrase interactively; `AGENTBOX_UI_BACKUP_PASSPHRASE` works for openssl in scripts.
- The archive is written **outside the repo** by default. Inside the repo only under the git-ignored
  name `agentbox-ui-secrets-*`.
- Import rewrites `storeFile` in `keystore.properties` to the new checkout and puts the Firebase
  service account back to its old path (or next to the repo, updating `.env`).
- Stop the backend before restoring `data/` (`launchctl unload …` for a LaunchAgent): it rewrites its
  files while it runs.

**Where to keep it:** the archive in two places (e.g. cloud storage and a USB stick), the passphrase in
a password manager, not next to the archive. Alternatively store the keystore and `keystore.properties`
directly as attachments in the password manager. Make a new backup after pairing new devices or
creating store keys.

## After the rename of `mobile-app/` to `app/` (2026-11)

Git moves the tracked files; the ignored ones (keystore, `.env`, build output) stay behind in
`mobile-app/`. Once, in the checkout that holds the real keystore, after pulling the rename:

```bash
cd agentbox-ui                                    # the checkout with the keystore
ls -A mobile-app                                # only ignored files are left: .secrets, .env, node_modules, android, ios, …
mkdir -p app && mv mobile-app/.secrets app/.secrets
[ -f mobile-app/.env ] && mv mobile-app/.env app/.env
# keystore.properties holds an absolute storeFile path: point it at the new folder
sed -i '' 's|/mobile-app/\.secrets/|/app/.secrets/|' app/.secrets/keystore.properties
grep storeFile app/.secrets/keystore.properties
```

Check that it is still the same key (the certificate's SHA-256 must not change; it is the one Play and
the installed apps know):

```bash
keytool -list -v -keystore app/.secrets/release.keystore \
  -storepass "$(sed -n 's/^storePassword=//p' app/.secrets/keystore.properties)" | grep 'SHA256:'
npm --prefix app ci && npm run app:release:android   # then, for the built APK:
"$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner" verify --print-certs app/dist/*arm64*.apk | grep SHA-256
```

Both must print the same fingerprint as before. Then remove what is left of the old folder (only build
output and `node_modules`): `rm -rf mobile-app`. Backups made before the rename still restore:
`import-secrets.sh` puts `mobile-app/.secrets` from an old archive into `app/.secrets`, and
`export-secrets.sh` exports an old `mobile-app/.secrets` under the new path if `app/.secrets` does not exist
yet. Release tags are `app-vX.Y.Z` from now on; the earlier pre-releases are `mobile-app-v0.2.0` and
`mobile-app-v0.3.0`.

## Moving to a new Mac

1. `git clone https://github.com/MaxGierlachowski/agentbox-ui.git && cd agentbox-ui`
2. Copy the backup over, then `scripts/import-secrets.sh <backup>`.
3. `scripts/bootstrap.sh --mobile` ([development.md](development.md)).
4. Start the backend (`npm start`, or a LaunchAgent: `node server/scripts/launchd-plist.mjs --remote iroh`).
   Paired phones reconnect by themselves: same endpoint id, same allow-list.
5. If `HERMES_HOME` or other paths in `.env` pointed at the old machine's home directory, check them.

## What lives where (overview)

| Where | What |
|---|---|
| GitHub repo `MaxGierlachowski/agentbox-ui` | all code, docs, store texts and graphics, CI |
| GitHub Releases | `vX.Y.Z` releases (backend tarball, web app zip, desktop DMG); `app-v*` pre-releases with signed APKs / AAB and SHA-256 lists |
| GitHub Pages | the landing page, the web app at `/app/`, `privacy/` and `support/` (built from `main`) |
| Your encrypted backup | everything in the table above |
| Store consoles (later) | listings, screenshots, Play App Signing key (held by Google) |
