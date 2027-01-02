# Security

Agentbox gives remote control over an agent that can run commands on your machine. Treat a paired
device like a logged-in terminal. This page describes what protects the backend, what crosses the
network, and what is stored where. Architecture details: [architecture.md](architecture.md).

## Threat model

**Assets:** the ability to start and steer Hermes sessions and to answer approval prompts; the content
of chats, transcripts and images; the device secrets that grant that access.

**Trusted:** the host machine and its user account, the Hermes gateway, and devices you paired yourself.

**Not trusted:** the network, iroh relays, tunnel providers, a static host that serves the web app,
push services, and any device that has not been paired.

**Out of scope:** a compromised host, a compromised paired device, and the security of Hermes Agent
or Paseo themselves.

## Controls

### Loopback only

The backend binds to `127.0.0.1`. The host is not configurable (`server/src/config.mjs`). Remote modes
start a tunnel as a child process that connects from inside; there is no open port.

A request counts as *local* only if it arrives on loopback with a loopback `Host` header and carries
none of `X-Forwarded-For`, `X-Forwarded-Host`, `Cf-Connecting-Ip`, `Tailscale-User-Login` or
`X-Iroh-Remote-Id`. Tunnels also connect from loopback, but they add these headers.

### Local browsers: token and device cookie

- On first start the backend generates `AGENTBOX_UI_TOKEN` (24 random bytes) and appends it to `.env`
  with file mode `0600`.
- `POST /api/login` with the token issues a device cookie `hk_device`: `HttpOnly`, `SameSite=Strict`,
  `Path=/`, `Secure` for remote requests, valid for 90 days and extended by use (see *Device expiry*
  below). The web app the backend serves signs in
  this way on its pairing screen and then only sends same-origin requests; "Forget connection" calls
  `POST /api/logout`, which revokes the device and clears the cookie. The app never stores the token in
  the browser.
- The cookie holds a device id and a 32-byte random secret. Only the SHA-256 hash of the secret is
  stored (`data/devices.json`). Comparisons are constant-time.
- Scripts may send the token as `Authorization: Bearer …`. The backend also accepts `?token=` in the
  URL for older clients; avoid it, because URLs end up in logs and history.
- `AGENTBOX_UI_NOTIFY_TOKEN` (optional) is a second bearer token that may call `POST /api/notify` and
  `POST /api/availability` (busy times and away, nothing else is stored) and nothing else: give it to
  scripts and other Hermes profiles that only report into the inbox. Notify
  bodies are limited to 64 KB; links must be `http`/`https`.

### Signing in with a password

The app sends login and password over HTTPS to the server shown on the screen (`src/lib/signin.ts`): no redirects, no
cookies, nothing stored. The answer names the box; the server has let this device's iroh id in, so a stolen answer is of no
use to another device. An invitation's one-time key stays in memory and reaches only the joining routes. See
[ADR 0056](decisions/0056-mail-and-password-first.md).

### Pairing

```mermaid
sequenceDiagram
  participant H as Host (CLI)
  participant B as Backend
  participant G as iroh-gateway
  participant D as New device
  H->>B: POST /api/pair (a paired device or the host, ADR 0048)
  B->>B: one-time code, 128 bits, 10 min
  B->>G: open pairing window (reload config)
  B-->>H: link + QR (endpoint id, relay and code in the URL fragment)
  D->>G: QUIC connect with its own stable key
  G->>B: POST /api/pair/redeem + X-Iroh-Remote-Id
  B->>B: bind the verified endpoint id to a new device
  B->>G: allow-list = paired ids (window closed)
```

- **Who can create codes ([ADR 0048](decisions/0048-device-management-from-paired-devices.md)).** Every
  paired device (iroh identity or device cookie) and the board token may call `POST /api/pair`, so a
  phone can pair the next device from Settings → Devices. The MCP and system-bot tokens get 403, the
  notify token and callers without credentials 401; plugins hold none of these. With
  `AGENTBOX_UI_PAIRING=host` only requests on the host itself may create codes (the rule before 0048:
  a leaked remote session then cannot add devices).
- **A new device is announced.** When a code is redeemed, every device gets an inbox entry naming who
  added which device, and a push in the category `security` that the push switches cannot turn off.
- **Limits.** At most 3 codes are open at a time (each opens the iroh gateway's pairing window); each
  device or remote token caller may create 10 codes per 10 minutes (the host is not limited). A code
  can be cancelled by its id (`DELETE /api/pair/:id`); the window closes unless another code is open.
  Codes and links are never logged.
- **CSRF.** Device changes with the device cookie and a foreign `Origin` are refused, in addition to
  `SameSite=Strict`; CORS allows only the desktop app's origins and `AGENTBOX_UI_CORS_ORIGINS`.
- **The code is single-use.** It is stored only as a hash and expires after 10 minutes.
- **The code travels in the URL fragment** (`#…`). Browsers never send the fragment to a web server,
  so the static host that serves the web app does not see it. The app removes it from the address bar
  once read.
- In tunnel modes the link is `<tunnel-url>/pair#<code>` and redeeming it sets the device cookie.
- **The car pairs through the phone ([ADR 0057](decisions/0057-pairing-the-car-by-qr-code.md)).** The car shows
  a QR code with a throwaway iroh endpoint and a 128-bit one-time secret (3 minutes, one hand-over, listening only
  while shown). The phone mints a pairing link only after the explicit tap that names the car and the box, dials that
  endpoint (QUIC authenticates it, so only the car that shows the code gets the link) and sends the link with the
  secret. The car acts on the first message with the right secret and redeems the link like a typed one.

### iroh: allow-list at connection time

- Every client has a stable iroh key. In a browser iroh-fetch keeps it in `localStorage` of the web
  app's origin (any script on that origin could read it; the web app loads no third-party scripts). The
  phone apps keep it in the Android Keystore or iOS Keychain through `expo-secure-store`, the desktop app
  in the macOS Keychain.
- The gateway admits only the endpoint ids in `IROH_ALLOW_CLIENTS`. An unpaired device is refused
  during the connection handshake, even if it knows the token or guesses a pairing code.
- With no paired device and no open pairing window, the gateway refuses every path
  (`IROH_ALLOW_PATHS=/__closed__`). It forwards only `/api`.
- The gateway config also sets a request rate limit (`IROH_RATE_LIMIT=30`, `IROH_RATE_BURST=120`).
- **Second check in the backend.** The gateway puts the endpoint id it verified into
  `X-Iroh-Remote-Id`. The backend trusts that header only in iroh mode and only on loopback
  connections, that is, from its own gateway child. For such requests only the paired identity counts;
  tokens and cookies are ignored.

### Rate limiting

`/api/login` and `/api/pair/redeem` allow 10 failed attempts per client per 10 minutes, then answer
429. The client is keyed by `Cf-Connecting-Ip`, `X-Forwarded-For` or the socket address.

### Device revocation

Removing a device in Settings → Devices (`DELETE /api/devices/:id`, or *Remove all other devices*:
`POST /api/devices/remove-others`) deletes its record and its push subscriptions, cancels the pairing
codes it opened (each code keeps the minting device's id; remove-others cancels every code minted by a
device other than the kept one, all device-minted codes when the board token calls it), closes every open
request of it at once (its event stream included: the socket is destroyed, not left until the next
reconnect), and rewrites the gateway allow-list. The device is refused at its next connection, and the
backend's per-request check rejects it at once. Any paired device may remove any device, also with
`AGENTBOX_UI_PAIRING=host`. "Sign out" on a device removes its own record
and subscriptions and cancels its codes the same way. Pairing again later issues a new device record;
when the same iroh identity pairs again, its old record and that record's open codes go. Cancelled codes
are announced as SSE `pairing` `cancelled`, and the gateway's pairing window closes once no code is left.
Redeem refuses (401) a code whose minting device was removed or has expired, so a removed device cannot
mint a code, get removed, and use the code to come back.

### Device expiry

A device record and its cookie are valid for 90 days from pairing, and use extends them
([ADR 0048](decisions/0048-device-management-from-paired-devices.md)): when an authenticated request of
a still valid device comes in with fewer than 30 days left, the backend sets the expiry to now + 90 days
and persists it (so at most every 60 days per device). A cookie device gets its cookie again with the same
value and a `Max-Age` that reaches the new expiry, on every kind of response (JSON, event stream, files),
but never over a `Set-Cookie` the route sets itself (logout, removing the current device) and never for a
device removed in the same request. iroh devices only have the record. An expired device is refused and
never revived; a device that is not used ends 90 days after its last renewal. There is no hard maximum:
removing a device is how access ends early. A renewal broadcasts `devices`, so the lists stay current.

### HTTP hardening

- Static files and `/api/file` responses send `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`
  and `X-Content-Type-Options: nosniff`.
- `/api/file` responses also send `Content-Security-Policy: default-src 'none'; sandbox`.
- API responses are `Cache-Control: no-store`. JSON request bodies are capped at 60 MB.

## What passes through relays and third parties

| Party | Sees | Does not see |
|---|---|---|
| iroh relay (public n0 relays or your own) | Endpoint ids, IP addresses, timing and size of traffic | Content: QUIC traffic is end-to-end encrypted between device and gateway |
| Direct path (mobile app) | Your network sees UDP between the two IP addresses | Content |
| Static host of the web app (e.g. GitHub Pages) | Page and asset requests | The pairing fragment, API traffic, data |
| Cloudflare quick tunnel (`cloudflare` mode) | Everything: TLS ends at Cloudflare's edge | – |
| Tailscale (`tailscale-*` modes) | Metadata; TLS or WireGuard ends on your own machine | Content |
| Web push services (Apple, Google, Mozilla) | Delivery metadata; the payload is encrypted for the browser | – |
| FCM (Android app, optional) | Chat title and kind, the deep link and badge count: FCM messages are not end-to-end encrypted | Chat content |
| Paseo's relay (relay.paseo.sh), only while *Phone access* is on in Settings → Paseo | The daemon's server id, IP addresses, timing and size of traffic | Content: Paseo's relay traffic is end-to-end encrypted between the Paseo app and the daemon |

Run your own relay with `IROH_RELAY_URL` to keep metadata off public relays
([self-hosting.md](self-hosting.md#own-iroh-relay)).

## Push payloads

A push carries the chat title, the kind of event as a fixed label ("Approval needed", "Done",
"Error", …), a deep link to the thread or inbox, a tag and the unread count. It never carries
messages, commands or answers. Where notification actions are reliable (not Apple's push service),
Hermes approvals get *Allow* / *Deny* actions. They only open the app with a confirmation dialog; they
never answer by themselves.

Automations (cron runs, webhook runs, `POST /api/notify`) are the exception to "no content": their push
carries the job, route or notify group and the entry's one-line title (a report replaces a chat-channel
message), never the full report. Each device can switch these pushes off.

Plugins (below) may push only with the `push` capability, under the device switch *Plugins*. Their
push should carry no content ("3 new mails"); the bundled Mails plugin sends counts only. The push for an agent's open
permission does say what the agent wants to do (tool and command, at most 160 characters).

## Files and media

The UI shows images from transcripts. The backend serves local files only under these rules
(`server/src/local-files.mjs`):

- **Allowed roots:** Hermes' image cache (`$HERMES_HOME/cache`), `PASEO_HOME`, directories named
  `paseo-attachments-*` directly in the temp directory, and the directories in `AGENTBOX_UI_IMAGE_ROOTS`.
  From these, only image types (png, jpg, gif, webp, avif).
- **Real-path check:** the path is resolved with `realpath` (symlinks and `..`) before the root check.
  Relative paths and NUL bytes are refused.
- **MEDIA attachments:** a file named by `MEDIA:<path>` in a stored assistant reply becomes readable
  individually (images and audio), wherever it lives. Nothing else in that directory does.
- Files over 25 MB, directories and unknown types return 404.
- `/api/media/…` serves only the board's own copies under `data/media/`.

Keep `AGENTBOX_UI_IMAGE_ROOTS` narrow: every image below those directories becomes readable by paired
devices.

## Files in chats

Paths a chat mentions (`/Users/…`, `~/…`, `file://…` in prose, inline code or Markdown links, in
assistant replies and tool output) and `MEDIA:<path>` attachments of any type become file chips and
cards that open an in-app preview with a download. Detection: `shared/file-refs.ts`; access:
`server/src/file-access.mjs`; endpoint: `GET /api/sessions/:id/file?path=…` (`&download=1`,
`/file/text` for text previews). A file is served only if **all** of these hold:

1. **The chat mentions it.** The `path` must be a reference found in that session's own transcript
   (MEDIA tag, `::preview{file=…}` line, path, `file://` link, the path of a `desktop_preview` or `write_file`
   tool call, or a file the user attached). Another chat's files, or any path
   typed into the URL, return 404. Detection skips fenced code blocks, routes like `/api/…`, URLs,
   relative paths and inline code that looks like a command.
2. **Allowed location.** The real path (`realpath`: symlinks and `..` resolved) is a regular file
   below a root in `AGENTBOX_UI_FILE_ROOTS` (default: the home directory), and **no directory or file
   on the way below the root is hidden** (`~/.config/…`, `~/project/.git/…` are refused). Files
   attached with `MEDIA:<path>` (or attached by the user) may live outside the roots. Files sent from
   the composer are written to `<AGENTBOX_UI_DATA_DIR>/media/<chat>/files/<upload>/<name>` (name without
   path separators, quotes or brackets; at most 25 MB each, 10 per message, request bodies up to
   200 MB) and are named in the transcript by Hermes' document note, which makes them "attached by
   the user" (`server/src/documents.mjs`).
3. **Not on the denylist** (applies inside roots and to MEDIA files, checked on the real path and the
   path as written): `.ssh/`, `.gnupg/`, `.aws/`, `.azure/`, `.kube/`, `.docker/`, `.password-store/`,
   `Library/Keychains/`; `.env`, `.env.*`, `*.env`, `.envrc`; `*.pem`, `*.key`, `*.p12`, `*.pfx`,
   `*.crt`, `*.kdbx`, `*.gpg` and similar; `id_*` (SSH keys); `.netrc`, `.npmrc`, `.pgpass`,
   `.git-credentials`; any name containing `secret`, `token`, `credential`, `password` or
   `private-key`; SQLite and other app databases (`*.db`, `*.sqlite*`, …) below `Library/`,
   `AppData/` or a hidden directory. The list is deliberately conservative (a `tokenizer.py` is
   refused too).
4. **Size limits.** Inline previews (images, audio, PDF) up to `AGENTBOX_UI_FILE_PREVIEW_MB` (25),
   video and downloads up to `AGENTBOX_UI_FILE_DOWNLOAD_MB` (200). Text previews read at most the
   first 1 MB and say so.

Responses never render active content: inline only for images (not SVG), audio, video and PDF;
HTML, SVG and everything else are sent as source text (JSON) or downloaded as
`application/octet-stream` with `Content-Disposition: attachment`. The **app** renders HTML and SVG from that
text in isolation ([ADR 0044](decisions/0044-artifacts.md)): on the web and in the desktop app an
`<iframe srcdoc>` with `sandbox="allow-scripts"` only (opaque origin: no access to the token, storage, cookies or
the app's DOM; no top navigation, popups, forms or downloads) and a CSP of its own that blocks every network
request (`default-src 'none'`, inline scripts and styles, `data:`/`blob:` images and fonts); the app's page has
`frame-src 'none'`, so the frame cannot navigate anywhere. In the desktop app (macOS) the same frame loads the
document from the shell's own scheme `agentbox-frame:` (registered on WebKit directly, unknown to Tauri: a remote
IPC origin that no capability grants anything; served once from memory under a random id, its policy and
`sandbox allow-scripts` as response headers), so the page's scripts run without reaching the app; the app's own
policy only gains `frame-src agentbox-frame:`. On iOS and Android a WebView with the HTML as a string, no
bridge, no file access, storage or cookies, and every navigation refused. `app/test/html-sandbox.test.ts` and
`app/e2e/artifacts.spec.ts` (a hostile page against Chromium and WebKit) check it. All carry
`X-Content-Type-Options: nosniff` and a CSP (`default-src 'none'`, `sandbox` for images and
downloads). Authentication is unchanged (device cookie, bearer token or the iroh allow-list); over
iroh the preview goes through the same media path as images.

PDFs are drawn by pdf.js (bundled, no CDN) onto canvases in the app's own page, on the web and in
the desktop app: no browser PDF plugin and no frame. The desktop app's navigation guard therefore
stays strict (only the bundled UI navigates; `blob:` and `data:` frames are refused), and its CSP
has no `frame-src` exception.

The desktop app adds two commands (`desktop-app/src-tauri/src/files.rs`): saving a download into
the Downloads folder (never overwriting) and **Open in default app**, offered only when the backend
runs on the same machine. It refuses directories, executables (any `x` bit) and programs, scripts,
installers and link files by extension.

Keep `AGENTBOX_UI_FILE_ROOTS` as narrow as your use allows: any non-hidden, non-denylisted file below
it that a chat mentions becomes readable by paired devices.

**Artifacts** (`GET /api/artifacts`, MCP tool `artifact_list`, read-only) list the files chats named, with their
chats; they open through the same per-chat endpoint and rules (there is no endpoint that takes any path). A file
the rules refuse is never listed. Only chats the board shows: no hidden sessions, no other profile. The index
(`data/artifacts/<profile>.db`) keeps paths, chat titles and the first 64 KB of text files for search.

## The box's browser in the apps

The phone and desktop app show the box's own Chrome (its page `/browser/`) through a proxy on `127.0.0.1`
(`app/modules/expo-iroh/rust/box-browser-proxy`, ADR 0059) over the app's own iroh connection. Loopback is open to
other apps and websites on the device, so the proxy runs only while the screen or window is open (closed on leaving,
after a minute in the background, on sign-out and account switch), listens on a random port and answers only with a
256-bit per-session secret (entered once in the URL, then an HttpOnly SameSite=Strict cookie; never logged, never sent
to the box). Host must be the proxy, Origin the proxy's own or absent (required on the WebSocket upgrade), other
sites' requests (`Sec-Fetch-Site`) are refused, and only GET/HEAD of `/browser/…`, `/_next/static/…` and
`/favicon.ico` go through: never `/hermes/…` or `/api/…`. The page is remote content: on the phone a WebView with no
bridge, no windows, no files and no navigation off the proxy; in the desktop app a window of its own with no IPC
(Tauri refuses app commands from remote origins, the commands also check the caller is the main window) and a
navigation guard for the proxy's origin only. Cleartext is allowed for `127.0.0.1` only (iOS
`NSAllowsLocalNetworking`, an Android network security config).

## Plugins

Plugins ([ADR 0015](decisions/0015-plugin-host.md), [plugins.md](plugins.md)) add tabs whose data and
actions come from a backend module. What protects what:

| Risk | Control |
|---|---|
| Plugin code in the backend (full Node authority) | Bundled plugins (`server/plugins/<id>/`) are reviewed like any other code. Plugins the user installs (Settings → Plugins, ZIP or https URL; [ADR 0017](decisions/0017-installing-plugins-and-settings-layout.md)) run with the same authority: the confirmation dialog says so before anything is installed, shows the exact source and what the plugin asks for, and installed plugins start **switched off** until the user consents. Every module, bundled or installed, may import only `src/plugins/api.mjs` and its own `./*.mjs` files and must not use `process`, `globalThis` (or `global` / `window` / `self`), a bare `fetch`, network objects, `eval`, `new Function`, `require` or `import()`: the host refuses it before it is written or loaded. The network goes only through `ctx.http.fetch` to declared hosts (below). A tripwire, not a sandbox: install only plugins from sources you trust; a child-process runner is the next step. |
| A malicious or broken package (Zip-Slip, symlinks, zip bombs, oversized downloads) | Installing is two steps: the backend unpacks into a staging folder and checks, nothing runs; only the confirmation installs. Own ZIP reader (stored/deflate, no ZIP64, no encryption); entry names must be relative without `..`, backslashes, drive letters, NUL or control characters; symlinks and special entries are refused; 10 MB packed, 50 MB unpacked, 500 entries, every entry inflated with its declared size as the ceiling and CRC-checked. URLs: https only, no credentials, the final URL after redirects must be https, 30 s timeout, a hard byte cap while streaming. Ids of bundled plugins and reserved ids are refused; an installed id is replaced only with an explicit `replace` (an update the dialog names). Code lands in `data/plugin-packages/<id>/<sha256>/` (`0600`, directories `0700`), never in `server/`. Install routes sit behind the normal authentication. |
| Plugin code in the clients (XSS, token theft) | None: plugins return declarative JSON views rendered by the app's own components. Markdown goes through the app's renderer, which shows raw HTML as text. Unknown sections become a placeholder. |
| A plugin doing more than it said | Capabilities, default deny (`storage`, `inbox`, `push`, `hermes.chat`, `hermes.chat.events`, `hermes.llm`, `hermes.rpc:<companion>`, `net:<host>`, `net:setting:<key>`, `oauth`), granted by the user when switching it on; a version that asks for more is stopped until the user consents again. No raw network, file or environment access in the API. |
| A plugin talking to the internet ([ADR 0024](decisions/0024-plugins-with-network-and-oauth.md)) | Only `ctx.http.fetch`, only https, only hosts declared as `net:<host>` (one per host, no wildcards) and granted; the consent dialog names each host. Redirects are followed by hand and only to declared hosts (Authorization dropped on a host change); timeout, answer size (25 MB) and request size bounded; no `Host`, `Cookie` or proxy headers. A host from a URL setting (`net:setting:<key>`, [ADR 0029](decisions/0029-network-host-from-a-setting.md)) is shown by name in the consent and granted for that host only; another host needs consent again and clears secrets bound to it (`forHost`); plain http only to loopback with `AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST=on`. |
| Account tokens (OAuth) | The host runs the flow: PKCE (S256), a random one-time `state` that expires after 10 minutes, the redirect to the backend's own loopback address. The callback is the only plugin route outside the auth gate and accepts nothing but a valid, unused state of that plugin (400 otherwise; a static page with CSP `default-src 'none'`). Tokens live in `data/plugins/oauth.json` (`0600`), never in an API answer, `config.json` or logs; plugins get the access token only through `ctx.oauth.token()` / `ctx.http.fetch(…, { oauth: true })`. `invalid_grant` drops them and asks to reconnect; disconnect revokes at the provider. The user's own OAuth client (id and secret as plugin settings, the secret write-only). Mails asks for exactly `gmail.modify` (read, labels, drafts, send; no permanent delete). |
| Secrets in responses, files or logs | Settings of type `secret` are write-only: stored in `data/plugins/secrets.json` (0600) or `AGENTBOX_UI_PLUGIN_<ID>_<KEY>`, never part of an API response (the UI shows "set"), never in `config.json`. |
| An irreversible action from a stolen session, a stale draft or a prompt injection | Actions declare an effect. `external` ones need the plugin's own setting (default off), a confirmation that shows the backend's summary of exactly what will happen, and a one-time approval token (5 minutes) bound to the item's revision and a hash of the content; a change in between makes the backend refuse it. Every external action leaves an inbox entry with the device or user that approved it. |
| Mail content steering an agent | The Mails plugin reads and writes the mailbox only through its own provider connection (today the Gmail API with the OAuth tokens above); Hermes never touches the mailbox and has no tool, MCP server or plugin for it ([ADR 0025](decisions/0025-mails-provider-only.md)). The AI work is one completion without tools (`ctx.hermes.complete` → the gateway's `llm.oneshot`, capability `hermes.llm`) on the thread the plugin hands over, between markers and declared as untrusted data; the answer is parsed as JSON data and nothing in it is run. Agentbox holds no model keys. The Google provider never calls delete, trash, spam or "mark as read". Mailbox changes without approval are only reversible ones (`effect: internal`): archive / unarchive (remove or add `INBOX`) and adding or removing the user's own labels (never system labels). Labels come only from the mailbox's own list (model output outside it is dropped), and the plugin removes only labels it set itself. Drafts to addresses outside the thread are flagged; sending needs the setting and an approval of the exact text. |
| Bypassing authentication | All plugin routes sit behind the same gate as the rest of `/api` (token, device cookie, iroh allow-list, or the proxy in proxy mode). Plugins cannot add routes of their own. |
| A crashing plugin | Hook errors are caught (502, logged), hooks time out (30 s, actions 180 s), timers go through `ctx.every` / `ctx.after`, which catch. The rest of the backend keeps running. |

**Paseo's phone pairing** ([ADR 0054](decisions/0054-paseo-phone-pairing.md)). The pairing link holds the
daemon's server id and public key; it does not expire and Paseo has no per-device revoke, so whoever has it controls
the coding agents whenever phone access is on. Phone access (`relay.enabled`) is off unless switched on; switching
it on and showing the code are for the backend's user only (`ownsAccess`: a paired device or the board token, in
proxy mode the box's owner, never a colleague, whatever their rights, the MCP or system-bot token, or a cookie
request from a foreign page); anyone who reaches the section may switch it off, which disconnects every phone at once. The link is fetched
only by the explicit *Show code* action and travels only in that answer: never in `GET` of the section, a log line,
an action message, the undo summary, the event stream or a stored cache.

**Proton Pass** ([ADR 0058](decisions/0058-proton-pass-plugin.md)). The plugin gives agents logins from the vault an
access token grants. What it does:

- Only the box's owner connects it, changes its settings, switches it on or runs its setup (manifest `ownerOnly`,
  409 `owner_only` for colleagues and tokens of tools); anyone who may manage plugins can switch it off.
- The token is a write-only plugin secret. It reaches pass-cli only in the environment of `login`, never argv or any
  other command. pass-cli (2.8.2, downloaded only from proton.me and used only when its SHA-256 matches the hash in
  the code, or a path the owner set) runs with its own minimal environment and its session in
  `data/plugins/proton-pass/session/` (0700). Changing or removing the token, or switching the plugin off, logs that
  session out and deletes its files.
- Agents reach the vault only through the plugin's loopback door (its own token, 0600, only `POST /v1/<tool>`; no
  `Origin`, forwarding headers or foreign `Host`). The board's, the MCP and the system bot's tokens do not work
  there, and the door's token does not work on the main port. The MCP server agents start holds neither Proton's
  token nor a session.
- Values do not come back from the tools: search answers metadata, create and update answer ids, filling answers
  which fields took a value. Reading in plain text is a switch, off by default (the tool is not listed while off);
  off means only that no tool returns a value into the chat (see below for what an agent with a terminal can still do).
  Every tool that touches a secret needs a reason, sent to Proton and kept in a local activity log (no values) that
  only the owner sees. Errors of pass-cli, which can quote input, are reduced to a fixed text; the log gets the first
  lines with every value of that call, and anything that looks like a token, replaced. No delete tool.
- Filling: exact origin of one of the item's websites (no subdomains or lookalikes), https only (http only on
  loopback), checked on the tab, the frame and inside the page in the same step as the write; refused while a person
  holds the browser (`browser.lock`); the DevTools address is loopback only; top frame only.
- The MCP entry goes only into the profiles the owner names (default: the default profile; never Ace's own profile or
  the one that answers other boxes) and into Claude Code / Codex configs only with a separate switch (default off).
  Switching off removes exactly those entries.

What it does **not** protect, said plainly:

- **The vault granted to the token is the real boundary.** Agents run as the same Unix user as the backend. An agent
  with a terminal can in principle read the plugin's data dir (the pass-cli session, the door's token), call the door
  itself, or read a filled field back from the page with its own browser tools. Switching reading off does not change
  that: while running commands with secrets is allowed (default on), the door's `resolve` tool hands values to
  whoever holds the tool token, the wrapper is meant for exactly that, and a command it starts can write a value to a
  file or print it base64-encoded, which the masking does not catch. Switch running commands off as well if agents
  should only fill; the session files stay reachable either way. The controls above keep values out of
  chats, logs, answers and the model provider by default; they do not stop an agent (or a prompt injection driving
  one) that sets out to get them. Give the token **a vault of its own for agents**, with only what they need, the
  role viewer where they need not write, and revoke the token in Proton Pass if in doubt.
- **A password change passes through argv.** `pass-cli item update` (2.8.2) takes values only as `--field
  password=…`; for the moment it runs the new value is in `/proc/<pid>/cmdline`, readable by processes of the same
  user and, unless `/proc` is mounted with `hidepid`, of other users. New logins never do (stdin template, or a
  password pass-cli generates itself).
- **Running commands with secrets** (a switch, default on) masks the values in the command's output; a command that
  prints a value encoded, split or reversed is not caught. The values are in the child's environment, readable by
  the same user while it runs.
- **Reading switched on** puts the value into the chat history and sends it to the model provider.
- The local activity log is best effort; Proton's audit log of the token is the authoritative record.

Known limits: any paired device or proxy user can approve an external action and install a plugin
(there are no per-device scopes yet); bundled and installed plugins run in the backend process with its
permissions; packages are not signed (the user decides by source).

## Ace's data sources

Ace's own Hermes profile reaches the user's MCP servers only through grants in *Settings → Ace → Datenquellen*
([ADR 0035](decisions/0035-ace-least-privilege-own-memory.md)).

| Risk | Control |
|---|---|
| Ace gets a write tool | A grant writes `tools.include` with the read tools the user confirmed; the backend refuses anything else (400). Secrets and destructive tools are never granted. On every start the profile is reduced to the grants again. |
| Hermes' trust tier widens what runs | The tier (`full`: no approval; `untrusted`: Hermes asks, and Ace's sessions decline) only decides whether the granted tools run without asking. It never adds a tool: the include list stays the boundary, an ungranted server stays off. A new grant is `full` unless the user chose *Mit Rückfrage*; the grant confirmation and *Empfohlen* say so. An older grant changes only by the user's click, never on start or update. |
| Ace raises his own trust | Only the user sets it (`PUT /api/system-bot/sources/<n>/trust`, people only: bot and MCP tool tokens get 403). His Hermes administration cannot write `mcp_servers` of his profile, and a grant drops the served profile's own `trust` key. Values other than `full`, `untrusted` or `null` are refused (400). *Ohne Rückfrage* needs a confirmation in the UI. |

## Ace's helpers

Ace can ask another Hermes profile a question in a hidden session
([ADR 0043](decisions/0043-ace-asks-a-hidden-helper.md)). That profile may hold write access Ace must not have.

| Risk | Control |
|---|---|
| A helper changes something | The Hermes plugin `agentbox-consult` judges every tool call of a helper session: read tools run, write tools need the user's approval for that one call, secrets, destructive and unknown tools are blocked. Only MCP servers, `skills` and `session_search` are loaded: no terminal, files, code, browser, messaging, cron, delegation or memory. |
| The boundary is missing or broken | Fail closed: the question goes out only after the plugin confirmed the policy for that session; otherwise the consult is refused and logged. Hermes blocks a call when the hook raises or times out. Settings that skip approvals make the plugin block the write. |
| Ace approves for himself | He has no tool for it. Approvals reach the user (inbox, push) with *once* or *deny*. The bot's token cannot answer them. |
| An approval runs out, and nobody notices | Nothing is executed. The backend keeps an unread inbox entry with the tool and its arguments, whatever Ace decides; tool tokens cannot remove it. *Ask again* only repeats the question and never runs the call. An answer that comes too late counts as run out. |
| Text in an answer steers Ace | The answer reaches him as data. It never counts as the user's word, and his autonomy limits stay. |
| Loops and cost | Limits per day, at the same time, per run and per follow-up, a run time limit, and a pause for the same question. |

Known limits: the classification trusts a server's `readOnlyHint` and tool names, so a server that labels a write tool
as reading gets it run; while another process reloads that profile's plugins the hook is missing for a moment (the
loaded tool sets stay reduced); an external memory provider of the profile may store the exchange.

## Ace's suggestions

| Risk | Control |
| --- | --- |
| Text in a task makes Ace advertise something harmful | The AI answers in a session without tools and can only pick an entry Agentbox has verified; answers with links, without two tasks as evidence or about anything else are dropped |
| Something is installed without the owner | The backend can only read the box (fixed list in `src/box-read.mjs`); installing is the owner's tap in the normal dialog |
| Somebody does not want to be watched | The first post comes a day before the first look and turns it off; so does Settings → Ace |

## People of a box

With `AGENTBOX_UI_MEMBERS=1` the proxy names the person of every request, and `server/src/access.mjs` decides about every
route and live event ([ADR 0053](decisions/0053-people-and-rights.md)). A name in a message or a request body never counts.
Rights limit what people do in the app. Whoever may write to Ace can ask him for things they may not do themselves: he is
told their limits, and agentbox limits his tools while he works for them. Give the right to write only to people you trust.

## What is stored where

| Location | Contents | Protection |
|---|---|---|
| `.env` | `AGENTBOX_UI_TOKEN` and settings | File mode `0600`; git-ignored |
| `data/devices.json` | Paired devices: name, iroh endpoint id, hash of the cookie secret, timestamps | `0600` |
| `data/iroh/` | Gateway key, gateway access config, gateway log, downloaded binary | Directory `0700`, config `0600` |
| `data/push-gate.json` | Held push titles, previews and links, recipient IDs and access criteria, hashed destinations, availability times, session flags, state keys and daily count | `0600` |
| `data/vapid.json`, `data/push.json` | Web Push key pair; push subscriptions and FCM tokens per device | `0600` |
| `data/inbox.json` | Inbox history: chat titles, short excerpts of requests and replies, answers; automation reports (up to 8,000 characters each) | `0600` |
| `data/automations.json` | How far the cron / webhook scan got (timestamps and recent run ids) | `0600` |
| `data/board.json`, `data/media/` | Manual columns, drafts, outbox, copies of sent media | – |
| `data/plugins/config.json` | Which plugins are on, the capabilities granted, their settings (no secrets) | `0600`, directory `0700` |
| `data/plugins/secrets.json` | Secret plugin settings (write-only in the UI) | `0600` |
| `data/plugins/oauth.json` | OAuth tokens of plugins with the `oauth` capability (access, refresh, expiry, the account's name); never sent to a client | `0600` |
| `data/plugins/<id>/` | A plugin's own storage (e.g. the Mails plugin's thread cache, with retention) | `0600`, directory `0700` |
| `data/plugins/proton-pass/` | pass-cli (`bin/`), its session (`session/`, `home/`), the door's token (`tool-token`) and address (`tools.json`), the activity log (no values), what it set up where (`managed.json`), a hash of the access token (`state.json`) | `0600`, directories `0700` |
| `data/plugin-packages/` | Installed plugins' code (`<id>/<sha256>/`), `installed.json` (source, version, time), `.staging/` (checked, not yet confirmed; wiped on start) | `0600`, directories `0700` |
| `data/artifacts/<profile>.db` | The artifact index: paths, kinds, sizes, chat ids and titles, the first 64 KB of text files (search); rebuilt when deleted | `0600`, directory `0700` |
| `data/system-bot.json` | Ace's state: log, posts, rules, his questions to helpers with context and answers (the latest 100) | `0600` |
| `<Hermes profile>/agentbox-ui-consult/` | Which tools each helper session may use | `0600`, directory `0700` |
| `data/tailscale/` | State of the userspace Tailscale daemon (Tailscale modes) | Directory `0700` |
| Browser (web app) | iroh key and remembered endpoint (`localStorage`), the device cookie (HttpOnly), preferences, the offline cache (IndexedDB), the service worker's cache of the app shell (never API responses) | Browser storage of the web app's origin |
| Phone app | iroh key and gateway in Keystore / Keychain; cache and media in the app's documents directory | OS app sandbox |
| Desktop app | token or pairing in the macOS Keychain; cache in the webview's IndexedDB | App sandbox, Keychain |

The backend writes to `$HERMES_HOME` (and to Claude Code's and Codex's config) only through the Skills & MCPs
library, on your action: one MCP server entry, `skills.disabled`, skill folders; atomically with a `.bak`,
never `auth.json`, token stores or `.credentials.json` (see [Library](#library-skills-and-mcp-servers)). Bundled
plugins' host parts write their own entries the same way when switched on (Paseo: Hermes profiles; Proton Pass: the
profiles the owner names and, only with its switch, Claude Code / Codex) and remove exactly those when switched off.
Backups and moving to a new machine:
[secrets-and-state.md](secrets-and-state.md).

## Library (skills and MCP servers)

- Every `/api/library/…` route is behind the same auth as the rest of the API.
- **Secrets:** MCP env and header values never leave the server. Views carry key names, a "set" flag
  and `${VAR}` reference names; secret-looking arguments and URL query values are masked. Updates are
  write-only (a key without a value keeps the stored one). Nothing logs them; *Test connection* output
  is scrubbed of them. Disabled Claude servers parked in `data/library/disabled-mcp.json` keep their
  values (`0600`).
- **Paths:** skill files are addressed relative to their skill folder; absolute paths, `..`, hidden
  segments and symlinks that lead out of the folder are refused (checked on the real path). Names of
  new skills and servers: letters, digits, `- _ .`. Uploads: at most 500 files and 10 MB.
- **Processes:** *Test connection* starts the server (stdio) or calls it (HTTP), only on an explicit
  click, with a timeout. Git import clones only public https URLs (no credentials in the URL, no
  prompts). The registry runs `hermes skills install` into a scratch home, never with `--force`.

## Known limits

- Any process on the host can reach `127.0.0.1:8787`. In iroh mode such a process could send a forged
  `X-Iroh-Remote-Id`. It would need the endpoint id of a paired device, but endpoint ids are public
  keys, not secrets. On a shared multi-user machine, other local users count as trusted.
- An approval answered from a device runs on the host with Hermes' permissions. A stolen, unlocked
  phone is as dangerous as an open terminal: remove it from any other device or the host. While it is
  still paired it can also pair a new device (unless `AGENTBOX_UI_PAIRING=host`); the other devices are
  told about every new device.
- The public relays are run by a third party. They cannot read content, but they see who talks to
  whom and when.

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting: the repository's
**Security** tab → **Report a vulnerability**. Include the affected version or commit, the steps to
reproduce, and the impact you see. Fixes are released as normal commits and noted in the changelog
once users can update.
