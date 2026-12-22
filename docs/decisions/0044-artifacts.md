# 0044 – Artifacts: the files chats delivered, an index of them, and HTML in a sandbox

- Status: accepted
- Date: 2026-12-22
- Builds on: [0020](0020-one-profile-per-backend.md), [0022](0022-chat-tab.md), [0038](0038-projects-and-labels.md),
  [0043](0043-ace-asks-a-hidden-helper.md); file access as in [security.md](../security.md#files-in-chats)

## Context

Hermes hands over results as files: a report as PDF, a chart, a page it built, a spreadsheet. They sat in the
chat that made them; finding last week's report meant remembering the chat. `::preview{file=…}`, which Hermes
writes to show a page, appeared as raw text, and HTML was only ever shown as source.

A look at a real `state.db` (aggregate counts only): about 400 replies with `MEDIA:` tags (600 files), a few dozen
with `::preview`, no `desktop_preview` tool calls yet, about 4 100 `write_file` calls, and in reply text 1 900 bare
paths, 1 500 paths in inline code (mostly source files), 14 Markdown links, one `file://` URL.

## Decision

### What an artifact is

A file a chat's **assistant** turn names, found by `server/src/artifacts.mjs`:

| Source | Counts as |
|---|---|
| `MEDIA:<path>` tag | delivered |
| `::preview{file=…}` (also `path=`, `src=`) on its own line, outside fenced code | delivered |
| `desktop_preview` tool call with `action: open` (`path`, `file`, `target`, `url`) | delivered |
| Markdown link or `file://` URL to an image, page, PDF, document, spreadsheet or audio/video | delivered |
| a bare path, inline code or a link to anything else (source code, archives, …) | mention |
| `write_file` tool call (`path`, `file_path`) | mention |

The views show **delivered** files by default; *All files* adds mentions. Files the user attached are not
artifacts (they come from the user, not the chat). One entry per file **across chats**: the chats that named it
are listed newest first, with the message of each. A file that no longer exists stays listed, marked, without a
preview, and still leads to its message. A file the file rules refuse (outside the roots, hidden, denylisted) is
never listed.

`::preview` lines become attachments of the message (like `MEDIA`), the app hides them while a reply streams, and
`::preview`, `desktop_preview` and `write_file` paths join the chat's file references: the per-chat file endpoint
serves them under the same rules as every other file. There is still **no endpoint that takes an arbitrary path**:
an artifact's preview goes through the endpoint of a chat that names it.

### The index

A persistent SQLite file per profile, `<AGENTBOX_UI_DATA_DIR>/artifacts/<profile>.db` (`node:sqlite`, WAL), never
`state.db` (Hermes' database stays read-only):

- **Incremental.** A watermark on Hermes' message id: each poll reads only new assistant rows (the content only when
  it can hold a path, tool calls only when they name one of the tools above). Rows compaction or a rewind took out
  of the live transcript are rechecked by id and drop out; deleted sessions take their mentions with them. A new
  `state.db` (other file, smaller max id) or a schema change rebuilds the index from scratch.
- **Non-blocking.** Work runs in slices of 8 ms on `setImmediate`; the first build of a large account reports its
  progress (`index.state: building`, messages read of all) and the views fill while it runs.
- **Files** are checked once (exists, size, mtime, kind, refused) and again when a chat names them again, when a
  preview finds them gone, and on a full sweep every two minutes for those checked more than ten minutes ago.
- **Search** (FTS5, `trigram` with `remove_diacritics`): name, path and the first 64 KB of text files (markup of
  HTML and SVG stripped), plus the title of a chat that named the file. Words of three letters and more use the
  trigram index (parts of words, umlauts folded: "uber" finds "Über"), shorter ones a folded `LIKE`.
- **Live.** A change emits `artifacts` over the event stream (chat ids) and refreshes the cards' counts
  (`Session.artifacts`, delivered files), so the chat header needs no extra request.

### API and tool

`GET /api/artifacts?q=&session=&kind=&scope=delivered|all&project=&cursor=&limit=` returns a page (newest first,
cursor `at:path`), counts per kind for the current search and scope, and the index state. Only chats the board
would show: no hidden sessions (Ace's own runs, helpers, subagent children, empty shells), only the backend's
profile, archived chats included and marked, the project filter of ADR 0038. A Chat-tab chat is marked so the
backlink opens it in the Chat tab. The MCP tool **`artifact_list`** (read-only) lists the same for agents.

### The views

- **Artifacts tab** (desktop header, ⌘E, command palette; on phones in the sheet of the last bar tab, which is
  now **More** and always there: Artifacts first, then plugin tabs and *Manage plugins*). Search, *Delivered / All
  files*, kind chips (only kinds that exist), a virtualized grid of cards with thumbnails (images load when their
  card is on screen) and type tiles, a list on narrow widths. Actions: preview, open in chat (the chat scrolls to
  the message and marks it), download, copy path. The preview steps through the list (← →).
- **A chat's artifacts**: a pill with the count next to the agents pill in the chat header (hidden at 0). On the
  desktop the same view in the split pane, widened over the board like the agents' overview
  (`Pane { kind: 'artifacts', wide }`), with *All artifacts*; on a phone a screen (`/artifacts/<id>`).

### HTML and SVG in isolation

A page Hermes built runs code the user did not write. It is shown, never on the app's origin:

- **Web and desktop app:** an `<iframe srcdoc>` with `sandbox="allow-scripts"` and nothing else. No
  `allow-same-origin`, so the page has an opaque origin: no access to the app's DOM, `localStorage` (the token),
  cookies or IndexedDB; no top navigation, popups, forms, modals or downloads. The page gets its own CSP before any
  of its markup: `default-src 'none'`, inline scripts and styles, images and fonts from `data:`/`blob:` only,
  `connect-src`, `frame-src`, `form-action`, `base-uri` `'none'`. Meta refresh and `<base>` are removed. The app's
  page has `frame-src 'none'` (`app/public/index.html`): the frame cannot navigate itself anywhere (a `srcdoc`
  document is not fetched and still loads, checked in Chromium and WebKit).
- **In the desktop app (macOS)** the page's scripts run too (amended below, *Scripts in the desktop app*): the
  same frame and flags, but the document comes from the shell's own scheme `agentbox-frame:` with its policy as a
  response header, because a `srcdoc` document inherits the app's `script-src 'self'`. Other desktop platforms keep
  `srcdoc` (scripts do not run).
- **Native (iOS, Android):** a `react-native-webview` with the HTML as a string, base `about:blank`, no bridge
  (`onMessage` unset), no file access, no DOM storage, cookies or cache, incognito, every navigation except its own
  document refused (`onShouldStartLoadWithRequest`; `originWhitelist: ['*']` so a refused link is not handed to the
  system browser either).
- Relative assets next to the page and remote content are not loaded; the preview says how many. *Source* shows
  the markup as text. The direct file endpoint still never serves HTML inline as a document.

Tested: `app/test/html-sandbox.test.ts` (flags, policy, document, navigation filter) and `e2e/artifacts.spec.ts`
(a hostile page tries to read the token and the parent, call `/api`, navigate the app, open a window, post a form,
load a remote script: nothing reaches the backend, the app stays where it was, Chromium and WebKit).

### Scripts in the desktop app (amendment, 2026-12-22)

Interactive reports and charts stayed empty in the Mac app: a `srcdoc` (or `blob:` / `data:`) document inherits the
policy of the page that creates it, and the app's own policy is `script-src 'self' 'wasm-unsafe-eval'`. Loosening
that policy (`'unsafe-inline'`) or `allow-same-origin` was not an option; neither was a normal window.

A document with its own URL has its own policy. The first idea, a URI scheme registered through Tauri, would have
**weakened** the isolation: Tauri 2 counts every URL of a scheme registered through it as a *local* IPC origin
(`Webview::is_local_url`), and WebKit gives `window.webkit.messageHandlers.ipc` to every frame, cross-origin and
sandboxed ones included. Such a frame reaches every command the app's capability allows; only Tauri's invoke key,
a secret of the main frame, would stand in its way. A throwaway build proved it: with the key, a page in such a
frame wrote a Keychain item, changed `desktop.json` and opened a URL in the default browser.

So the scheme is registered **outside Tauri**, on the main window's `WKWebViewConfiguration`
(`desktop-app/src-tauri/src/html_frame.rs`, through `WebviewWindowBuilder::with_webview_configuration`):

- Tauri does not know `agentbox-frame:`, so a frame there is a *remote* IPC origin. No capability grants remote
  origins anything: every command is refused, even with the invoke key. The frame does not get the key either
  (Tauri's scripts, `__TAURI_INTERNALS__` and `window.ipc` run in the main frame only).
- The app hands the finished `sandboxDoc` over IPC (`html_frame_open`) and gets
  `agentbox-frame://localhost/<128-bit random id>`. The document lives in memory only, is served **once** and then
  dropped; closing the preview drops one that was never loaded (`html_frame_close`); at most 16 wait. No file
  path, no file access, no other content.
- Served only into the app's own page (the request's main document must be the app), never top-level.
- Response headers: `Content-Security-Policy` = the page policy (`SANDBOX_CSP`, also still first in the document)
  plus `sandbox allow-scripts`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Cache-Control: no-store`. The frame element keeps `sandbox="allow-scripts"`.
- The app's policy gains exactly one source: `frame-src agentbox-frame:` (Tauri config and the desktop copy of
  `index.html`, `desktop-app/scripts/frame-csp.mjs`); `script-src` is unchanged. The browser build keeps
  `frame-src 'none'`; browser, iOS and Android are unchanged. The navigation guard lets only
  `agentbox-frame://localhost` through.

Tested in a built desktop app (WKWebView, macOS 26, own bundle identifier), with a probe page and an interactive
page: the page's scripts run (canvas, SVG, tabs, sorting), its origin is `null`; no `__TAURI__`,
`__TAURI_INTERNALS__`, `isTauri` or `window.ipc`; `fetch` to the backend, `ipc://`, `http://ipc.localhost`,
`tauri://` and `agentbox-frame://`, WebSockets, storage, `parent`, `top`, top navigation, popups, forms, its own
navigation and link clicks (also `target=_blank`) are blocked, nothing reached the backend and nothing opened
outside. Five IPC messages posted through `window.webkit.messageHandlers.ipc` (`secret_set`, `set_backend_mode`,
`html_frame_open`, `plugin:notification|notify`, `open_external`) were refused with a guessed key and, sent again
with the real key, had no effect either (no Keychain item, no config change, no notification, nothing opened).
Rust tests (`html_frame.rs`, `external.rs`) cover ids, one-time serving, limits and the header policy;
`app/test/html-sandbox.test.ts` checks that the Rust policy equals `SANDBOX_CSP` and the app's policies.

## Consequences

- A second small database per profile (about 40 MB for 49 000 sessions / 280 000 messages); it can be deleted at
  any time and is rebuilt.
- Measured on a synthetic `state.db` of that size (`node server/scripts/bench-artifacts.mjs`): first build about
  2 s in 8 ms slices (longest event-loop delay about 20 ms), a query 12–18 ms cold and about 1 ms from the cache of
  the current index version, 200 new replies indexed in about 30 ms.
- `write_file` and `desktop_preview` paths are now readable through the per-chat file endpoint (they were not
  before); the file rules and the denylist apply unchanged.
- Not tested: the HTML preview in the native apps on a device (the engines are: Chromium and WebKit in
  Playwright), and the desktop app on Windows and Linux (they keep `srcdoc`; scripts do not run there).
- `window.webkit.messageHandlers.ipc` stays visible in the frame (WebKit offers script message handlers to every
  frame); what holds is that Tauri refuses its messages (no invoke key, remote origin). A Tauri update that
  changed either rule would need a new look (`html_frame.rs` says why).
