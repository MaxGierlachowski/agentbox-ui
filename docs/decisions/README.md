# Decision records

Short records of decisions that shaped Agentbox UI. Each one has the same parts: Context, Decision,
Consequences, Alternatives considered. A record is not edited when a decision changes; a new record
supersedes it and says so.

| # | Decision | Status |
|---|---|---|
| [0001](0001-iroh-instead-of-tunnels.md) | iroh for remote access instead of tunnels | Accepted |
| [0002](0002-paseo-integration-read-only.md) | Paseo integration is read-only (except answering permissions) | Accepted (amended by 0041) |
| [0003](0003-native-app-expo-with-native-iroh.md) | Native mobile app with Expo and a native iroh client (UniFFI) | Accepted |
| [0004](0004-tauri-option.md) | Tauri 2 as an option for desktop or a universal app | Open (see 0012) |
| [0005](0005-headless-backend-standalone-ui.md) | Headless backend and a standalone static UI | Accepted (UI: see 0023) |
| [0006](0006-hermes-gateway-websocket.md) | Talk to Hermes through the gateway WebSocket, read `state.db` read-only | Accepted |
| [0007](0007-done-only-by-user.md) | Only the user moves interactive chats to Done | Accepted (amended 0.17.4: Ace may move them, ADR 0037) |
| [0008](0008-background-delivery-keepalive-and-fcm.md) | Android background delivery: keep-alive service plus optional FCM | Accepted |
| [0009](0009-offline-cache-swr.md) | Stale-while-revalidate cache in the mobile app | Accepted |
| [0010](0010-inbox-done-rule.md) | A chat is done only when its own Paseo agents are done too | Accepted |
| [0011](0011-touch-sizing-desktop-unchanged.md) | Touch sizing inside the base components, desktop pixel-identical | Accepted |
| [0012](0012-universal-app.md) | One codebase for phone, web and desktop (spike result, measurements, parity) | Accepted (see 0023) |
| [0013](0013-hermes-child-agents.md) | Hermes' own subagents and terminal `hermes chat` runs shown like Paseo agents | Proposed |
| [0014](0014-automations-in-the-inbox.md) | Cron runs, webhook runs and script messages in the inbox | Accepted |
| [0015](0015-plugin-host.md) | Plugins: bundled backend modules, declarative views, capabilities and approvals | Accepted |
| [0016](0016-library-skills-and-mcp-servers.md) | Skills and MCP servers of Hermes and Paseo's agents managed in one place | Proposed |
| [0017](0017-installing-plugins-and-settings-layout.md) | Installing plugins from a ZIP or a URL; Settings inside the app shell | Proposed |
| [0018](0018-background-tasks-keep-agents-busy.md) | A Paseo agent with running background tasks counts as busy | Accepted |
| [0019](0019-doing-until-nothing-is-pending.md) | A chat stays in Doing until nothing of its work is pending | Accepted |
| [0020](0020-other-profiles-on-the-board.md) | Other Hermes profiles show on the card of the chat that started their work | Accepted |
| [0021](0021-limit-blocks-until-work-goes-on.md) | A usage limit blocks a chat until its work goes on; Agentbox UI continues it once | Accepted |
| [0022](0022-chat-tab-apart-from-the-board.md) | The Chat tab: one session per message, apart from the board | Accepted |
| [0023](0023-web-app-is-the-expo-export.md) | The web app is the Expo export; `web/` removed; development on `main` | Accepted |
| [0024](0024-plugins-with-network-and-oauth.md) | Plugins with network and OAuth capabilities (`net:<host>`, `oauth`); Mails' own Gmail connection | Accepted |
| [0025](0025-mails-provider-only.md) | Mails only through its own mail providers, no MCP / companion; AI through `hermes.llm` (`llm.oneshot`) | Accepted |
| [0026](0026-snooze-and-archive.md) | Snooze board cards until a time (back early on new activity); archive Chat-tab entries; both filtered per device | Accepted (no snooze in the Chat tab: superseded by 0027) |
| [0027](0027-snooze-in-the-chat-tab.md) | Snooze Chat-tab entries too: same picks and timer, marks in quick-chat.json, back at the feed's newest end; archive and snooze exclude each other | Accepted |
| [0028](0028-archive-on-the-board.md) | Archive board cards too (one, or all of Done at once with Undo): marks in board.json, out of the board's pages, filter per device, back on new activity | Accepted |
| [0029](0029-network-host-from-a-setting.md) | A plugin's network host from a URL setting (`net:setting:<key>`); Plane connects with a personal API token | Accepted |
| [0030](0030-plugin-chat-lifecycle.md) | Plugins hear what happens to the chats they opened (`hermes.chat.events`) | Accepted |
| [0031](0031-board-tools-for-chats.md) | Board tools for chats: a built-in MCP server (`agentbox-ui mcp`) in every Hermes profile, mandatory, scoped token | Accepted |
| [0032](0032-system-bot.md) | The system bot "Ace": every event through one bus, its own learning Hermes profile, acts under autonomy limits with an action log and undo, posts in the Chat tab only when needed | Accepted |
| [0033](0033-paseo-as-a-bundled-plugin.md) | Paseo as a bundled plugin, off by default: host parts of bundled plugins, agent sources, generic agent wire contract, Hermes setup (paseo-mcp, bridge, skill) with ownership | Accepted |
| [0034](0034-ace-conversations-and-self-improvement.md) | Talking to Ace: a reply is a conversation in his profile where he can act; Hermes' background review writes his memory and skills, shown and editable in Settings | Accepted |
| [0035](0035-ace-least-privilege-own-memory.md) | Ace's profile: read-only data sources, his own memory and skills, his model in his profile | Accepted |
| [0036](0036-ace-runs-in-his-profile-over-the-gateway.md) | Ace's runs over the gateway: every call names his profile; refusals pause the runs; tool lists in every state | Accepted |
| [0037](0037-ace-as-an-assistant-built-in-policy.md) | Ace as an assistant: built-in non-negotiable post policy and authority, action buttons on posts, local Hermes administration, data-source overrides; addendum 0.12.1: questions bypass the budget, learned rules checked, verbatim relay, Agentbox UI administration, rules in the UI language, tool-less dry runs; addendum 0.20.1: finished Chat-tab entries are archived by Ace | Accepted |
| [0038](0038-projects-and-labels.md) | Projects and labels: Hermes Projects of the main profile split the board (chats run in the project folder), one label per card, a label's bot profile gets the card by `delegate_task` through the agentbox-labels delegation backend | Accepted |
| [0039](0039-updating-a-self-hosted-backend.md) | Updating a self-hosted backend: `agentbox-ui update` fast-forwards a git checkout to the newest published release, installs, builds, restarts (rollback on failure); a daily check puts new releases into the inbox; unattended updates through the OS scheduler | Accepted |
| [0040](0040-agents-settings-profile-model-defaults.md) | Settings → Agents: the Hermes profiles and their default model | Accepted |
| [0041](0041-plugin-settings-sections-and-paseo-config.md) | Plugins add Settings sections; Settings → Paseo writes Paseo's config through its API | Accepted (amended by 0054) |
| [0042](0042-agents-profile-lifecycle-and-soul.md) | Settings → Agents: create, rename, delete Hermes profiles and edit their SOUL | Accepted |
| [0043](0043-ace-asks-a-hidden-helper.md) | Ace asks a hidden, read-only helper in another profile and picks the project of what he creates | Accepted |
| [0044](0044-artifacts.md) | Artifacts: the files chats delivered, a persistent index of them, HTML and SVG in a sandbox | Accepted |
| [0045](0045-detail-open-modes.md) | A detail opens at the side, as a pop-over or full screen (one choice per device, no remount) | Accepted |
| [0046](0046-item-chat.md) | A plugin item's own chat (hidden session, context composed by the plugin, update block; Mails: one chat per thread) | Accepted |
| [0047](0047-update-prompts-of-the-phone-app.md) | The phone app asks to update, by where it was installed from (Google Play, TestFlight, App Store) | Accepted |
| [0048](0048-device-management-from-paired-devices.md) | Device management in the app: every paired device may pair, rename and remove devices (`AGENTBOX_UI_PAIRING=host` keeps pairing on the host); sliding device expiry | Accepted |
| [0049](0049-several-accounts-on-one-device.md) | Several accounts on one device: a list of backends, one open at a time, a cache space each | Accepted |
| [0050](0050-ace-suggests-in-the-first-two-weeks.md) | Ace looks at the work for two weeks and suggests apps and skills; he only offers | Accepted |
| [0051](0051-several-repositories-in-one-project.md) | A project can hold several repositories: join, split, and a note that tells the assistant about all of them | Accepted |
| [0053](0053-people-and-rights.md) | The people of a box: a right for every route and live event, whose a card is, who did what | Accepted |
| [0054](0054-paseo-phone-pairing.md) | Settings → Paseo pairs the Paseo phone app: phone access through Paseo's relay, the code on demand, only the owner | Proposed |
| [0055](0055-connected-boxes.md) | Connected boxes: a question of another box is never an order, Ace answers alone only from what was released | Accepted |
| [0056](0056-mail-and-password-first.md) | The first screen is mail and password, at Agentbox Cloud or an own server; QR code and link are the side way | Accepted |
| [0057](0057-pairing-the-car-by-qr-code.md) | The car shows a QR code, the phone picks the box and hands it a fresh pairing link over iroh; nothing is typed in the car | Proposed |
| [0058](0058-proton-pass-plugin.md) | Proton Pass: agents use a vault through Proton's pinned CLI in the backend and fill logins into the browser without seeing them; owner only | Proposed |
| [0059](0059-box-browser-in-the-apps.md) | The box's browser in the phone and desktop app: a loopback proxy with a per-session secret over the app's own connection | Proposed |

## Adding a record

1. Copy the structure of an existing record into `NNNN-short-title.md` with the next free number.
2. Set the status: Proposed, Accepted, Open, or Superseded by NNNN.
3. Add a row to the table above.

See also: [architecture.md](../architecture.md), [security.md](../security.md).
