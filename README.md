# Agentbox

A Kanban board for [Hermes Agent](https://hermes-agent.nousresearch.com) sessions: every chat (desktop,
Slack, cron, CLI, or one started from the board) is a card that moves through **New Task → Doing →
Waiting → Done** live. Start and continue chats with text, images and voice, answer approvals and
questions from one inbox (where cron runs, webhook runs and `agentbox-ui notify` messages land too), follow Hermes' own subagents (and, with the bundled Paseo plugin switched on, the [Paseo](https://paseo.sh) coding agents a chat started), and get
notified when something needs you, in the browser or in the native app for Android and iOS.

Self-hosted: a headless backend runs next to Hermes on your machine (bound to `127.0.0.1`); browsers
and phones reach it end-to-end encrypted over [iroh](https://www.iroh.computer), with no open port and
no account. *Unofficial client, not affiliated with Nous Research.*

Formerly **Hermes UI** (renamed in 0.9.0; old settings, pairings and `HERMES_UI_*` variables keep working,
[docs/legacy-identifiers.md](docs/legacy-identifiers.md)). On an [agentbox](https://github.com/MaxGierlachowski/agentbox)
there are two surfaces: **Agentbox Setup** sets the box up, extends it and shows its overview;
**Agentbox** (this repository) is where you work every day and pair your phone.

| Web (desktop) | App: board | App: thread | App: inbox |
|---|---|---|---|
| <img src="docs/images/app/chromium-light-1440-board.png" width="420" alt="Board in the browser"> | <img src="store/screenshots/ios-iphone-6.9/en-US/light-1-board.jpg" width="150" alt="Board in the app"> | <img src="store/screenshots/ios-iphone-6.9/en-US/light-2-thread.jpg" width="150" alt="Thread with an approval"> | <img src="store/screenshots/ios-iphone-6.9/en-US/dark-3-inbox.jpg" width="150" alt="Inbox"> |

All screenshots show made-up demo data.

## Quick start

```bash
git clone https://github.com/MaxGierlachowski/agentbox-ui.git && cd agentbox-ui
scripts/bootstrap.sh     # Node 24 check, npm ci, iroh-gateway, tests, web app build
npm start                # backend + web app on http://127.0.0.1:8787 (sign in with the token from .env)
```

Needs Node.js 24 and a running Hermes gateway (the desktop app starts one, or `hermes gateway run`).
For phones: start with `AGENTBOX_UI_REMOTE=iroh`, open the hosted web app
(<https://maxgierlachowski.github.io/agentbox-ui/app/>) or the native app, and pair with `npx agentbox-ui pair`
(or `node bin/agentbox-ui.mjs pair`) → scan the QR code. Details: [docs/self-hosting.md](docs/self-hosting.md).
New releases show up in the inbox; `node bin/agentbox-ui.mjs update` installs one (or a nightly job does,
[docs/self-hosting.md](docs/self-hosting.md#updating)).

**One app** ([`app/`](app), Expo / React Native) runs everywhere: on iOS and Android with a native Rust
iroh client, in the browser as an installable PWA with Web Push (the backend serves it, or any static
host), and as a **desktop app for macOS** ([`desktop-app/`](desktop-app), Tauri 2, with the backend built
in). Try it without a backend: "Try the demo" on its first screen, or `/demo` in the browser. Builds and
releases: [docs/app.md](docs/app.md), [docs/desktop-app.md](docs/desktop-app.md),
[Releases](https://github.com/MaxGierlachowski/agentbox-ui/releases). Why one codebase:
[ADR 0012](docs/decisions/0012-universal-app.md), [ADR 0023](docs/decisions/0023-web-app-is-the-expo-export.md).

## Files in chats

Paths and `file://` links in replies and tool output, and `MEDIA:` attachments of any type, open in an
in-app preview (images, audio, video, PDF, rendered Markdown, highlighted code, CSV tables; a file card
otherwise) with Download and, in the desktop app, Open in default app. It works over iroh like images.
Only files the chat itself mentions, below `AGENTBOX_UI_FILE_ROOTS` (default: your home, hidden
directories excluded), never keys, `.env` files, credentials or app databases:
[security.md › Files in chats](docs/security.md#files-in-chats).

**Sending files:** the composer attaches files of any type (PDF, Office, text, CSV, archives …), up to
25 MB each and 10 per message: the paperclip opens a file dialog on the desktop (paste and drag & drop
work too), on phones it offers photo or file (the system's document picker). Images go Hermes' image
way; every other file is stored in the backend's media directory under its own name
(`<AGENTBOX_UI_DATA_DIR>/media/<chat>/files/…`) and announced to Hermes with the same note its Slack or
Telegram gateway writes (`[The user sent a document: 'x.pdf'. It is saved at: /path. …]`), so the agent
reads it with its tools; the thread shows it as a file card that opens the preview.

## Documentation

| | |
|---|---|
| [Features](docs/features.md) | board, thread, inbox, search, push, the [Paseo plugin](docs/features.md#paseo) (off by default) in detail; [linking agents to chats](docs/features.md#linking-agents-to-chats) (label contract); [automations in the inbox](docs/features.md#automations-in-the-inbox) (cron, webhooks, `agentbox-ui notify`) |
| [Self-hosting](docs/self-hosting.md) · [Configuration](docs/configuration.md) | install, remote modes, every setting, autostart |
| [Behind an agentbox](docs/agentbox.md) | proxy mode, base path, pairing the apps with a box, release tarball, systemd |
| [Architecture](docs/architecture.md) · [Decisions](docs/decisions/README.md) | how the pieces fit, and why |
| [Security](docs/security.md) | pairing, allow-list, tokens, what relays see |
| [Development](docs/development.md) | fresh machine in one command, versions, tests |
| [App](docs/app.md) · [Desktop app](docs/desktop-app.md) · [Releasing](docs/releasing.md) | builds, the web app (PWA), signing, push, App Store / Google Play, macOS, `vX.Y.Z` releases |
| [Secrets and state](docs/secrets-and-state.md) | what is not in git and how to move it |
| [Analytics](docs/analytics.md) | the store app's opt-in usage data (OpenPanel): events, build setup, store privacy answers |
| [Design](docs/design.md) · [Mobile audit](docs/mobile-audit.md) | visual language, touch standards |

Repository: `server/` backend + CLI · `app/` the app (phone, web, desktop) · `desktop-app/` Tauri shell · `shared/` shared TypeScript ·
`docs/` · `store/` listing material · `site/` landing page, privacy and support pages (GitHub Pages).

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Agentbox is released under the
**MIT** license ([LICENSE](LICENSE)); third-party components and their licenses:
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

### Main components


| Component | Use | License |
|---|---|---|
| iroh-fetch, iroh-gateway ([iroh-bridge](https://github.com/irohkit/iroh-bridge)) | Remote access over iroh | MIT |
| @getpaseo/client | Paseo plugin: read-only daemon access (optional dependency, loaded only while the plugin is on) | Apache-2.0 |
| @modelcontextprotocol/sdk | Board tools for chats; Paseo plugin: paseo-mcp client (events) | MIT |
| web-push | Web Push (VAPID, payload encryption) | MPL-2.0 |
| Expo, React Native, react-native-web, Expo Router | The app on iOS, Android and the web | MIT |
| NativeWind, Tailwind CSS | Styling | MIT |
| react-native-reanimated, FlashList | Motion, lists | MIT |
| react-native-marked, prism-react-renderer | Markdown and code in chats | MIT |
| pdf.js (pdfjs-dist) | PDF preview | Apache-2.0 |
| lucide-react-native | Icons | ISC |
| class-variance-authority | Variants | Apache-2.0 |
| Tauri 2 | Desktop app shell | MIT / Apache-2.0 |
| UniFFI | Bindings of the native iroh library | MPL-2.0 |
| Geist | Font | OFL-1.1 |
| qrcode | Pairing QR codes | MIT |
| cloudflared / Tailscale (external binaries, optional) | Tunnels | Apache-2.0 / BSD-3-Clause |
