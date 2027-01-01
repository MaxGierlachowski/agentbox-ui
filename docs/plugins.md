# Plugins

Plugins add tabs next to Board and Inbox. They run on the backend; every client (iOS, Android, the
desktop app, the app's web build) renders the views they return with its own components. No plugin code
runs in a client. Design and reasons: [ADR 0015](decisions/0015-plugin-host.md).

- [Using plugins](#using-plugins)
- [Installing a plugin](#installing-a-plugin): ZIP or URL, confirmation, update, remove
- [Writing a plugin](#writing-a-plugin): files, manifest, `ctx`, views, actions, tests, demo
- [HTTP API](#http-api)

## Using plugins

Settings → **Plugins** lists every plugin the backend offers, installed ones first, then the bundled
ones: icon, name, version, source (*installiert* / *gebündelt*), state and a switch. Switching one on shows
what it may do (its capabilities) and needs a yes. The **gear** opens its settings, a form generated from
the manifest, in the same place (on the desktop under the app's normal header, *Plugins › Name*; on a
phone as a screen). Secret fields are write-only: the app shows "set" or "not set", never the value. The
**⋯ menu** has *Einstellungen*, *Neu laden* (stop, load the code again, start; no backend restart),
*Logs anzeigen* (the last 200 lines: install, start, errors, the plugin's own `ctx.log`) and, for installed
plugins, *Entfernen*.

Deep links: `/settings?section=plugins`, `/settings/plugins/<id>` (also in the desktop app, where they open
inside the home screen); in the demo `/demo?settings=plugins/<id>`.

A switched-on plugin's tab appears in the desktop header (⌘5 … ⌘9, in header order) and in the ⌘K palette.
On a phone or tablet the bottom bar keeps its four home tabs and gathers every plugin tab under the
*More* tab ([ADR 0044](decisions/0044-artifacts.md)): it opens a bottom sheet with *Artifacts* in its first row,
then the plugin tabs and *Manage plugins* (selected while one of them is open). A card opens its detail: on a phone as a screen, on the desktop next to the
board. Cards move by the menu (right click on the desktop, long press on touch screens) or by dragging
them onto another column (desktop).

Actions that leave the machine (sending a mail, deleting something) are **external**: the app shows what
exactly will happen (the backend's summary) and runs it only after the confirmation. The approval is good
once, for 5 minutes, and only for that state of the item; if the item or the text changed, the app asks
again. Every external action leaves an entry in the inbox.

Plugins can be switched off for the whole backend with `AGENTBOX_UI_PLUGINS=off`
([configuration.md](configuration.md)). The example plugin is a developer fixture: it is listed only with
`AGENTBOX_UI_PLUGINS_DEV=on` (and in the demo).

Plugin tabs render the same on every platform: the phone apps, the web app and the desktop app.

## Installing a plugin

Settings → Plugins → **Plugin installieren**, two ways:

- **ZIP-Datei:** pick a `.zip` or drop it on the dialog (desktop). The package is a plugin folder
  (`plugin.json`, `server.mjs`, more `.mjs`), either at the root of the ZIP or in one top-level folder (as
  GitHub's "Download ZIP" makes it). At most 10 MB packed, 50 MB unpacked, 500 files.
- **Von URL:** an https address of a `.zip`, a GitHub repository (`https://github.com/owner/repo`, its
  default branch), a tree (`…/tree/<ref>`) or a release (`…/releases/latest`, `…/releases/tag/<tag>`: its
  first `.zip` asset, else the source code).

**Prüfen** sends it to the backend, which unpacks and checks it without running anything (paths, no
symlinks, sizes, `plugin.json`, the import rules of [`server.mjs`](#servermjs)). The confirmation shows
name, version, id, source (as entered and as downloaded), size, tabs and the capabilities it asks for,
with the warning that plugins run with the backend's rights. **Installieren** puts it into
`<data>/plugin-packages/<id>/` and loads it at once, **switched off**; switching it on is the normal
consent. Installing a plugin that is already installed is an **update** (the dialog says which version
it replaces); it keeps its switch, settings and grants, and asks again if the new version wants more.
**Entfernen** deletes an installed plugin with its code, settings, secrets and storage. Bundled plugins
can only be switched off.

Errors come back as the backend's message: a broken ZIP or manifest (400), too big (413), an id that a
bundled plugin uses (409), a download that failed (502). Design and checks:
[ADR 0017](decisions/0017-installing-plugins-and-settings-layout.md).

## Writing a plugin

### Files

```
server/plugins/<id>/
  plugin.json   manifest
  server.mjs    the backend half (default export: definePlugin({...}))
  demo.mjs      optional: fixtures for the demo mode (fictional data only)
  *.mjs         optional: more modules of the plugin, imported as ./name.mjs
```

A plugin module may import **only** `../../src/plugins/api.mjs` and its own `./*.mjs` siblings, and must not
use `process`, `globalThis`, `fetch`, `WebSocket`, `eval`, `new Function`, `require` or dynamic
`import()`. The host refuses a plugin that does (`lintPluginSource` in `server/src/plugins/host.mjs`), and
`server/test/plugins.test.mjs` checks every bundled plugin. Everything else goes through `ctx`.

v1 loads only plugins bundled in the repository (reviewed code). `server/plugins/example/` is the
smallest complete plugin and the host's test fixture; `server/plugins/mails/` is the full example: setup
states, timers, a cache with retention, an external action, its own provider connection (`net:<host>`,
`oauth`) kept in step with the board (archive, labels, threads handled elsewhere), and AI work in Hermes as a
tool-less completion (`hermes.llm`). Its mail providers are modules behind one interface (`providers.mjs`:
`ready`, `sync`, `mailbox` with `getThread`, `listLabels`, `label` / `unlabel`, `archive` / `unarchive`,
`createDraft`, `send`; today `google.mjs`), the AI part is `ai.mjs` (prompt, JSON answer, label choice). A
pattern worth copying: the plugin reads the outside data itself and hands Hermes only what the model needs,
marked as untrusted; Hermes never gets tools or credentials for it ([ADR 0025](decisions/0025-mails-provider-only.md)).

### Manifest (`plugin.json`)

```jsonc
{
  "id": "example",                 // [a-z][a-z0-9-]{0,39}, same as the folder
  "name": "Example",
  "version": "0.1.0",              // semver
  "apiVersion": 1,
  "description": "…",
  "icon": "puzzle",                // lucide name from the clients' list (puzzle, mail, inbox, calendar, list-todo, …)
  "capabilities": ["storage", "inbox"],
  "tabs": [{ "id": "example", "label": "Example", "view": "board" }],
  "settings": [
    { "key": "greeting", "type": "string", "label": "Greeting", "default": "Hello" },
    { "key": "limit", "type": "number", "label": "Cards", "min": 1, "max": 50, "default": 3 },
    { "key": "mode", "type": "enum", "label": "Mode", "options": [{ "value": "calm", "label": "Calm" }] },
    { "key": "allowPublish", "type": "boolean", "label": "Allow publishing", "default": false },
    { "key": "tags", "type": "string[]", "label": "Tags" },
    { "key": "token", "type": "secret", "label": "API token" },
    { "key": "serverUrl", "type": "string", "label": "Server" },        // with net:setting:serverUrl: the host to reach
    { "key": "serverToken", "type": "secret", "label": "Token", "forHost": "serverUrl" },  // cleared when that host changes
    { "key": "server", "type": "string", "label": "Server", "when": { "mode": "calm" } }  // shown only while mode is calm
  ],
  // only with the oauth capability (ADR 0024), see "Network and OAuth" below
  "oauth": { "provider": "Example", "authorizeUrl": "https://login.example.com/authorize", "tokenUrl": "https://auth.example.com/token", "scopes": ["read"], "pkce": true, "clientIdSetting": "clientId", "clientSecretSetting": "clientSecret" },
  "requires": { "hermesPlugins": [] },   // informational: companion plugins in Hermes (only with hermes.rpc)
  "dev": false                            // true = listed only with AGENTBOX_UI_PLUGINS_DEV=on
}
```

Tab ids on the clients: `plugin:<id>` when the tab's id is the plugin's id, else `plugin:<id>.<tab>`.
Deep links: `#/plugin:<id>` and `#/plugin:<id>/<item>`.

### Capabilities

Granted all together when the user switches the plugin on; nothing else is available (default deny).

| Capability | ctx | What it allows |
|---|---|---|
| `storage` | `ctx.storage.get/set/delete/list` | JSON values in `<data>/plugins/<id>/<key>.json` (0600, at most 5 MB each) |
| `inbox` | `ctx.inbox.add({ title, text, body, level, item, key })` | Inbox entries (source `plugin`, grouped by the plugin's name; `item` makes "Open" jump to it; `key` makes it idempotent) |
| `push` | `ctx.push.notify({ title, body, item })` | A notification under the device switch "Plugins". Put no content in it ("3 new mails"), see [security.md](security.md#push-payloads) |
| `hermes.chat` | `ctx.hermes.chat({ title, text })` → `{ sessionId }` | Create a prefilled Hermes chat in *New Task* (a draft): it runs only when the user sends it, so text built from outside content never reaches an agent with tools unseen. An action that returns `{ chat: { sessionId } }` opens it in the client. `ctx.hermes.findChat(sessionId)` → `{ sessionId }` or null: that chat if it still exists, under its current id (a started draft is followed to its session), so an item can open its chat again instead of creating another |
| `hermes.llm` | `ctx.hermes.complete({ instructions, input, task, maxTokens, temperature, timeoutMs })` → `{ text }` | One stateless completion with Hermes' model and no tools (the gateway's `llm.oneshot`): text in, text out. `task` (`[a-z][a-z0-9_]*`) selects Hermes' `auxiliary.<task>` settings (model, timeout); input up to 200 000 characters, `maxTokens` ≤ 16 000, 180 s default timeout. Put outside content in `input` between markers and say in `instructions` that it is data; nothing the model answers is run |
| `hermes.rpc:<companion>` | `ctx.hermes.rpc(companion, method, params, { timeoutMs })` | Call `plugin.<companion>.<method>` on the Hermes gateway (a companion Hermes plugin's `ctx.register_rpc`). No bundled plugin uses it |
| `net:<host>` | `ctx.http.fetch(url, { method, headers, body, timeoutMs, oauth })` → `{ status, ok, headers, text }` | https to exactly that host (one capability per host, no wildcards); redirects only to declared hosts; 30 s default timeout (≤ 120 s), answers up to 25 MB, a string body up to 10 MB. `oauth: true` adds the plugin's access token and retries once after a 401 with a refreshed one |
| `oauth` | `ctx.oauth.status()`, `ctx.oauth.token()`, `ctx.oauth.disconnect()` | An account connection described by the manifest's `oauth` block; the host runs the flow and keeps the tokens (see below) |
| `net:setting:<key>` | `ctx.http.fetch(url, …)` | Like `net:<host>`, for the host in the URL setting `<key>` (a `string` setting): self-hosted products. Consent names the concrete host and holds only for it; another host in the setting needs consent again (see below, [ADR 0029](decisions/0029-network-host-from-a-setting.md)) |
| `hermes.chat.embedded` | hook `chatCompose(ctx, …)`, a `chat` section, `chatChanged` with `embedded` | One hidden Hermes chat per item, shown only in the item's detail (below, [ADR 0046](decisions/0046-item-chat.md)). Not on the board, in the Chat tab, in search or archives, never seen by Ace or the board tools; same approvals as any chat |
| `hermes.chat.events` | hook `chatChanged(ctx, event)` | Hear what happens to the chats this plugin opened with `ctx.hermes.chat`: started, a finished turn (with the last answer), another column, archived, deleted. Needs `hermes.chat` ([ADR 0030](decisions/0030-plugin-chat-lifecycle.md), below) |

Always available: `ctx.id`, `ctx.manifest`, `ctx.settings()` (values with defaults, no secrets),
`ctx.secret(key)`, `ctx.hermes.connected()`, `ctx.emit(type, ids)` (`items` / `item` / `status`: clients
refetch), `ctx.status(state, message)` (`ok`, `setup`, `error`, shown in Settings), `ctx.every(ms, fn)` and
`ctx.after(ms, fn)` (timers that are cleared on stop and whose errors are logged, never thrown into the
backend), `ctx.log.info/warn/error`.

### Network and OAuth ([ADR 0024](decisions/0024-plugins-with-network-and-oauth.md))

A plugin never uses `fetch` itself (the host refuses the module); it declares each host as `net:<host>` and
calls `ctx.http.fetch`. To connect a user's account, add the `oauth` capability and an `oauth` block:

| Field | |
|---|---|
| `provider` | Name shown in the settings and the consent dialog ("Google") |
| `authorizeUrl`, `tokenUrl`, `revokeUrl?` | https; the hosts of `tokenUrl`, `revokeUrl` and `accountUrl` must be `net:` capabilities too |
| `accountUrl?`, `accountField?` | Read once after connecting (GET with the token) to show "connected as …" (`accountField`: a path like `emailAddress`) |
| `scopes` | Exactly what the plugin needs |
| `pkce` | Always `true` (S256) |
| `clientIdSetting`, `clientSecretSetting?` | A `string` and a `secret` setting of the plugin: the user's own OAuth client |
| `extraParams?` | Extra query parameters for the consent page (e.g. `access_type: offline`) |
| `when?` | Show the connection block only while these settings have these values |

The settings page gets a *Connection* block: *Connect with <provider>* opens the consent page, whose redirect
lands on the backend's loopback address (`/api/plugins/<id>/oauth/callback`, a one-time `state`); a device
elsewhere pastes the address the browser ended up on. Tokens stay in `data/plugins/oauth.json`; refresh, the
401 retry and *Reconnect* (setup state after `invalid_grant`) are the host's. After connecting or disconnecting
the plugin restarts, or gets `oauthChanged(ctx, status)` when it defines that hook.

### A server the user enters ([ADR 0029](decisions/0029-network-host-from-a-setting.md))

For a product that runs anywhere (Plane Cloud or a self-hosted Plane, GitLab, …) declare `net:setting:<key>`
for a `string` setting that holds its URL. `ctx.http.fetch` then reaches that setting's host (https; any path).

- **Consent shows the host** ("talk to `plane.example.com` (from the setting *Plane instance URL*)") and is
  stored with it (`PluginInfo.hosts`). While the setting is empty nothing can be reached.
- **Another host = consent again.** Saving a URL with another host drops the grant; the plugin's settings show
  the capability as not allowed with *Agree*. The client sends the host the user saw (`consentHosts`); if the
  URL changed meanwhile the backend answers 409.
- **`forHost` on a secret** (`"forHost": "<url setting>"`, needs the matching capability): the secret is cleared
  when that host changes, so a token is never sent to another server. A new token saved together with the new
  URL is kept.
- **http** only to `localhost` / `127.0.0.1` / `[::1]`, and only with `AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST=on`
  (a local test instance; [configuration.md](configuration.md)). Static `net:<host>` stays https-only.
- Check the token right after the settings change (`settingsChanged` or `start`) and report with
  `ctx.status('ok', 'Connected as … · workspace …')`: Settings shows an `ok` message as a quiet success line,
  `setup` / `error` as a notice.

### Chats the plugin opened ([ADR 0030](decisions/0030-plugin-chat-lifecycle.md))

With `hermes.chat.events` the plugin's `chatChanged(ctx, event)` hook hears about the chats **it** opened with
`ctx.hermes.chat` (never other chats). `event`: `{ chatId, sessionId, event, column, running, archived, title?,
lastAssistantText?, finishedAt? }`, `event.event` one of:

| Event | When |
|---|---|
| `started` | The user sent the draft; `sessionId` is the session now |
| `turn` | Busy → idle: Hermes finished an answer (`lastAssistantText`, up to 20 000 characters; `finishedAt`) |
| `column` | The chat moved to another board column (`new`, `doing`, `waiting`, `done`) |
| `archived` | Archived or restored on the board |
| `deleted` | The draft was discarded |

`chatId` is what `ctx.hermes.chat` returned (keep it on your item). Delivery is at least once: make writes
idempotent (Plane keys its summary comment by chat and answer). The host keeps the last state it saw in
`data/plugins/chats.json`, so a restart neither loses nor repeats a finished turn. A plugin's chats are board
chats, never Chat-tab entries.

### An item's own chat ([ADR 0046](decisions/0046-item-chat.md))

With `hermes.chat.embedded` an item can have **one chat of its own**, shown inside its detail (the Mails plugin: one
per thread). It is a real Hermes session (streaming, files, voice, stop, approvals and questions inline, inbox and
push like any chat), created **hidden** (`session.create` with `hidden: true`), so it is on no list.

1. The detail returns a `chat` section: `{ type: 'chat', id, hint?, placeholder?, summary?, go?: { label, after?,
   hint? }, previous?: { label, sessionId } }`. The host fills in `sessionId` (null until the first message). A
   client shows the item around it: the `buttons` section with `quick: true` under the title, the other sections as
   a context area that folds to `summary`, `go` as a button after the section with id `after`, the chat at the
   bottom. Without the capability (or on an older backend) the host drops the section; older clients show a
   placeholder for it and the rest as before.
2. A message from the item (`POST /api/plugins/:id/items/:item/chat`, `{ text, go?, input?, images?, audio?, files? }`)
   calls `chatCompose(ctx, { item, text, go, input, first, actor, lang })` → `{ display, context, title? }`:
   `display` is what the user sees in the thread (their words, "Go: 2 actions"), `context` what Hermes gets besides
   (the first message: everything it needs; later ones: what changed). `input` holds the detail's unsent values like
   an action's. The first message creates the session (`title`) and links it to the item (`data/plugins/chats.json`,
   survives restarts). The text Hermes gets is `display` + `<<<agentbox-context … agentbox-context>>>`; clients show
   the context folded under the message (`ThreadMessage.context`). Put outside content into `context` between your
   own untrusted markers, as for `hermes.chat`.
3. `chatChanged(ctx, event)` hears the item's chat with `embedded: true` and `item`; `started`, `message` (each later
   message), `turn` (with `updates`), `deleted`. Answers may end with one fenced block
   ` ```agentbox-update ` holding a JSON object: the host parses it after the turn (`shared/item-chat.ts`), never
   shows it (also not while streaming) and hands it over as `updates: [{ ok: true, value } | { ok: false, error }]`.
   What the object means is the plugin's (Mails: `draft`, `actions`); check every field, a broken block must change
   nothing. A turn that failed carries `error`.

The SSE event of such a chat's card is `item-chat` (not `session`), so older clients never put it on the board. Board
tools (the tool token of chats and Ace) get 404 for it and do not see its inbox entries. Inbox entries and open
requests of an item's chat carry `itemChat: true`, `plugin`, `pluginItem`; opening one opens the item; its push
names only the plugin.

### `server.mjs`

```js
import { definePlugin, boardView, detailView, PluginError } from '../../src/plugins/api.mjs';

export default definePlugin({
  async start(ctx) {},                                // switched on, or the backend started
  async stop(ctx) {},                                 // switched off; settings changed (unless settingsChanged)
  async settingsChanged(ctx, settings) {},            // optional: instead of stop + start
  async board(ctx, { tab, lang }) { return boardView({ cards, moves, actions, notice, updatedAt }); },  // + columns only if not the board's
  async detail(ctx, { item, lang }) { return detailView({ id: item, title, subtitle, column, revision, sections }); },
  async move(ctx, { item, to, lang }) {},
  actions: {
    archive: { effect: 'internal', async run(ctx, { item, input, actor, lang }) { return { message: 'Archived' }; } },
    send: {
      effect: 'external',
      async prepare(ctx, { item, input }) { return { summary: 'Send "…" to …', details: body, revision, content }; },
      async run(ctx, { item, input, prepared }) { /* exactly prepared.content */ },
    },
  },
  tabActions: { sync: { effect: 'internal', async run(ctx, { tab }) {} } },
  async chatChanged(ctx, event) {},                   // optional, with hermes.chat.events: its own chats' lifecycle
  async chatCompose(ctx, { item, text, go, input, first }) { return { display, context, title }; }, // hermes.chat.embedded
});
```

- Every hook gets `lang` (`de` or `en`, from the client). Texts you do not translate stay English.
- Throw `new PluginError(message, status)` for a refusal the user should read (4xx). Anything else that
  throws is a plugin error: logged, answered with 502, the backend keeps running. Hooks time out after
  30 s, actions after 180 s.
- `move`: the board's `moves` decide what the clients offer (`{ column: ['target', …] | '*' }`); check
  the target in `move()` as well.

### Views (viewVersion 1)

Types: `shared/plugins.ts`.

**Board:** `cards: [{ id, column, title, subtitle, preview, badges: [{ label, tone }], time, unread, ref?, people? }]`
(`ref`: a short key shown before the title in mono, e.g. `WEB-12`; `people: [{ name, initials? }]`: initials
next to the time, the names as tooltip and label),
`moves`, `actions` (tab buttons), `notice: { tone, title, text, buttons }` (setup hints, errors),
`updatedAt`. Tones: `default`, `info`, `success`, `warning`, `danger`, `muted`.

**Columns: the board's by default.** A board without columns gets the board's own (`BOARD_COLUMNS` in
`shared/plugins.ts` and `api.mjs`: `new`, `doing`, `waiting`, `done`, the meaning of
[ADR 0007](decisions/0007-done-only-by-user.md): New = not looked at, Doing = work in progress, Waiting =
the user's turn, Done = only by the user). The view then carries `boardColumns: true` and clients draw it
with the board's parts (the phone's column tabs, the status dot that pulses in Doing); cards move freely
unless the view sets `moves`. Put a finer status into a **badge** instead of another column. Own columns
are possible but not the default: `columns: [{ id, label, tone }]` in the manifest tab
(`"tabs": [{ "id": "x", "label": "X", "view": "board", "columns": [...] }]`) or in the view; the example
plugin does that.

**Detail:** `revision` (changes whenever the item changes) and `sections`, in order:

| Section | Fields | Notes |
|---|---|---|
| `markdown` | `title?`, `text` | The app's Markdown renderer; raw HTML shows as text |
| `facts` | `title?`, `items: [{ label, value }]` | |
| `messages` | `title?`, `collapsed?`, `messages: [{ id, from, to?, date?, text }]` | Plain text, collapsible |
| `checklist` | `id?`, `title?`, `items: [{ id, title, text?, button?, checked?, status?, statusNote? }]`, `selectable?`, `defaultChecked?`, `itemFeedback?: { label?, placeholder? }`, `note?: { label?, placeholder? }`, `buttons?: [button]` | A list of items. `selectable`: a checkbox per item (starting at `defaultChecked`, an item's `checked` wins); `itemFeedback`: a small text field per item, folded until opened; `note`: one text field for the whole list; `buttons`: actions for the whole list, at its end. With any of these `id` is required and every action gets `input[id] = { items: { [itemId]: { checked, feedback } }, note }` (every item, ticked or not). Without them: a plain list, an item may have its own button. `status` (`open`, `done`, `failed`, `needs_you`) with `statusNote`: what became of the item, shown as a badge |
| `draft` | `id`, `title?`, `value: { to, cc, subject, body }`, `editable?`, `changed?: { label, undo?: button }` | Its current value goes into every action's `input[id]`. `changed`: the value was changed for the user (by the item's chat): marked, with an undo button |
| `feedback` | `id`, `title?`, `placeholder?`, `optional?`, `button` | A text field; its text goes into `input[id]`. The button waits for text unless `optional` (extra instructions to an action) |
| `properties` | `id`, `title?`, `items: [{ key, label, value, tone?, options?: [{ value, label, tone? }], selected?, multiple?, action?, disabled? }]` | Rows of an item's properties (state, priority, people, labels …). An item with `action` and `options` is a picker (a menu on the desktop, a sheet on touch); picking runs the action at once with `input[id] = { key, value }` (`value`: an array when `multiple`) |
| `comments` | `id`, `title?`, `comments: [{ id, author, text, date?, mine? }]`, `empty?`, `composer?: { placeholder?, button }` | A plain-text thread, oldest first, and a composer whose text goes into `input[id]` |
| `links` | `title?`, `links: [{ label, url }]` | Links that open outside the app (http(s) only) |
| `buttons` | `buttons: [button]`, `quick?` | `quick`: the item's main actions; with a `chat` section shown under the title |
| `chat` | `id`, `hint?`, `placeholder?`, `summary?`, `go?`, `previous?` | The item's own chat (above); needs `hermes.chat.embedded` |
| `status` | `state: loading / error / info / success`, `text` | |
| `notice` | `notice: { tone, title, text, buttons }` | |

A button: `{ action, label, style: primary / secondary / destructive / ghost, effect: none / internal /
external, confirm?: { title, text, confirmLabel }, disabled?, hint? }`. Every action of a detail view gets
the values of all its `draft`, `feedback`, `comments` (composer) and `checklist` (with inputs) sections as
`input`, by section id. Unsent edits (draft fields, ticks, feedback, typed text) stay on the client while the app
runs: across new revisions, other items and back. A field whose value the server changed meanwhile is a conflict the
user decides (`app/src/lib/item-edits.ts`); the field a button sent is emptied.

Clients show a placeholder for section types they do not know. Add fields, never change their meaning;
a breaking change needs a new `viewVersion`.

### External actions and approvals

1. The client posts the action without an approval. The host calls `prepare()` and returns
   `{ needsApproval, approval: { token, summary, details, hash, expiresAt } }`. Nothing has happened.
2. The client shows `summary` and `details` and, after a yes, posts again with `approval: token`.
3. The host checks the token (this plugin, item and action; not expired; then it is used up), calls
   `prepare()` again and compares the hash over `{ revision, content }`. Only if it matches does `run()`
   get `prepared`. Run exactly `prepared.content`.
4. An inbox entry records the action, its summary, who approved it and whether it worked.

Gate dangerous actions with a setting as well (default off) and leave them out of the view when they are
not possible (`prepare()` should refuse them too).

### Host parts of bundled plugins ([ADR 0033](decisions/0033-paseo-as-a-bundled-plugin.md))

A plugin **shipped with Agentbox** may add to the host itself: agents on the board, usage limits, library
targets, setup in Hermes. That code runs with the backend's rights, so it is never available to installed
plugins: `validateManifest` refuses `host`, `host.*` capabilities, `consentNote` and `ownerOnly` in a package, and the core
never starts a host part of an installed plugin. The sandbox above is unchanged.

```json
{ "host": "host/index.mjs", "capabilities": ["host.agents", "host.limits", "host.library", "host.hermes"],
  "consentNote": "What switching it on changes (shown in the consent dialog)." }
```

`host/index.mjs` (the `host/` folder is not linted; import what you need lazily inside `start`, so a plugin
that is off loads nothing) exports `{ async start(api) { …; return { stop(reason), checks(), fix(check, action) } } }`.
The core calls `start` before the plugin's `server.mjs` starts and `stop(reason)` after it stops: `reason` is
`'disabled'` when the user switched the plugin off, otherwise a restart, reload, settings change or shutdown
(undo setup that should outlive restarts only on `'disabled'`).

`api` is the plugin's own context — `settings()`, `stored()` (saved values only; `env(key, flag)` is the
backend's configuration as fallback), `secret(key)`, `status(state, message)`, `log`, `granted(cap)`,
`changed()` (the checks changed), `dataDir` — plus the extension points, each refused without its capability:

| Extension point | Capability | What it does |
|---|---|---|
| `agents.register(source)` → unregister | `host.agents` | An **agent source** (`server/src/agent-sources.mjs`, its header lists the members): agents per chat (chips, Doing until nothing is pending), timelines, permissions answered from the inbox, open inbox items, inline thread items, the transcript scan on each poll (`store.toolRefs` with LIKE patterns as bound parameters), follow-up turns on their way (`wake`), image roots, and the subscription accounts its agents run on for Settings → Usage (`subscriptions()`, [features.md, Usage](features.md#usage)). Its id is the plugin id; clients get its `label`. |
| `source.limits` | `host.limits` | `limitTextOf`, `pool()` / `poolAt()`, `decorate(agent)` (account), `canContinue()`, `continueAgent(id)`, `hermesText(block)`: usage limits of its agents (ADR 0021). Ignored without the capability. |
| `library.register({ providers })` → unregister | `host.library` | Claude config dirs of the coding agents it runs, as Skills & MCPs targets (`providers()` in the shape of Paseo's `agents.providers`). |
| `library.targets()` | `host.library` | The coding agents' config dirs (Claude Code, Codex, and what other plugins registered) as library targets, for a host part that writes an MCP server of its own there with `src/library/mcp.mjs` `writeServer` on the owner's opt-in (Proton Pass, [ADR 0058](decisions/0058-proton-pass-plugin.md)). |
| `routes.alias(method, re, to)` → unregister | `host.agents` | An older path answered as a generic route while the plugin is on (`to(match)` returns the generic path). |
| `hermes.reloadMcp()` | `host.hermes` | Ask Hermes to load changed MCP servers. Writing Hermes' configs is the plugin's own code (`host.hermes` is the user's consent to it). |
| `inbox.*`, `notify(ev)`, `cards.changed(ids)`, `sourcesChanged()`, `limitsChanged()`, `rootOf`, `sessionTitle`, `board.attached()/detached(sid)`, `lang()` | with the above | Inbox entries are stored as `source: 'agent'` with the plugin as `provider`; while it is off they are hidden. |

`checks()` returns the building blocks for its settings page (`PluginInfo.checks`: `{ id, label, state:
ok|warn|error|pending|off, detail, action: { id, label } | null }`); the app shows them above the capabilities,
and an action button calls `POST /api/plugins/:id/checks/:check/:action`, answered by `fix(check, action)`
(`{ message? }`; throw for an error).

A host part can also add **Settings sections of its own** ([ADR 0041](decisions/0041-plugin-settings-sections-and-paseo-config.md)):
`sections: [{ id, label, description, icon, view(lang, who), action(id, input, actor, { lang, owner }) }]` in the
handle. While the plugin runs they appear in Settings after *Agents* (`ext:<plugin>:<id>`). `view` returns a
`PluginSectionView` (`shared/plugins.ts`: an optional notice with one button, groups of rows whose control is a
`switch`, a `select` with an optional `custom` entry, a `button`, a `text` value or a `qr` code; `row.input` is sent
along with the action); `action` gets `{ value?, label?, …row.input }` and returns `{ message?, view? }` (throw with
`status` for an error; 401/403 reach the client as 409). `who.owner` / `owner` ([ADR 0054](decisions/0054-paseo-phone-pairing.md)):
the backend's user asks (a paired device, the board token, or in proxy mode the box's owner), not a colleague
sharing the box and not a tool's token; false when unknown. A `qr` control (`{ value: <http(s) link>, qr: { size,
bits } }`, modules as `POST /api/pair` `qr`) shows the code with its link to copy or open; put it only into an
action's answer when the link is a secret, never into `view`, and never into `message` (the core logs it).
Label and description are translation keys of the app. Settings → Paseo (`config-section.mjs`) is the
reference.

The bundled Paseo plugin (`server/plugins/paseo/`) is the reference: `host/source.mjs` (its agent source),
`host/hermes-setup.mjs` (per-profile setup with ownership), `host/paseo-setup.mjs` (checks in Paseo).

**Owner only.** A bundled plugin whose manifest says `"ownerOnly": true` is the box owner's alone: `PUT
/api/plugins/:id` (settings, secrets, switching on), check fixes, section actions and reload answer 409 with
`code: "owner_only"` unless the request is the owner's (`ownsAccess`, as for sections above). A body that only
switches it off (`{ "enabled": false }`) is allowed for everyone who may manage plugins. The app keeps such a
plugin's settings in view (they are how it is connected) and says who may change them.

### Proton Pass ([ADR 0058](decisions/0058-proton-pass-plugin.md))

`server/plugins/proton-pass/` gives agents logins from a Proton Pass vault without handing them the vault. It ships
switched off, also on a box; while off it writes no MCP entry or skill, opens no port and downloads nothing
(`proton-pass-default-off.test.mjs`).

| File | What it does |
|---|---|
| `host/index.mjs` | Start and stop, the checks (pass-cli, signed in, vaults with their role, setup per place), the activity section, a changed or removed token ending the old session. |
| `host/install.mjs` | pass-cli 2.8.2, pinned by URL and SHA-256 per platform; "Set up" downloads and checks it. |
| `host/vault.mjs` | pass-cli as a separate program: its own environment and session dir, one login at a time, re-login on expiry, reasons for agent tokens, errors scrubbed (the CLI quotes input). |
| `host/tool-server.mjs` | The agents' door: `127.0.0.1:<free port>`, its own token (`tool-token`), only `POST /v1/<tool>`; `tools.json` tells callers where it is. |
| `host/tools.mjs` | What each tool may do (switches, reasons, the browser lock), the activity log entries. |
| `host/fill.mjs`, `host/origins.mjs` | Filling over the DevTools protocol: exact origin, https (http on loopback), checked three times, isolated world, native setter and events, top frame only. |
| `host/mcp.mjs` | The stdio MCP server Hermes (or a coding agent) starts; holds no token of Proton's. `pass_reveal` is listed only while reading is allowed. |
| `host/run.mjs` | `run.mjs --reason … --env NAME=pass://vault/item/field -- command`: values into the child's environment, output masked. |
| `host/setup.mjs` | The MCP entry and the skill in the chosen Hermes profiles and, on opt-in, the coding agents' configs; ownership like Paseo's setup. |
| `skills/proton-pass/SKILL.md` | How agents use it. |

Its tests run against a fake pass-cli (`server/test/fixtures/fake-pass-cli.mjs`, modelled on 2.8.2) and, for
filling, a headless Chromium of the test's own (`server/test/proton-pass-*.test.mjs`).

### Tests

- `server/test/plugins.test.mjs`: the host over HTTP with the example plugin, and the core with
  in-memory adapters. Copy its `core()` helper to test a plugin without a server: `createPluginCore`
  with a memory `storage`, a fake `hermes.call` and `handle(method, path, body)`.
- `server/test/plugins-install.test.mjs`: install from a ZIP and a URL (GitHub forms), broken archives,
  Zip-Slip, symlinks, limits and zip bombs, ids, the lint, update, remove, reload, logs, restart.
- `app/e2e/plugins.spec.ts`: the clients in demo mode, Chromium and WebKit, desktop and phone.
- `app/e2e/settings.spec.ts`: Settings navigation (desktop shell, phone screens, deep links) and the
  install flow in the demo (ZIP, URL, update, errors, remove).
- `server/test/plugins-hosts.test.mjs`: `net:setting:<key>` (consent per host, host change, `forHost`, the
  http flag) and `hermes.chat.events` (only the owner hears, restarts).
- `server/test/agent-sources.test.mjs` (the registry, host parts in the core), `server/test/paseo-plugin.test.mjs`
  (the Paseo plugin on a real backend: off loads nothing of it, on / off at runtime),
  `server/test/paseo-hermes-setup.test.mjs` (its Hermes setup against a fake Hermes home) and
  `app/e2e/paseo-plugin.spec.ts`.
- `server/test/proton-pass-*.test.mjs`: the Proton Pass plugin (vault, tools and door, filling in a headless
  Chromium, setup and undo, the real backend end to end) against a fake pass-cli.
- `server/test/plane.test.mjs` and `app/e2e/plane.spec.ts`: the Plane plugin against its fake Plane
  (`demo.mjs`'s `createFakePlane`), on the server and in the clients.

### Demo mode

`demo.mjs` (default export `{ enabled, settings, secrets, storage, llm, gmail, net, variants, delayMs }`) feeds the app's
demo mode (`app/src/lib/demo-plugins.ts`, add the plugin to `BUNDLED` there): the app runs the plugin's
`server.mjs` with the backend's core in memory; `llm(params)` answers `ctx.hermes.complete` (`llm.oneshot`)
and `gmail(url, init)` the plugin's https calls to `gmail.googleapis.com` (Mails' fake mailbox; Mails starts
connected, `?oauth=none` / `?oauth=reconnect` show the setup states). `net: { hosts, respond(url, init) }`
answers the plugin's calls to those hosts (Plane's fake instance on `plane.example.com`); `variants: { name:
{ settings?, secrets? } }` are picked with `/demo?<plugin id>=<name>` (`?plane=setup`: no token yet,
`?plane=reconnect`: a revoked token); the variant name `on` also switches a plugin on that the demo leaves off
(`/demo?paseo=on`). A bundled plugin with a host part (ADR 0033) gets a stand-in for it in the demo:
`agents({ L, T })` returns its agent source's demo data (`{ source, status, sessions, messages, agents,
timelines, open, items, libraryTargets }`), which `app/src/lib/demo.ts` merges into the chats, threads, inbox
and Skills & MCPs while the plugin runs and takes out again when it is switched off (live, like the backend's
`session`, `agents`, `inbox` and `library` events); `checks({ L })` are the building blocks on its settings
page (`PluginInfo.checks`; a check's action flips it to ok), `checks({ L, secret })`, `sections({ secret })` and
`status({ L, secret })` also work without an agent source (Proton Pass: `/demo?proton-pass=on` connected,
`/demo?proton-pass=setup` switched on without a token; a variant with `enabled: true` switches the plugin on).
Paseo is off by default, as on a backend:
`/demo?paseo=on` or Settings → Plugins switches it on. Open it with `/demo?tab=plugin:<id>` (and `&open=<item>` for a detail);
`/demo?plugins=off` is the demo without plugins (`/demo?plugins=off&paseo=on`: with Paseo as the only one). Fictional data only (`@example.com`). Installing is
simulated in the demo: any ZIP or https URL stages the fictional plugin *Lesezeichen* (a second install is
an update to 1.1.0); file names or URLs with `broken` or `fail` show the error paths.

## HTTP API

All behind the normal authentication (token, device cookie, iroh, or the proxy in proxy mode).
Views take `?v=<viewVersion>&lang=de|en`.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/api/plugins` | – | `{ plugins: PluginInfo[], viewVersion, enabled }` |
| GET / PUT | `/api/plugins/:id` | `{ enabled?, consent?, consentHosts?, settings?, secrets? }` | `PluginInfo` (secrets as `{ configured }`; `hosts`: the current host per `net:setting:` capability) |
| GET | `/api/plugins/:id/tabs/:tab` | – | board view |
| POST | `/api/plugins/:id/tabs/:tab/actions/:action` | `{ input? }` | `{ ok, message?, chat? }` |
| GET | `/api/plugins/:id/items/:item` | – | detail view |
| POST | `/api/plugins/:id/items/:item/move` | `{ to }` | `{ ok }` |
| POST | `/api/plugins/:id/items/:item/chat` | `{ text, go?, input?, images?, audio?, files? }` | `{ ok, sessionId, session, messages, hasMore, voice? }` (an item's own chat, `hermes.chat.embedded`; 400 nothing to send, 409 not granted) |
| POST | `/api/plugins/:id/items/:item/actions/:action` | `{ input?, approval? }` | `{ ok, message?, chat?, view? }` or `{ ok: false, needsApproval, approval }` |
| POST | `/api/plugins/install` | `{ file: { name, data } }` (base64 ZIP, ≤ 15 MB request) or `{ url }` | `PluginStaged` (token, manifest summary, source, size, `existing`) |
| POST | `/api/plugins/install/confirm` | `{ token, replace? }` | `{ plugin: PluginInfo }` (switched off) |
| DELETE | `/api/plugins/:id` | – | `{ ok }` (installed plugins only; bundled: 409) |
| POST | `/api/plugins/:id/reload` | – | `PluginInfo` |
| POST | `/api/plugins/:id/checks/:check/:action` | – | `{ ok, message?, plugin }` (a host part's "Set up"; 409 when the check has no such action) |
| GET | `/api/plugins/:id/sections/:sid` | – | `PluginSectionView` (a host part's Settings section; 404 when it has none) |
| POST | `/api/plugins/:id/sections/:sid/actions/:action` | `{ input }` | `{ ok, message?, view }` |
| GET | `/api/plugins/:id/logs` | – | `{ logs: { at, level, message }[] }` (newest last, ≤ 200) |
| POST | `/api/plugins/:id/oauth/start` | – | `{ url, redirectUri, expiresAt }` (the client opens `url`) |
| GET | `/api/plugins/:id/oauth/callback` | `?code&state` (or `?error&state`) | an HTML page; **outside the auth gate**, only a valid, unused state counts (else 400) |
| POST | `/api/plugins/:id/oauth/complete` | `{ url }`: the redirect address, pasted | `{ ok, account, plugin }` |
| POST | `/api/plugins/:id/oauth/disconnect` | – | `{ ok, plugin }` (revoked at the provider when it can) |

`PluginInfo.source` is `bundled` or `installed` (with `installed: { from, kind, at }`). Plugins with an
`oauth` block have `PluginInfo.oauth`: `{ provider, scopes, clientConfigured, connected, account,
needsReconnect, error, connectedAt, redirectUri, when? }`, never a token.

Status codes: 404 unknown or switched off (install: unknown or expired token), 409 refused (needs consent,
capability not granted, approval invalid, expired or stale; install: an id of a bundled plugin, or already
installed without `replace`; never 401/403, which clients read as "device not authorized"), 400 a broken
package or request, 413 a package over the limits, 426 client too old for the view version, 502 the
plugin failed (install: the download failed), 504 it timed out.

SSE: `plugins` (the catalog changed: refetch `/api/plugins`), `plugin` (`{ plugin, type, ids? }`:
refetch that plugin's views) and `item-chat` (the card of an item's own chat; never a board card).
