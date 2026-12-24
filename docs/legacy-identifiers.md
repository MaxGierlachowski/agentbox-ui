# Legacy identifiers

The app is called **Agentbox** (repo, package and CLI: `agentbox-ui`). It was called **Hermes UI** up to
0.8.0 and **Agentbox UI** up to 0.18.0. The first rename (0.9.0) changed every name a person sees
(app and window names, texts, docs, store listings, release assets, the CLI, `AGENTBOX_UI_*` variables)
but kept the identifiers below. Changing them would make the desktop app and the phone apps install as
new apps instead of updates and lose their pairing and settings, or break existing setups. Leave them
as they are.

## The word "Hermes"

It names [Hermes Agent](https://hermes-agent.nousresearch.com), the agent under the hood (gateway, profiles,
sessions, `HERMES_HOME`). Code, comments and these docs use it; **texts a user sees do not**: the product is
**Agentbox**, the assistant is **Ace**. That covers the UI, notifications, plugin texts, errors of the backend
(`productText` in `server/src/i18n.mjs` rewrites what the gateway and its CLI answer), prompts, the car and desktop
app and the store listings. `app/test/product-name.test.ts` checks it. Exceptions: commands and paths a user has to
type (`hermes gateway restart`, `~/.hermes`), and the places that must say what the app works with (privacy policy,
review notes, licence notices, the requirements and the disclaimer on the website).

## Kept on purpose

| Identifier | Where | Why it stays |
|---|---|---|
| `io.github.hermes-ui.desktop` | `desktop-app/src-tauri/tauri.conf.json` `identifier` | The macOS bundle id. It also names the Keychain service of the pairing, the App Support and config dirs (`~/Library/Application Support/io.github.hermes-ui.desktop/`) and the code signature requirement. A new id = a new app without pairing, data or permissions. |
| `app.hermesui.mobile` | `app/app.config.ts` (`AGENTBOX_UI_APP_ID` default) | Android `applicationId` / package and iOS bundle id. Play and the App Store treat another id as another app; installed APKs would not update. |
| `hermesui://` | `app/app.config.ts` (`AGENTBOX_UI_SCHEME` default), `shared/pairing.ts` | URL scheme of pairing links and share intents; QR codes and links of other installs use it. |
| `slug: 'hermes-ui'` | `app/app.config.ts` | The Expo/EAS project slug; EAS rejects a build whose slug differs from the linked project's. Never shown to users. |
| `hermes-ui.target`, `hermes-ui.gateway`, `hermes-ui.iroh-secret-key`, `hermes-ui.drafts`, `hermes-ui.reload-build` | `app/src/lib/transport*.ts`, `unsent.ts`, `ui-build.web.ts`, `site/index.html` | `localStorage` / AsyncStorage / SecureStore keys: the pairing, the iroh identity, unsent drafts. New keys = unpaired devices and lost drafts. The landing page reads `hermes-ui.target` to tell whether a browser is paired. |
| `io.github.hermes-ui` | `server/scripts/launchd-plist.mjs`, `server/examples/io.github.hermes-ui.plist` | The LaunchAgent label. Regenerating the plist with another label would start a second backend next to the installed one (same port). |
| `hermes-ui` (Tailscale hostname) | `server/src/config.mjs` (`TS_HOSTNAME` default), `server/src/remote.mjs` | The machine name in the tailnet; the funnel/serve URL and paired devices depend on it. Set `TS_HOSTNAME` to change it. |
| `hermes-ui` (client names) | `server/src/hermes-ws.mjs` (gateway `identify`), `server/src/paseo.mjs` (`clientId`), `server/src/paseo-mcp-source.mjs` (MCP client) | How the backend introduces itself to the Hermes gateway, the Paseo daemon and paseo-mcp. Logs, filters and rules on those sides may match it. |
| `hermes_ui_mail` | `server/plugins/mails/ai.mjs` (`TASK`), docs/features.md | The Mails plugin's task name in Hermes' `config.yaml` (`auxiliary.hermes_ui_mail.model`, `.timeout`). A new name would drop the model a user picked there. |
| `hermes-ui-mail` | ADR 0015, ADR 0024, ADR 0025, CHANGELOG | Id of the former Hermes companion plugin of the Mails plugin (removed in ADR 0025); named only as history. |
| `[Agentbox UI: …]`, `[Agentbox UI · …]`, `[/Agentbox UI context]` | `server/src/user-markers.mjs`, `labels.mjs`, `system-bot.mjs`, `ace-*.mjs`, `server/server.mjs` | Markers in messages stored in Hermes' `state.db`; the thread view parses them. |
| `<!-- agentbox-ui:built-in (managed by Agentbox UI; …) -->` | `server/src/ace-policy.mjs` (`SOUL_BEGIN`) | Finds the managed block in an existing `SOUL.md`; another text would append a second block. |
| `data/` layout, plugin ids, `/hermes/` path | backend, agentbox | Unchanged by the rename; no file or route moved. |

## Old names that still work

| Old | New | Notes |
|---|---|---|
| `HERMES_UI_*` (and the older `KANBAN_*`) | `AGENTBOX_UI_*` | Read through one helper, [`server/src/env.mjs`](../server/src/env.mjs) (test: `server/test/env.test.mjs`); the new name wins when both are set. Mirrored in `app/app.config.ts`, the desktop shell (`env_var` in `desktop-app/src-tauri/src/lib.rs`), `scripts/*-secrets.sh`, `app/scripts/release-android.sh`, `app/plugins/with-android-release.js` and `desktop-app/scripts/sign-adhoc.sh`. Existing `.env` files, systemd units and scripts need no change. |
| `HERMES_UI_PLUGIN_<ID>_<KEY>` | `AGENTBOX_UI_PLUGIN_<ID>_<KEY>` | Same helper. |
| `HERMES_UI_TOKEN=` in the desktop sidecar's env file | `AGENTBOX_UI_TOKEN=` | The desktop app reads either; new files get the new name. |
| `bin/hermes-ui.mjs` | `bin/agentbox-ui.mjs` | A thin alias, so `node bin/hermes-ui.mjs serve` (LaunchAgents, systemd units) keeps working. The npm package also installs a `hermes-ui` command next to `agentbox-ui`. |
| `[Hermes UI: usage limit over]` | `[Agentbox UI: usage limit over]` | Chats from before 0.9.0 still show the old continuation as an event (`server/src/user-markers.mjs`). |
| `hermes-ui-secrets-*` backups | `agentbox-ui-secrets-*` | `scripts/import-secrets.sh` restores both. |

## On an agentbox

agentbox keeps its own names for the component: component id `hermes-ui`, the unit
`agentbox-hermes-ui.service`, `/opt/agentbox/vendor/hermes-ui/<version>/`, `/etc/agentbox/hermes-ui.env`
and `/var/lib/agentbox/hermes-ui`. They are state on installed boxes; renaming them would need a
migration of units, env files and data for no visible gain. Only the download URLs and release asset
names (`agentbox-ui-X.Y.Z.tgz`, unpacked as `agentbox-ui/`) follow the new name.

## Old GitHub URLs

The repository moved from `MaxGierlachowski/hermes-ui` to `MaxGierlachowski/agentbox-ui`. GitHub redirects
the repository, clones and release downloads, but **not GitHub Pages**: `maxgierlachowski.github.io/hermes-ui/`
(the landing page, the hosted web app under `/app/`, privacy and support pages) moved to
`maxgierlachowski.github.io/agentbox-ui/`. Links in pairing QR codes made before the move, store listings
and installed PWAs point to the old path until it redirects (see `site/LANDING.md`).
