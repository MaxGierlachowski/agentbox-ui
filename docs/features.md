# Features

What the board, the thread panel, the inbox and the Skills & MCPs library do, in detail. It is one app on
every platform (iOS, Android, the browser, the desktop app); platform differences: [app.md](app.md).


### Car mode in the browser

Switch on **Car mode** under Settings → General → Appearance. It stays on for this browser
across accounts. Drivers should interact only while parked. The app does not check vehicle state.

**Text size in chats** has seven steps. Car mode starts at 20 points. Switching modes
keeps your step relative to the default. For example, one step up gives you 21 points
in Car mode and 16 in a desktop browser with a mouse.

Pick a column to see its cards. The menu on a card includes Move, Snooze and Archive.
Open More in the header for other tabs, projects and filters. In New chat, tap Dictate, stop,
review the message and tap Send. More holds the model, label and draft switch. If transcription
fails, retry it, discard the recording or explicitly send it as audio.

Chats with other boxes accept text only. Their questions appear in the inbox alongside
approvals. After answering, tap **Next request** to show the next one.

### Read aloud

Tap the speaker below a finished assistant reply to hear it. In Car mode, use the larger
**Read aloud** button. It sits above long replies. Tap again to stop. Choosing another reply,
starting dictation or leaving the app stops playback. Everyone nearby may hear the reply.

Settings → General → Voice shows the available choices even when Car mode is off.
Web and desktop use a matching local voice by default. If none speaks the reply's language,
**Local first** asks before using the [voice configured in Hermes](configuration.md#voice).
On phones and in browsers without local voices, **Ask first** prompts for each reply.
Choose **Agentbox** to prefer the configured voice. A cloud service may receive the text. Choose **Off** to hide playback controls. Replies without readable text or a
compatible voice have no speaker.

### Dictation

Under Settings → General → Voice, **Browser first** (or **Device first** in the app) uses the
built-in recognizer. If it cannot start, Agentbox transcribes the recording as before.
Choose **Always Agentbox** to use the configured transcription service from the start.
This choice appears when the connected gateway reports transcription support. It stays on
this device and works with Car mode on or off. If the service goes offline, you can
switch back to the browser or device in General.

### Board

- **Board:** drag & drop between columns on the desktop. On a phone it switches to tabs per column.
- **Column rules:**
  - Doing: Hermes is running a turn, or an agent the session started is still running: a Paseo agent ("Paseo running (n)"), a Paseo agent whose turn ended but whose background tasks still run ("2 background tasks running", see [below](#linking-agents-to-chats)) or one of Hermes' own subagents / terminal runs ("Agents running (n)").
  - Doing also while an agent of the chat hit a **usage limit** and is being moved to another account, or waits for the next free one ([Usage limits](#usage-limits)).
  - Waiting: the turn has finished and nothing of the session runs any more, or there is an open approval or clarify prompt.
  - Done: **only you** set it, and it sticks until you write in that session again.
  - Finished cron, webhook and one-shot runs go to Done; they are visible behind the "Cron/system" filter.
  - The board shows the newest chats first (50 per page plus pinned cards); scrolling to the end of a column loads older ones. Cron and system runs are filtered out before the page is cut, so they never crowd out real chats. An optional time window (1/3/7/30 days) narrows it further.
- **Thread panel:**
  - Full transcript with tool calls (collapsible) and images, live streaming, stop button.
  - Long chats load page by page: a thread opens with its latest 60 messages at the newest one, and scrolling to the top loads the next older page in place (the visible message stays put). A search hit further back opens the thread at that message, marked. `GET /api/sessions/:id` returns these latest 60 plus `hasMore` (`?around=<message id>` widens the window back to a search hit); `GET /api/sessions/:id/messages?before=<id>[&limit=1..200]` returns older pages.
  - Composer with text, images (paste or drag & drop) and voice messages. Voice is recorded with MediaRecorder and transcribed by Hermes' own STT.
  - Live dictation: the microphone writes into the field while you speak, on the device where it can, else through the box. Which recognizer runs where, and why: [ADR 0052](decisions/0052-dictation-on-the-device.md). Tests: `app/e2e/dictation.spec.ts`, `app/test/fluent.test.ts`, `app/test/phrases.test.ts`.
  - Files of any type (PDF, Office, text, CSV, archives …; 25 MB each, 10 per message) by the paperclip (desktop: a file dialog; phones: *Photo or image* / *File* with the system document picker), paste or drag & drop: a chip per file in the composer. The backend stores them in its media dir under their own name and adds Hermes' document note (`server/src/documents.mjs`), so the agent reads them with its tools; the thread shows a file card that opens the preview. Tests: `server/test/documents.test.mjs` (fake gateway, end to end), `app/e2e/file-attachments.spec.ts`; screenshots: `docs/images/file-attachments/`.
  - **Summary pill:** a small floating "Summary" pill sits right above the composer. A click sends one fixed prompt as an ordinary message into that chat (the composer's own send path, no special route): Hermes summarizes the chat, explains what was decided or done and why, and lists every open task with what, who and what blocks it, answering in the chat's language and without starting new work. The pill is hidden while the chat is empty, while Hermes works on a turn or waits for an approval / answer, and for drafts; after a click it shows "Requesting summary …" and then "Summary requested", and a second click in that time sends nothing. The prompt text lives in one place, `shared/summary.ts`.
  - While a voice message is transcribed and sent, the composer shows "Transcribing voice message …" with an indeterminate bar, the recording's length and the seconds waited (Hermes' STT reports no progress). A recording that could not be sent stays in the composer with *send again* / *discard*; a failed transcription is reported (the message then goes out as an audio file). Nothing about a voice message fails silently.
- **How a detail opens (wide layout, [ADR 0045](decisions/0045-detail-open-modes.md)):** a board chat, a Chat-tab thread or a plugin item (a mail, a Plane issue, …) opens *Seitlich* (the resizable pane next to the tab, default), as a *Pop-over* (a large dialog over the dimmed tab; a click beside it or Esc closes it) or *Vollbild* (the whole area under the header; tabs and search stay). The *Öffnen als* button in the detail's header switches at once, without reloading the detail (scroll position, typed text and a running answer stay), and the choice holds for every detail on this device; also in Settings → General → *Details öffnen*. A chat's agents and artifacts follow it. Phones are unchanged.
- **Approvals and questions:** shown on the card and inline in the thread.
  - Approval: approve with the options Hermes offers (once / session / always) or deny.
  - Clarify: answer with buttons, multi-select or free text, or skip. A countdown shows when Hermes gives a time limit.
- **Hermes' own agents (read-only):** subagents a chat starts with `delegate_task` and Hermes runs started through the terminal tool (`hermes [-p <profile>] chat -q …`) appear exactly like Paseo agents: inline after the message that started them, in the chat's agent list with state and full transcript, as chips on the card, and they keep the chat in Doing while they run.
  - Subagents are tied to the chat by Hermes' own ids (`parent_session_id`, subagent id). Terminal runs carry no parent id in Hermes; they are matched by prompt or start time and labelled "matched by prompt / start time (heuristic)".
  - State comes from Hermes' data: the child session ended, the delegation record, the exit code in Hermes' "process complete" notice, and whether the run's process is still alive. Details: [decisions/0013](decisions/0013-hermes-child-agents.md).
- **Paseo agents (the bundled [Paseo plugin](#paseo), off by default; read-only except answering permissions from the inbox):**
  - The board finds a session's agents from the session's own `paseo_*` tool calls and shows them as chips with their live state. Agent labels, successors and a manual attach add more: see [Linking agents to chats](#linking-agents-to-chats).
  - The live state comes from [paseo-mcp](https://github.com/MaxGierlachowski/paseo-mcp) events (≥ 0.4.0): a subscription to the `paseo://agents` resource, with no polling. A direct daemon connection is the fallback. When the daemon is reachable it also provides richer transcripts and the app deep link.
  - The card's agent list shows them with the label "Paseo" (the app has no Paseo code: names come from the server); a transcript view shows each one read-only, updating live while the agent runs.
  - A deep link (`paseo://h/<server>/agent/<id>`) opens the agent in the Paseo app.
  - Images that agents reference by local path (`file:///…`, `/Users/…`) are served read-only by `/api/file`: image types only, only below the allowed roots (see `AGENTBOX_UI_IMAGE_ROOTS`), checked on the real path. Missing files show a placeholder; a click opens a lightbox.
  - Files Hermes attaches to a reply with `MEDIA:<path>` (what Slack shows as attachments) appear under the message: images, audio players, other files by name. Only exactly those referenced files become readable, the tags never show up in the text, not even while streaming.
- **Tabs:** Board, Inbox, [Skills & MCPs](#skills--mcps-the-library), [Artifacts](#artifacts) (app: ⌘B / ⌘I / ⌘L / ⌘E) and the tabs of switched-on [plugins](#plugins), in the header on a desktop and as a bottom tab bar on a phone (Artifacts and plugin tabs in the sheet of its last tab, *More*). The tab is part of the URL (`#/board`, `#/inbox`, `#/inbox/<session>`, `#/inbox/item/<entry>`), so a reload or a link keeps it. `g b` / `g i` switch.
- **Inbox (across all chats):**
  - *Needs you:* every open Hermes approval and clarify question of every followed session, answerable in place with the same controls and countdown as in the thread, and every Paseo agent with a pending permission (agent, tool, command or description), answerable with Allow / Deny via paseo-mcp's `paseo_respond_permission`. Each entry names its chat and links to the thread.
  - *History:* requests and how they were answered (here, elsewhere, expired), finished chats, errors, Paseo agents that finished, failed or hit a usage limit, and automations (below). Read/unread, "mark all read", filters by kind and by source (Chats / Agents / Automations), grouped by day. Stored in `<data-dir>/inbox.json` (30 days / 1000 entries by default).
  - *Automations:* cron runs, webhook runs and script messages that reported something, one group per job, route or notify group (unread count, newest first, ok / error). An entry shows title, one-line text, time and status; expanded, the full report as Markdown. With a chat (agent cron runs, webhook runs, notify with `sessionId`) *Open chat* opens it, and you can write on there; script runs without a chat only expand. See [Automations in the inbox](#automations-in-the-inbox).
  - A Hermes chat counts as *done* only when Hermes' turn is over **and** none of the Paseo agents it started or steers is still running or waiting for a permission (the same rule as the columns). A Paseo agent finishing is its own entry.
- **New chat:** title, text, images or voice, "only create" (lands in New Task without starting), and a **model picker** that pins the model for that one chat. It lists the providers and models Hermes itself offers for this backend's profile (`GET /api/models` → `model.options` with the profile's `profile_id`; `explicit_only`: only providers the user connected with a subscription or an API key, never a login Hermes merely finds, such as its own Nous guest account) and is hidden when the gateway cannot list them (503 while the gateway is offline, 502 when the call fails; the list is cached for 45 s, concurrent requests share one call). Rate-limited models are marked "limited until HH:MM" and cannot be picked; a pair Hermes rejects comes back as a 400 with its message. Closing the dialog resets the choice; a draft card shows the model it will start with. Leave it on "Default" and the chat uses the gateway's configured model. `POST /api/quick` (Chat tab) accepts the same `model` + `provider` pair.
- **In-app notifications:** toasts for new requests and finished chats while the app is visible (a click opens the thread or the inbox), a badge on the Inbox tab and on the app icon (Badging API where available).
- **Push notifications (Web Push, see below).**
- **Search (⌘K, `/` or the search field):** full text over the titles and content of all chats, using Hermes' own FTS5 index (`messages_fts`, read-only; user and Hermes messages, no tool output). Results show title, source, column, last activity, message and Paseo-agent counts and a snippet with the hit marked; Enter opens the thread at the matching message. Archived chats on request. Also: new chat (N), theme, language, cron/system filter, remote access.
- **Automations (Settings → Automations):** the served profile's cron jobs with schedule, next run and last error; pause,
  resume, run now and delete call the agent CLI (`src/hermes-admin.mjs`). New ones are made in a chat, examples fill one in.
- **Memory (Settings → Memory):** the entries of the served profile's `memories/USER.md` and `MEMORY.md`: correct, add and
  delete, within the limits of its `config.yaml` (`src/memory.mjs`). A chat reads them when it starts.
- **Signing in ([ADR 0056](decisions/0056-mail-and-password-first.md)):** mail or username and password, at Agentbox Cloud or an own server; with several boxes you choose one, accounts with a second factor confirm a code in the browser. An invitation link or QR code asks for a name and a password and opens the box as that person. Devices from before the team are asked once whose they are.
- **Accounts (Settings → Accounts, [ADR 0049](decisions/0049-several-accounts-on-one-device.md)):** several Agentboxes on one device. Add one by signing in or with a link, switch with a tap (or from the ⌘K palette), rename and remove. Each account keeps its own cached board, project and label filter; a tap on an Android push opens the account it came from.
- **Devices (Settings → Devices, [ADR 0048](decisions/0048-device-management-from-paired-devices.md)):** every paired device with its name, *This device*, how it connects (iroh, tunnel, token), last seen, paired on (and by which device), valid until; devices that expire within 14 days and expired ones are marked. The list updates live. **Pair a new device** from the phone, the web app or the desktop app: a QR code (dark on white, also in dark mode), *Copy link*, *Share* (the share sheet on phones), a countdown, *New code* after expiry and *Cancel*; when the other device redeems the code the view switches to *paired* by itself. **Rename** (1 to 60 characters), **remove** a device (its connections end at once) and **remove all other devices**, each after a confirmation that names what goes; removing this device ends on the sign-in page. Without remote access, with `AGENTBOX_UI_PAIRING=host`, behind a proxy or with an older backend the section says why it cannot pair and what to do. Demo: `/demo?settings=devices` (a made-up tablet redeems the code), `&devices=old|host|proxy|off|offline` for the other states.
- **Team (Settings → Team, on a box that knows its people):** *Members* (inviting by link or QR code, open invitations,
  an own mail server for them; one person's role, own rights, projects and devices, suspending and removing), *Roles* (what
  the four fixed ones may do, own ones), *Activity* (who changed what), *Signing in from anywhere* (the owner's domain
  with a check and a guide for the proxy, self-hosted only) and *My profile*. The rest of Settings shows only what one
  may change (`shared/rights.ts`, `lib/me.ts`). Demo: `/demo?backend=1.0.0&team=1&settings=members`, `&as=admin|member|viewer`,
  `team=cloud` for a hosted box.
- **Connected boxes (Settings → Team, only while the box has them switched on, [ADR 0055](decisions/0055-connected-boxes.md)):**
  invite another Agentbox by link or QR code, accept a link, compare the six digits, see who owns which box, release what
  Ace may use for it, change its name and who is in charge of its questions, disconnect. Demo:
  `/demo?backend=1.0.0&team=1&boxes=connected&settings=boxes`, other states in `app/src/lib/demo-boxes.ts`, `&self=0` for a box where Ace only suggests.
- **Light and dark mode**, English and German, a phone layout, and in the browser installable as a PWA
  (Settings → General → *Install app*).
- **Phones and tablets:** every control is at least 44 × 44 px to hit (Apple HIG, [ADR 0011](decisions/0011-touch-sizing-desktop-unchanged.md)), fields use 16 px text so iOS does not zoom in, and nothing changes for a mouse.
  - The thread opens full screen. The composer is one row (attach · text · one round button that is the mic, send, or stop) and stays above the keyboard.
  - Board: column tabs, swipe sideways to switch columns, long-press a card to snooze or archive it ([Snooze](#snooze-board), [Archive](#archive-board)); search is full screen.
  - Images (thread, attachments, Paseo transcripts) open full screen: pinch or double-tap to zoom the image only (the app itself never zooms), drag to pan, swipe down to close.
- **Image viewer in the app (phone, web, desktop):** the image is shown at its own size (at most the window) on a dark backdrop, with a spinner while it loads; pinch or double-tap zooms, the X, Esc / back or a click beside the image closes it. An image that does not load shows "The image could not be loaded" with its file path (never the access token) and, for plain web URLs, a link to open it.

## Chat tab (quick questions)

For a question that needs one answer, not a card ([ADR 0022](decisions/0022-chat-tab-apart-from-the-board.md)).

- **One session per message.** Type in the Chat tab (⌘J; on the phone in the bottom bar) and send: Hermes
  starts a session for just that message. Under it, like in Slack, a thread line: the number of replies,
  when the last one came and who wrote (Ace's "A", you). While Hermes works it says "Ace antwortet …",
  a question to you shows as "Ace wartet auf dich".
- **The thread** opens on the right (desktop) or full screen (phone): the message on top, a line with the
  number of replies, the replies, the composer. Everything of a normal chat works there (streaming, images,
  voice, files, approvals, stop, agents).
- **Apart from the board.** These chats never become board cards and board chats never show in the tab; a
  Chat-tab thread shows in the pane only while the Chat tab is open. Inbox entries of these chats (done,
  error, questions) open the thread in the Chat tab; search finds them too.
- **Profile:** the toolbar shows the Hermes profile the backend runs in ("Default" for the main home).
- API: `GET /api/quick?limit=&before=` (newest first, keyset cursor; `profile`, `items` with `message`,
  `replies`, `lastReplyAt`, `participants`), `POST /api/quick` (text, images, files, audio like a chat message),
  SSE event `quick`. Marks live in `<data-dir>/quick-chat.json`.
- **Archive:** hover over an entry and press *Archive* (desktop), long-press it (phone), or use the archive
  button in the thread's header; a toast offers *Undo*. Archived entries leave the feed; the toolbar's filter
  *Archived (N)* (per device, off by default) shows them dimmed with *Restore*. A new reply or a question in
  the thread brings an entry back. The session itself stays. `PUT` / `DELETE /api/quick/:id/archive`, marks in
  `quick-chat.json` ([ADR 0026](decisions/0026-snooze-and-archive.md)).
- **Snooze** an entry with the board's picks ([ADR 0027](decisions/0027-snooze-in-the-chat-tab.md)): *Snooze* on
  hover (desktop, a menu), *Snooze until …* in the long-press sheet (phone), or the clock in the thread's header.
  It leaves the feed; the filter *Snoozed (N)* next to *Archived* (per device, off by default) shows it dimmed
  with "until Tue 09:00", *Unsnooze* and *Reschedule*. At its time (or earlier on a new reply, a question or a
  permission) it comes back at the feed's newest end, marked *Back* until opened, with an inbox entry and a push
  that open the thread in the Chat tab, never on the board. Snoozing an archived entry restores it; archiving a
  snoozed one ends the snooze. `PUT` / `DELETE /api/quick/:id/snooze { until }`; feed entries carry
  `snoozedUntil` / `returnedAt`; marks in `quick-chat.json` (`snoozed`, `returned`). Tests:
  `server/test/snooze.test.mjs`, `app/e2e/snooze-archive.spec.ts`; screenshots: `docs/images/chat-snooze/`.

## Projects and labels

Two ways to split work ([ADR 0038](decisions/0038-projects-and-labels.md)).

- **Projects** (switcher at the top left of the board; a sheet on a phone): each project has its own board and a
  folder, and its chats run in that folder. It is a Hermes Project of your main profile, so every project shares
  your assistant's SOUL and memory. *Standard* holds everything else. Make, rename and archive projects in
  Settings → Projekte & Labels; a new one gets `~/projects/<name>` unless you give a folder.
- **Several repositories in one project** ([ADR 0051](decisions/0051-several-repositories-in-one-project.md)): *Anderes
  Projekt dazunehmen* in Settings joins two projects with their cards and labels, the button next to a folder makes it its
  own project again. In the setup, *Gehören welche zusammen?* does it before the repositories are fetched.
- **Labels** (one per card, per project): pick one in *Neuer Chat*, change it in the thread header, and filter the
  board by labels (the chips under the toolbar). A label may name a **bot**, another Hermes profile with its own
  SOUL and skills. The card stays with your assistant: it reads the task first and then hands it to the bot with
  `delegate_task`, with the context the bot needs. The thread shows "Label Frontend: an den Bot übergeben".
- The backend wires the handoff once a label has a bot: it installs and enables the `agentbox-labels` delegation
  plugin and sets `delegation.backend` in the profile's `config.yaml`. If you chose another delegation backend,
  it is left alone and Settings says so.

## People

On an agentbox with a team every card shows who created it and who is in charge of it, every message who wrote it, and
approvals who gave them. People see, move and answer what their role allows; somebody limited to projects sees only those.
Notifications go to the person in charge, or to everybody who may take care of it when there is none; each person can
choose to hear about everything. Without a team nothing of this shows ([ADR 0053](decisions/0053-people-and-rights.md)).

## Snooze (board)

Like Gmail's snooze, for cards you want to take up later ([ADR 0026](decisions/0026-snooze-and-archive.md)).

- **Snooze a card:** right click → *Snooze until …* (desktop), the clock in the thread header, or a long press
  on the card (phone). Quick picks: *Later today* (18:00, after 15:00 in three hours), *Tomorrow* 09:00,
  *Later this week* (Monday to Wednesday: two days on, 09:00), *Next week* (Monday 09:00), or *Pick date & time*
  (a small calendar on the desktop and the web, the platform's picker on a phone). Drafts can be snoozed too.
- **Off the board** until then. The filter *Snoozed (N)* in the board's toolbar (on a phone in the header once
  there are any) shows them, with "until Tue 09:00" on the card; it is remembered per device and off by default.
  There, and in the menus, *Unsnooze* ends it.
- **Back** at its time, or earlier when something happens in the chat: a new reply once Hermes is done, an
  approval, a question or an agent's permission. A card that is back is marked *Back* until you open it and
  sits on top of its column; at its time the inbox gets an entry and, with push on, the phone a notification.
- The backend keeps the time (`board.json` `snoozed`) and checks it with a timer, also right after a restart.
  API: `PUT /api/sessions/:id/snooze { until }` (unix seconds), `DELETE` ends it; cards carry `snoozedUntil`
  and, once back, `returnedAt`.

## Archive (board)

For cards that are done with: off the board, the chat stays in Hermes ([ADR 0028](decisions/0028-archive-on-the-board.md)).

- **One card:** *Archive* on hover or keyboard focus (desktop, like a Chat-tab entry), right click → *Archive*,
  the archive button in the thread's header, or a long press on a phone (the sheet also has *Snooze until …*).
  Drafts are not archived (they are deleted).
- **All of Done:** *Archive all N* in Done's header (on a phone at the top of the Done tab) archives every card
  shown there in one call. No confirmation: the toast "N archived" has *Undo*, which restores them all in one call.
- **Archived (N):** the filter in the board's toolbar (on a phone in the header once there are any), per device
  and off by default, shows archived cards dimmed at the end of their column with *Restore*.
- **Back** on new activity in the chat, the snooze rule: a new reply once Hermes is done, an approval, a question
  or an agent's permission. An inbox entry or a search hit still opens an archived card's chat. Archiving a
  snoozed card ends the snooze; snoozing an archived card restores it.
- The backend keeps the marks in `board.json` (`archived`); archived cards are left out of the board's pages and
  come with `GET /api/board/archive` (latest archived first). API: `PUT` / `DELETE /api/sessions/:id/archive`,
  `POST /api/board/archive { ids }`, `POST /api/board/restore { ids }`; `GET /api/sessions` carries
  `archivedCount`, cards `archivedAt`, the SSE event `board-archive` the new count. Tests:
  `server/test/board-archive.test.mjs`, `app/e2e/board-archive.spec.ts`; screenshots: `docs/images/board-archive/`.

## Linking agents to chats

A card counts every Paseo agent that belongs to its chat's work: while one runs, the card stays in Doing; while one waits for a permission, the card waits. An agent belongs to a chat in seven ways, all at once:

1. **Transcript (automatic):** the chat itself created, steered or watched the agent: `paseo_*` tool calls through paseo-mcp, or the `paseo` CLI and scripts in the terminal tool.
2. **Labels (set by whoever starts the agent):** an agent label whose value is a Hermes session id links the agent to that chat as *started* (it keeps the card in Doing). Any of these keys works:

   | Label | Value |
   |---|---|
   | `hermes_session_id` | the Hermes session id (e.g. `20261123_101500_1a2b3c4d`) |
   | `hermes_chat_id` | the same, for orchestrators that call it a chat |
   | `origin_ref` | the same, for orchestrators that already set an origin reference |

   Only values that are a session in Hermes' `state.db` count; anything else (a Slack thread id, a ticket number) is ignored. Set the label when creating the agent, for example `paseo run --label hermes_session_id=<id> …`, or `labels: { hermes_session_id: '<id>' }` in a daemon client's `agents.create`. Skills, crons and webhooks that start work for an existing chat should always set it.
3. **Successors:** an agent with the label `predecessor=<agent id>` (the full id or a unique prefix of at least 6 hex characters, like `paseo ls` prints) inherits every chat link of that predecessor, with the predecessor's relation (*started* / *steered* / *watched*). Chains of restarts work (the predecessor's own `predecessor` is followed, cycles end the chain), and an archived predecessor still passes its links on. Use it when an agent is restarted on another account after a usage limit, or continued by another Hermes run. The agent list shows "successor of …" under the new agent; the archived one sits in the archived group.
4. **Agents of agents:** an agent with `parent_agent=<agent id>` (full id or a unique prefix) or Paseo's own `paseo.parent-agent-id` belongs to every chat its parent belongs to (label, transcript, successor, by hand, its own parent), with the parent's relation. [paseo-mcp](https://github.com/MaxGierlachowski/paseo-mcp) 0.7 sets `parent_agent` (and copies the parent's `origin_ref` / `hermes_*` labels) on every agent an agent starts through it. A parent that is archived still passes its links on.
5. **One-shot chats of other profiles:** an agent with `hermes_parent_session_id=<session id>` belongs to that chat. [hermes-paseo-bridge](https://github.com/MaxGierlachowski/hermes-paseo-bridge) 0.3 sets it on agents started by a one-shot chat of another profile (`hermes -p <name> chat -q …`) that this chat ran through the `terminal` tool. The bridge also sends the agent's end to this chat once the one-shot chat is over. The one-shot chat itself is an agent chip on the card already. Cards are only built for the main profile's chats: [ADR 0020](decisions/0020-other-profiles-on-the-board.md).
6. **By hand:** the agent list of a card has *Attach agent…* (running and idle agents of the daemon) and, on every Paseo agent, *Detach* (the unlink icon). Both are stored in `<data-dir>/board.json` (`attached`, `detached`) like manual column moves. A detached agent stays off that card whatever its labels or the transcript say, until it is attached again. Nothing is sent to Paseo or the agent.

7. **Workspace:** with the Paseo plugin enabled and its daemon connected, choose **New chat → From Paseo workspace…** to pick a workspace. With a compatible [paseo-mcp](https://github.com/MaxGierlachowski/paseo-mcp) HTTP connection, **Create Agentbox card from workspace** in the Paseo Command Center creates a draft in the default project. It appears when exactly one compatible board is connected. No additional token is required. The workspace name becomes the title. The draft follows current and future agents by workspace ID, even when two workspaces share a folder. It stays in New when idle, moves to Doing while agents run and waits for permissions. Creation sends no prompt. Starting the draft passes the workspace ID and current agent IDs to the chat and keeps the link. In MCP mode the agent summaries must include `workspaceId`.

**Doing until nothing is pending:** a card is in **Waiting** only once Hermes' last turn ended **and** nothing of the chat's work is still on its way. Pending means: a linked agent (or an agent of that agent) runs or works in the background; one of Hermes' own children runs (subagent, terminal run, background process); or a follow-up turn is on its way:

- *Agent updates:* when an agent finishes, the [hermes-paseo-bridge](https://github.com/MaxGierlachowski/hermes-paseo-bridge) plugin (0.2.0) injects a turn with the result into exactly this chat. It publishes which chats wait for such a turn in `<HERMES_HOME>/plugin-data/hermes-paseo-bridge/wake-state.json` (and `profiles/<p>/plugin-data/…`): `pending` events not yet handed to Hermes, and `injected_at`, the moment Hermes accepted the turn. The card stays in Doing while `pending > 0` or `injected_at` is newer than the chat's last activity; once the turn is queued or runs, the chat's own state carries on. The file is re-read as soon as the plugin writes it (and at least every 2 seconds), and ignored when older than three heartbeats (`heartbeat_seconds`, 30 s: plugin unloaded, gateway gone); entries older than 15 minutes are ignored too.
- *Background processes:* a `terminal` call with `background: true` and `notify` (Hermes starts a turn when the process ends) counts as running until its completion notice is in the chat, for at most 2 minutes after the process is gone.
- *Background subagents:* a `delegate_task` child whose result Hermes has not delivered yet (`async_delegations.delivery_state = 'pending'`) counts as running, for at most 15 minutes after it completed.

The chat's own open permission or question still means Waiting. An agent's permission request is first Hermes' to answer (the bridge wakes the chat with it), so while that wake is on its way the card stays in Doing. There is no extra indicator: the card is in Doing with the notes it already had. Details: [ADR 0019](decisions/0019-doing-until-nothing-is-pending.md).

**Continued chats:** links to a child session (`parent_session_id`: a delegate_task subagent, or a chat Hermes continues in a new session row) count for the root session, the one the board shows as a card. A label may name either.

**Background tasks:** an agent can end its turn while work it started keeps running: a subagent started
with `run_in_background`, a background shell, a monitor on a command's output. Paseo then reports the
agent as `idle` (or finished), but it is not done; it continues when that work reports back. Paseo tracks
this work itself (its background-work inventory and its subagent track) and paseo-mcp (0.6 and later)
joins both into `backgroundTasks` per agent. Such an agent has the state **background** ("working in the
background (2)" in the agent list, with what runs: "Subagent: …", "Shell: …"), counts as busy like a
running one, and keeps the card in Doing with the note "2 background tasks running: <agent>" (mixed
with agents in their turn the note counts agents, as before). The inbox's "agent finished" entry comes
when the last background task is done, not when the turn before it ended.

- The count comes from Paseo, not from the agent's text. Agents without a live provider process have
  none (nothing can run in the background without one).
- paseo-mcp stops counting a task that showed no activity for 3 hours (`backgroundTasks.staleAfterHours`
  in its config, or `PASEO_MCP_BACKGROUND_STALE_HOURS`), e.g. a dev server left running, or a subagent
  whose end was never reported.
- With an older paseo-mcp, or in the daemon source mode (`AGENTBOX_UI_PASEO_SOURCE=daemon`), only background
  shells and monitors count (Paseo's `backgroundWork` on the agent); background subagents need paseo-mcp.
- Details: [ADR 0018](decisions/0018-background-tasks-keep-agents-busy.md).

## Usage limits

When something a chat waits for runs into a session/usage limit, the chat is not done and does not need
you. That can be one of its Paseo agents (on a Claude account) or Hermes itself (the model credentials of
the chat). The card shows **one general indicator, "Limit reached"**, whichever of the two is blocked. It
stays in **Doing** for as long as the block lasts, with no time limit. An open permission or question still
wins: Waiting. The indicator goes away by itself as soon as the work goes on. Once the account is free
again and nobody else has continued, Agentbox continues the work itself, once
([ADR 0021](decisions/0021-limit-blocks-until-work-goes-on.md)).

| State | When | Card | Chat (above the composer) | Header |
|---|---|---|---|---|
| **limited** (warning tone, ⌛) | blocked: nobody took over, the account it continues on is not free | "Limit reached · free from 15:00" (or just "Limit reached") | "Limit reached · free from 15:00 (in 2 h 10 min)", live countdown, what is blocked, the limit sentence | ⌛ "15:00" |
| **resuming** (info tone, ▷) | the account is free again; the work is being continued | "Limit over · continuing" | "Limit over, the work continues" | ▷ "Continuing" |

No target account is ever named. Only the account the work actually continues on counts.

**What blocks** (server, `server/src/agent-limit.mjs`, pure and tested in `server/test/agent-limit.test.mjs`):
- **A Paseo agent.** An agent of the chat (started or steered, archived ones see below) that stopped
  (`error`, `needs-attention`, `archived`) with a usage-limit text, either in `lastError` or, if
  `lastError` does not say it, in its last few timeline items. A non-archived agent counts only while Paseo
  reports it as `error`. Only the sentence naming the limit is kept and shown. Context-window and token
  limits are not usage limits. The newest limited agent counts.
- **Hermes itself.** A turn that ended on a limit (`message.complete` with `error_surface.code`
  `rate_limit` / `upstream_rate_limit` / `usage_window` or a usage limit, `resets_at`). Hermes rotates
  within its credential pool and retries inside the turn before it gives up, so such a turn means no
  credential is free. It is stored in `<dataDir>/limits.json` because the gateway does not replay it after
  a restart. While a turn runs and Hermes waits inside it ("rate limited — resets in …, retrying",
  `thinking.delta` / `status.update`), the card shows *limited* too; that turn goes on by itself. Billing
  errors (credits used up) stay plain errors.

**When it is over (the indicator goes away, normal column rules again):**
- **Someone took over.** One of these happened:
  - a successor (`predecessor=<old id>`) of the agent exists;
  - an agent of the chat was created after the hit;
  - the agent runs again;
  - Hermes started a turn, or a turn ended without a limit.
- **Being continued, but nothing starts within 10 minutes.** No continuation is sent a second time.
- **The user moved the card to Done.**
- **Older than 7 days.**

**Free again (then it is continued):**
- **Paseo:** the agent's *own* account is free. paseo-multi-account keeps an agent on the account it
  was assigned (`agents` / `pinned` in `claude-accounts.json`), so another free account, the active one
  included, does not help it. The account is matched by pool id, label or a short form (`bot-02` ↔
  `claude-bot-02` ↔ `Claude (Bot-02)`). **The reset named in the limit message always counts:** the work is
  never continued before it, even if the pool says "free". The pool comes from
  `paseo-claude-accounts list --usage` (JSON; its daemon caches usage for 2 minutes). It is run at most
  once a minute and only while a card shows a limit. An account is limited while a usage window is at
  100 %; it is free again at the latest reset among its full windows. Pool data counts as "free" only if it
  was read at least 2.5 minutes after the hit. Without the CLI: the reset the message names plus the grace
  period, else 5 hours after the hit.
- **Backoff:** a limit that comes right back after a continuation is not retried at once. The next
  continuation of the same agent (or chat) waits 30 min after the last one, doubling with each continuation
  within a day, at most 6 h. A later reset still wins. The card shows that time as "free from".
- **Hermes:** an exhausted credential of the provider is due again, or the pool was reset after the hit
  (`hermes auth reset`). Due means `last_error_reset_at`, else `last_status_at` + 1 h; this is read from
  `~/.hermes/auth.json`, status fields only, never tokens. The gateway has no event for this. Without
  exhausted credentials in the file: the `resets_at` Hermes named.
- **Reset times** are read from the message: "resets 3pm (Europe/Vienna)", "resets Dec 2, 9am
  (Europe/Berlin)", "resets at 15:00", ISO times, "try again in 2h 30m", and Claude Code's
  "limit reached|<epoch>". A time without a date is the next such time. A time without a zone is in the
  server's local zone. DST is handled.

**Continuing (once per limit, when the chat itself is not busy with a turn or a pending wake):**
- **A Paseo agent** gets `paseo_send_message` "Your usage limit is over. Continue where you left off." It goes
  through paseo-mcp on a short-lived client and keeps its whole context. If the send fails, nothing else is
  tried for that limit.
- **Hermes' own limit (or a Paseo agent when paseo-mcp is not available):** the chat gets a turn
  `[Agentbox UI: usage limit over] …`. The thread shows it as an event "Limit over", not as your words.
- **An archived agent is never continued, and Hermes is not asked about it.** Archiving it was a
  decision. If the chat was active after the archiving, the agent blocks nothing at all. Otherwise the card
  shows the gap (Doing) until its account's reset, then the indicator just goes.
- **One per limit, also across restarts.** Every continuation is recorded under its limit (source, agent
  or chat, time of the hit) in `<dataDir>/limits.json` before it is sent.

Config: `AGENTBOX_UI_ACCOUNTS_CMD` (default `paseo-claude-accounts` if on PATH; a path to its `.mjs` works,
`off` = message only), `AGENTBOX_UI_LIMIT_RESUME` (`on`; `off` = indicator only), `AGENTBOX_UI_LIMIT_GRACE_MINUTES` (2).
The inbox's "Paseo agent hit a usage limit" notification is unchanged. Demo: `/demo?limits=1`; UI test
`app/e2e/limit-indicator.spec.ts`; screenshots (both engines, light/dark, desktop/phone): `docs/images/limits/`.

## Slash commands

`/` at the start of the message field of a chat opens a menu with what this chat can run
(`app/src/components/SlashMenu.tsx`). Typing filters: the exact name, then shortcuts, then names, then words
in the descriptions. ↑ ↓ choose, Enter or Tab (or a tap) writes the name, Escape closes. Enter on a complete name sends.

- **One source.** `GET /api/sessions/:id/commands` (`server/src/slash-commands.mjs`) passes on Hermes' own
  `commands.catalog` for that session: skills, commands of the user and of plugins, and the built-in commands Hermes runs in a
  chat (`slash_exec`). There is no list of commands in this repository.
- **Shortcuts first.** Skills in the category folder `shortcuts` (`<skills>/shortcuts/<skill>/SKILL.md`) lead the menu under their own
  heading. The category comes from Hermes' skill list (`GET /api/skills`).
- **Running.** A command a person sends goes to Hermes' `slash.exec`. A skill (or `/plan`) comes back as the message that
  starts the turn, and is submitted like any other; it is never steered into a running turn. A command that only answers starts no turn and moves
  no card: its answer stands above the message field and is kept nowhere. What Hermes runs only as a sent message (`/compact`,
  `/model`) is sent as typed. Any other refusal is an error, and the text stays in the field.
- **No answer is no refusal.** After 90 s, or when the connection ends, a command may have run all the same. The card says so and the
  text stays in the field; nothing sends it a second time by itself. Attachments a command does not take stay in the field too.
- **Never twice.** A command that did not start or whose fate is unknown stays in the thread and can only be dismissed; other messages can be sent
  again as before. Hermes writes the id a message was submitted under to its transcript row, and the outbox finds a command by that id only,
  never by its text: several can read alike (`server/src/outbox.mjs`).
- **The thread shows what was typed**, `/wrap-up only the open tasks`, not the skill's text around it
  (`server/src/user-markers.mjs`). For `/plan`, whose turn does not name the command, and for several messages in one turn, the backend keeps the typed text (`board.json`, `typed`).
- **Rights.** Menu and commands need `ace.manage`. Text from agents (MCP tools), plugins and drafts never goes to `slash.exec`.
- Not in the new-chat dialog, in chats with the system bot or in a plugin item's own chat.

Demo: `/demo`, any card. UI test `app/e2e/slash-menu.spec.ts`; screenshots: `docs/images/slash-menu/`.

## Mid-turn input

A message sent while the session's turn is running joins that turn instead of always waiting
(Claude-Code-like steering). The server calls Hermes' gateway method `session.steer`
(`gateway/session_busy_controls.py` in hermes-agent) with the live `execution_generation` it is tracking
for the session; Hermes delivers the text as its own user row once the current tool batch finishes. The
thread marks it "sent while working" (`ThreadMessage.steer`) instead of the usual queued-outbox label.
Hermes names that row with an id of its own, which its answer to `session.steer` carries (`submission_id`); the
outbox entry goes by it, or by its text when no id came back.

- **Falls back to `prompt.submit`** (Hermes' FIFO, runs as the next turn) whenever steer is rejected: the
  turn ended just before delivery, the session is a managed worker with no steer seam, or the generation
  is stale. Nothing is lost either way.
- **Voice turns and sessions with no live generation yet** always use `prompt.submit`; their admission
  shape differs and there is nothing to target a steer at.
- **Idle sessions are unchanged** — a message sent to a session with no turn in flight is a plain
  `prompt.submit` that starts one, same as before.

Config: `AGENTBOX_UI_MID_TURN_INPUT` (default `steer`; `queue` keeps the pre-0.17 behaviour, always the
FIFO). All options: [configuration.md](configuration.md).

## Push notifications

Standard Web Push with VAPID. The backend generates its key pair on first start (`<data-dir>/vapid.json`, never part of the repo) and sends outgoing HTTPS requests to whatever push service the browser uses (Apple, Google, Mozilla). No server of your own and no inbound port is needed, also not in iroh mode.

- **Enable** in Settings → Notifications → *Push (Web Push)*. Browsers only ask for permission after a click.
- **iPhone / iPad:** in the browser, push works only in the web app added to the Home Screen (iOS / iPadOS 16.4 or later): Safari → Share → *Add to Home Screen*, open it from there, then enable. Settings explains this when the page runs in plain Safari. The native apps use their own notifications (and FCM on Android, [app.md](app.md#push-with-the-app-closed-fcm)).
- **Per device:** which kinds push (approvals and questions, done, errors and limits, Paseo agents at all, automation reports, automation errors, script messages), optional quiet hours (in the device's time zone) and "don't push while the app is open and visible" (the UI reports its visibility; then only the in-app toast appears).
- **Payload:** only the chat title and the kind ("Approval needed", "Done", "Error"); automations: the job / group name and the entry's one-line title. A click opens the thread or the inbox. On browsers with reliable notification actions (not Apple's push service) Hermes approvals get *Allow …* / *Deny …*; these open the app with a confirmation dialog and never answer by themselves.
- **Lifecycle:** subscriptions belong to a paired device and are deleted when it is unpaired or signs out; subscriptions the push service reports as gone (404/410) are removed.
- **Service worker:** `app/public/sw.js` is the one worker for the web app's scope: app shell cache, `push` and `notificationclick` (it focuses an open window and opens the route, e.g. `#/inbox/<id>`). It sits at the old web UI's worker path, so installs from before 0.4.0 keep their subscription.

## Automations in the inbox

Hermes' cron jobs, webhook runs and your own scripts report into the inbox instead of a chat channel.
Decision and details: [ADR 0014](decisions/0014-automations-in-the-inbox.md).

- **Cron:** every run of every job, whatever its `deliver` target (also `deliver: local`), from the run
  archives Hermes writes to `$HERMES_HOME/cron/output/<job>/<time>.md` (read-only). Only runs that
  reported something: silent (`[SILENT]`), suppressed (`no_change`, wake gate off) and empty runs stay out.
  Failures (`script failed`, `BLOCKED (configuration)`, an exception, the `[CRON_FAILURE]` marker,
  a one-shot dropped before it fired) are entries with status *error*; the same error again only
  counts up (×N) on the newest entry of its group. Agent runs link to their chat; no-agent scripts have none.
- **Webhook:** every webhook run whose final reply is not `[SILENT]`, grouped by route (`webhook/<route>`),
  linked to its chat.
- **A question from a script:** `POST /api/system-bot/posts` `{ message, details?, context?, urgent? }` (`urgent` pushes during quiet hours too; board token, not
  the tools or notify tokens) writes one question of the system bot into the Chat tab, without a card or a model
  run, and answers `{ id }`. The reply opens a normal Hermes chat with the question and `context` (not shown in
  the feed); there is no conversation with the bot about it. Archive the post with `PUT /api/quick/:id/archive`
  once it is resolved (404 once it was answered). Tests: `server/test/system-bot-script-ask.test.mjs`.
- **A proposal from a script** uses the same endpoint and token. Supply both a stable key (1–200 characters)
  and one to three distinct button labels (1–60 characters each), in the user's language. For example,
  `{"key":"report:weekly","message":"Which report should I prepare?","choices":["Summary","Full report"]}`.
  Put the recommended option first (primary button). The app adds No, Later and a written reply automatically.
  Ace must be enabled (403 otherwise). This counts as a proposal against the daily budget (429 when full,
  nothing queued) and never pushes during quiet hours, even with `urgent`. Retry after the budget resets.
  Creation returns 201 and `{ id }`. Reusing the key returns 200 with the original id, even after rejection,
  archival or restart. Use a new key only for a different decision.
  Poll `GET /api/system-bot/posts/:id` with the URL-encoded id for `{ id, key, answer }` (404 for other posts).
  The answer stays `null` until the user responds. Later and manual archival leave it unanswered.
  A response is `{"choice":"Summary"}`, `{"rejected":true}` for No,
  or `{"replied":true}` if the user continued in a private chat. Only an explicit choice selects an option.
  Buttons record the decision without calling a model or executing anything. The script handles any follow-up.
- **Scripts and other Hermes profiles:** `POST /api/notify` or the CLI:

  ```sh
  df -h /data | agentbox-ui notify --title "Disk almost full" --group disk-alert --level warn
  agentbox-ui notify --title "Deploy done" --group deploy --text "**v1.4.2** is live" --url https://example.com/releases/1.4.2
  curl -sS -X POST http://127.0.0.1:8787/api/notify -H "Authorization: Bearer $AGENTBOX_UI_NOTIFY_TOKEN" \
    -H 'Content-Type: application/json' -d '{"title":"Backup failed","group":"backup-check","level":"error","text":"exit 2"}'
  ```

  Fields: `title` (required, ≤ 200), `text` (Markdown, ≤ 8000), `group` (default `notify`), `level`
  (`info` | `warn` | `error`; error counts as a failure), `sessionId` (a chat to open), `url` (http/https
  link). Bodies over 64 KB are refused (413), no token 401. Auth: the board token or
  `AGENTBOX_UI_NOTIFY_TOKEN`, which may call nothing else.
- **Chat jump:** cron and webhook sessions can be continued; Hermes' gateway reopens them with the first
  new prompt. They still never appear as board cards.
- **Start:** the first start begins at "now" (`AGENTBOX_UI_AUTOMATIONS_BACKFILL_HOURS` reaches back);
  restarts continue where the last scan stopped, without duplicates. Noisy jobs or routes:
  `AGENTBOX_UI_AUTOMATIONS_IGNORE`. All options: [configuration.md](configuration.md).
- **Push:** *Automations: reports*, *Automations: errors* and *Script messages* per device (all on by
  default). Title = job / route / group, text = the entry's one-line title; a tap opens the chat, or the
  entry in the inbox.

## Skills & MCPs (the library)

A third tab next to Board and Inbox (desktop and phone; ⌘L, `/` focuses its search) manages the skills
and MCP servers of Hermes and of the agents Paseo starts, like Claude's settings for skills and
connectors. Decision and details: [ADR 0016](decisions/0016-library-skills-and-mcp-servers.md).

- **Targets** are found on their own: the Hermes home and every profile, `~/.claude` plus the Claude
  config dir of every Paseo provider that extends `claude` (multi-account setups; disabled providers
  appear as optional targets), and Codex when `~/.codex` exists. More: `AGENTBOX_UI_LIBRARY_TARGETS`
  ([configuration.md](configuration.md#library-skills--mcps)).
- **Private connections:** on a box, the MCP segment also lists what the coding agents bring along from the owner's
  claude.ai account (`ai/connections` of the box), each with its state and *from your claude.ai account*. Only listed;
  the switch is in Settings → AI account and counts for agents that start afterwards. The owner can set one to
  *Ohne Rückfrage* (`ai/setConnectionTrust`, only shown when `ai/connections` returns `trusted`): the agents then use it
  without asking, which the list says in plain words; the others keep asking.
- **One card per skill or server** with the targets it is on (amber = a different version, struck
  through = off), a status dot when its copies disagree, and a switch for all of them. Segmented
  control *Skills | MCP servers*, search, filters by target, *out of sync* and on / off. Grid on wide
  screens, a list on phones.
- **Details** (side sheet; full screen on a phone): one row per target with its state (in sync /
  differs / missing / off), an on/off switch and *Add*; *Always keep in sync* (the item's target set,
  edits go to all of them) and *Take over outside changes* (auto-sync, off by default); the SKILL.md
  rendered with its files, or the server's command / URL with env and header **names** (values are
  never shown); *Test connection* (starts the server once, only on a click) with its tool list; and a
  danger zone that lists the targets before removing.
- **Skills:** create (SKILL.md template, frontmatter checked while typing), edit SKILL.md and its
  supporting files with a Markdown preview, import (paste, a folder or `.zip`, a public git repository,
  Hermes' registry), remove, switch on/off per target, sync as a copy (default) or a link. Linked
  skill folders stay links; edits go to their target.
- **MCP servers:** add with a form (stdio: command, args, env; HTTP / SSE: URL, headers) or by pasting
  the `mcpServers` JSON most READMEs show (Hermes YAML and Codex TOML work too; several servers at
  once), edit, remove, switch on/off per target, test, sync. Each target gets the server in its own
  format. Secret values are write-only: stored ones show as "set" and stay unless replaced.
- **Drift:** copies that differ, or an item missing from a target of its set, are flagged. *Sync …*
  picks the copy that wins, the targets, copy or link, and shows per target what happens with a diff
  before anything is written. Changes made outside (an agent writing a skill, a hand edit) appear
  within ~10 s and are never overwritten silently.
- **Undo:** every action ends in a toast with *Undo* (15 minutes): files come back from their `.bak`,
  removed skill folders from Agentbox's trash.
- **Applies to new chats:** MCP changes take effect in new Hermes chats and newly started agents.
- **Demo:** `/demo?tab=library` (made-up targets, skills and servers; nothing leaves the device).

## Artifacts

The files chats delivered, in one place: a report as PDF, a chart, a page Hermes built, a spreadsheet. Decision and
details: [ADR 0044](decisions/0044-artifacts.md).

- **What counts:** files a reply attaches with `MEDIA:<path>`, shows with `::preview{file=…}` or opens with the
  `desktop_preview` tool, and Markdown / `file://` links to images, pages, PDFs, documents, spreadsheets and
  audio/video. *All files* adds what a chat only named (source code, archives) or wrote with `write_file`. Files you
  attached are not listed. A file named in several chats is one entry with all of them.
- **The tab** (desktop header and ⌘E, the ⌘K palette; on a phone *More → Artifacts*): search over name, path,
  text content and the chat's title (parts of words, umlauts either way), *Delivered / All files*, a chip per kind
  that exists (images, HTML, PDF, documents, spreadsheets, audio/video, other) with its count, newest first. Cards
  with a thumbnail or a type tile, name, kind, size, time and the chat; a list on narrow widths. `/` focuses the
  search. Follows the board's project; archived chats are included and marked.
- **Actions:** preview (← → step through the list), *Open in chat* (the chat scrolls to the message and marks
  it; a Chat-tab chat opens in the Chat tab), download, copy path. A file that is gone stays listed, marked, and
  leads to its message.
- **A chat's artifacts:** the pill with the count next to the agents pill in the chat header (hidden at 0). On the
  desktop the list opens in the pane next to the board and widens over it; on a phone as a screen. *All artifacts*
  leads to the tab.
- **HTML and SVG** render in a sandbox: scripts may run, but without network, without access to the app (token,
  storage, API) and without navigating anywhere; *Source* shows the markup. This holds in the desktop app too (macOS; the
  page comes from the app's own sandboxed scheme). Files next to the page and remote content are not loaded (the preview says so).
- **Index:** `<data-dir>/artifacts/<profile>.db`, built in the background (the tab shows progress on first start),
  updated with every new reply; deleting the file rebuilds it. `GET /api/artifacts`, MCP tool `artifact_list`.
- **Demo:** `/demo?tab=artifacts` (made-up files: a page, a chart, a report, a screenshot, one that is gone).
- **Tests and screenshots:** `server/test/artifacts-*.test.mjs`, `app/test/html-sandbox.test.ts`, `app/e2e/artifacts.spec.ts`
  (`SHOTS_DIR=… ` writes the screenshots), `desktop-app/src-tauri/src/html_frame.rs` (desktop scheme); a selection is
  in `docs/images/artifacts/` (`desktop-app-html-*`: the Mac app with a page's scripts running).

## Board tools for chats (built-in MCP server)

Every Hermes chat can manage the board itself: *"move the deploy card to Done"*, *"what did the card about the
invoices end with?"*, *"create a card for the migration and start it"*. Decision and details:
[ADR 0031](decisions/0031-board-tools-for-chats.md).

- **Tools:** `board_list` (by column, search text, archived / snoozed / system on request), `thread_read`
  (title, column, agents and the latest messages; `last`, paging back with `before_message_id`, long tool
  outputs shortened), `card_create` (prompt, title, model; `draft: true` only creates), `thread_send`,
  `thread_interrupt`, `card_move` (`new`, `doing`, `waiting`, `done`, `auto`), `card_archive` (and
  `restore`), `card_snooze` (`until`, `minutes` or `cancel`), `chat_list` and `chat_start` (the Chat tab,
  never board cards), `agents_list` and `agent_timeline`, `inbox_read`, `project_list`, `artifact_list` (the
  files chats delivered, [Artifacts](#artifacts); read-only). `card_create` and
  `chat_start` take a `project` (name or id); an unknown one is an error that lists the projects.
- **Always there:** Agentbox writes `mcp_servers.agentbox-ui` into the `config.yaml` of the Hermes home and
  of every profile, on start and every few seconds after (a new profile has it at once). Missing, switched
  off or changed, it is put back; the rest of the file and its comments stay. There is no switch to turn it
  off. After a write Hermes is asked to reload its MCP servers; if Hermes asks for confirmation, the
  next gateway start loads it (sooner with `/reload-mcp now` in a chat; the log says so).
- **Skills & MCPs** shows it with a *Built in* badge: no switch, no edit, no sync, no remove (the API refuses
  those too); *Test connection* works.
- **Hermes only:** Claude Code and Codex (the agents Paseo starts) do not get it.
- **Safe by design:** its own token (`data/mcp-token`, only from this machine, only these actions: no
  pairing, devices, plugins, library, files or deleting; text only; artifacts as a list, never their content). Each profile's chats reach the board of
  *that* profile only; a profile without its own Agentbox gets a clear error instead of another board.
- **Your own card:** a chat finds its own id in `$HERMES_SESSION_ID` (the tools' instructions say so).
- **Live:** whatever a tool does shows on every open board at once, like a click in the UI. Moves by a tool
  are recorded with `by: "mcp"`.
- **By hand:** `agentbox-ui mcp` speaks MCP on stdin/stdout for the profile in `HERMES_HOME`.

## The system bot "Ace"

An assistant that watches everything and only speaks up when you should know or decide something. Off by
default: **Settings → Ace**. Decision and details: [ADR 0032](decisions/0032-system-bot.md), conversations and self-improvement: [ADR 0034](decisions/0034-ace-conversations-and-self-improvement.md).

![Ace in the Chat tab: a report with undo and a question with buttons](images/system-bot/chromium/light-desktop-chat-question.png)

![A conversation with Ace: his answer with the action he took and undo](images/system-bot/chromium/light-desktop-chat-conversation.png)

![Settings → Ace: skills he wrote himself and his memory](images/system-bot/chromium/light-desktop-settings-ace-skills.png)

- **Hears every event:** cards changing column (and who moved them), finished or stuck chats, Paseo agents
  (done, error, usage limit, permission), every inbox entry (cron, webhooks, `notify`, plugins, an expired
  snooze) and cards waiting longer than *Left lying after* (24 h). Each kind can be switched off.
- **Decides himself:** *silent* (only the log), *report* (did something and says so) or *ask* (you decide).
  Events of one card are bundled (45 s); an unchanged card costs no model call.
- **Acts himself, within limits:** *Cautious* only asks; *Normal* (default) moves, archives, snoozes and
  creates drafts; *Full* also starts cards and writes into threads. Never deleting, devices, plugins,
  files, push or settings; nothing external, no secrets, payments or production writes without asking.
  Below the *minimum confidence* (70 %) he undoes his own step and asks instead.
- **Done is done:** when a card's task is verified done and the agent only offers something optional ("only
  on your go"), Ace moves the card to Done and asks about the optional step in the same post. *Not needed*
  leaves the card in Done; *do it* sends the instruction and the card goes back to Doing.
- **In the Chat tab** under his name and tile, with a *System-Bot* or *Frage* badge, what he did, the card
  (tap opens it) and buttons: **Undo** on a report; **the proposal**, **Keep** and **Later** (3 h) on a
  question. A reply in his thread is a **conversation with Ace**: he answers there
  under his name, in his own profile, and can act on what you said (same autonomy, log and undo); follow-up
  replies stay in the same conversation. *Als normalen Chat fortsetzen* above the composer hands it over to
  a normal chat instead. His posts are never board cards.
- **Rating with a swipe:** swipe one of his posts right for 👍 (useful) or left for 👎 (not useful), in the
  Chat tab and in *Heute*, with the finger or the mouse held down; or tap the two large thumbs under it. A
  rating is feedback only (the post stays open), and the notice after it has **Undo**. `GET /api/feedback`
  exports each post's rating and how it was answered (`answer`: yes, no, later or undone) for an assistant's
  own learning loop.
- **Not noisy:** a daily budget (10 posts, then only the log), a pause per card (10 min, questions pass), no
  repeats within 7 days, quiet hours without push (22:00–07:00). Push switch: *Settings → Notifications →
  Ace in the Chat tab*.
- **Learns:** undo, Yes / Keep / Later and your own moves after his become rules. Settings list them
  (edit, delete, add your own). On top, Hermes' own background review runs after every conversation and
  feedback run and writes his **memory and skills**: *Settings → Ace → Skills von Ace* (read, switch off,
  remove) and *Gedächtnis* (read, remove entries). Tell him "don't ask me that, just move it to Done" once,
  and the next similar card he moves and reports instead of asking.
- **His own Hermes profile** (`<profile>-ace`, own SOUL, memory and skills, created through the gateway); his
  runs never show in your chats, on the board or in the inbox. If the profile cannot be created he runs in a
  fallback mode in your profile (Settings say why).
- **Data sources** (*Settings → Ace → Datenquellen*, [ADR 0035](decisions/0035-ace-least-privilege-own-memory.md)):
  MCP servers of your profile, off or read-only with the read tools you confirm. Per granted source *Vertrauen in
  Hermes*: *Automatisch (Ohne Rückfrage)* — the default: Hermes runs the granted read tools without asking —,
  *Ohne Rückfrage* or *Mit Rückfrage* (Hermes asks, nobody answers in Ace's sessions, so his calls are refused: the
  row says so). Switching to *Ohne Rückfrage* asks you first. Your choice survives regrants, *Empfohlen* and
  switching the source off and on; Ace cannot change it. A source granted before this release keeps its tier until
  you click; if it is refused, the row says so and *Automatisch* fixes it.

  ![Settings → Ace → Datenquellen: an older grant whose calls are refused, with the trust choice](images/system-bot/chromium/light-desktop-settings-source-trust.png)

- **Everything logged:** *What Ace did* (each action with undo) and the *Log* of his runs, the silent ones
  too, with the reason and confidence.
- **Asks other agents** ([ADR 0043](decisions/0043-ace-asks-a-hidden-helper.md)): when a fact is missing, Ace asks
  another Hermes profile in the background and goes on once the answer is there. No card, no chat. *Full*: on his
  own; *Normal*: when you ask for it, or after your tap on his proposal; *Cautious*: never. The helper only reads;
  a tool that changes something asks **you** first (inbox and push, *once* or *deny*). Hermes waits 5 minutes by default; after that nothing
  is executed, and the request stays in the inbox, unread, with **Ask again**, which leads to a new approval. *Settings → Ace → Questions to
  other agents* sets the limits (0 per day switches it off), the *Log* shows question, answer, duration and what Ace
  did with it. Try it: `/demo?bot=helper`.
- **Project:** Ace picks the project of his cards, drafts, chats and questions from what the task is about (its
  repository, topic or card) and says which one he took. *Settings → Ace → Project* is where they go when none fits. When that project was archived or
  deleted, he creates nothing without naming one until you choose again.
- **Name:** one setting (default "Ace"); the Chat tab, Settings and push use it.

### Suggestions in the first two weeks

On a box Ace looks once a day at the tasks, projects, rules and routines and suggests an app or a skill that would save work:
one post with what it is, the tasks that made him think of it and *Set up*, *Later* and *No*, twice a week at most. *Set up*
opens the normal install dialog; he never installs anything. His first post says that he looks. Settings → Ace shows the last
look and what he suggested, and switches it off. After two weeks it ends by itself
([ADR 0050](decisions/0050-ace-suggests-in-the-first-two-weeks.md)). Try it with `/demo?bot=suggest`.

## Usage

**Subscription limits** come first on **Settings → Usage**: for each subscription the box is signed in to, its plan,
who uses it (*Chats & Ace*, *Coding agents (Paseo)*) and a bar per usage window: the 5-hour limit, the weekly limit and a
model's weekly limit, each with the percent used and when it resets in the device's language ("Wird heute um 19:00
zurückgesetzt", "… am Freitag um 17:00 …"). From 80 % the bar and figure turn to the warning colour, from 95 % to red.
`GET /api/usage/limits` (people only; `server/src/subscriptions.mjs`) gathers two kinds of source:

- **Hermes' own logins** (Claude OAuth, ChatGPT/Codex, a Nous plan): the `usage` that Hermes' `model.options` attaches to
  each signed-in provider of the backend's profile. That is Hermes' cache of its usage endpoints, the same read its model
  picker does; Hermes refreshes it itself in the background with its own throttle. Agentbox asks for no refresh and reads
  none of Hermes' credentials. A provider Hermes is still reading answers `pending`, and the app asks again a few times.
- **Agent sources** with `subscriptions()` (`server/src/agent-sources.mjs`): the Paseo plugin's Claude accounts from
  `paseo-claude-accounts list --usage` (`plugins/paseo/host/accounts.mjs`), several accounts each with its plan.

A subscription both use is shown once when that is certain: Hermes writes a one-way fingerprint of its Claude login
(`claude_owner_fp` in `auth.json`), and the Paseo plugin computes the same one from the account's `.claude.json`
(`oauthAccount`). Without a match both stay, each naming who uses it. Logins without windows (API keys, pay per use) and
OpenRouter's key quota are left out. Each source is read at most every 2 minutes and only while the page is open (the
usage endpoints rate-limit). A read that fails keeps the last reading with its age ("Stand vor 25 min …"); a source that
never answered gets one line with the reason in plain words (the backend sends a code, never the raw error). What the
accounts are called is only for people who may manage AI accounts (`ai.manage`); with nothing connected the group is not shown, and an older backend (404)
hides it too. No token, e-mail or config path reaches the app or the logs. Try it with `/demo?settings=usage`.

**Settings → Usage** then shows what the assistant used in the last 7 or 30 days: the total, the split into chats, automations
(source `cron`) and each other profile, and the eight chats and automations that used the most. `GET /api/usage?days=30`
reads `*_tokens`, `actual_cost_usd` / `estimated_cost_usd` and `cost_status` of the sessions in every profile's `state.db`
(`server/src/usage.mjs`); agents' tools get 403. A sub-session (a delegated task, the part after a
compression) counts to the chat it belongs to. Hermes keeps one sum per session, so a chat that was active in the time
counts as a whole. Coding agents are not included, and neither are the box's own test runs (source `tool`).

A session costs what the provider billed, else its tokens at **list price** (`server/src/prices.mjs`), else Hermes'
estimate. The prices come once a day from models.dev, or from OpenRouter when that fails; offline the last ones stay
(`<data-dir>/prices.json`), and the page names their source and date. `AGENTBOX_UI_PRICES=off` asks nobody. Tokens covered
by a subscription read *Included in your plan, would be about $X* and never count as cost (`worthUsd`).

**This month** adds up how much those sums grew since the first of the month (`server/src/spend.mjs`, looked at every ten
minutes, kept in `<data-dir>/spend.json`, with Hermes' own estimates), so an old chat counts only with what it cost since. With an amount under *Tell
me at* (`PUT /api/usage {"limit": 25}`, `null` for none) one inbox entry and one push a month say that it is reached.
Nothing is stopped.

## Agents (Hermes profiles and their default model)

**Settings → Agents** lists every profile of the Hermes home: the main one, Ace's, the bot profiles and
leftovers, each with its kind, a line about it (profile description or the first line of `SOUL.md`), the last
session and its **default model** on the right. Decision: [ADR 0040](decisions/0040-agents-settings-profile-model-defaults.md).

![Settings → Agents: every Hermes profile with its default model](images/agents/chromium/agents-desktop-light.png)

- **The list is the chat's list:** the picker shows Hermes' live `model.options` for that profile, so a new model
  (e.g. one Hermes' static bot catalog does not know yet) can be made a profile's default at once.
- **Custom model ID:** *Eigene Modell-ID …* takes an id and a provider the list does not show; a profile the
  gateway cannot list models for gets only that.
- **Written by Hermes:** `hermes config set model.provider/model.default` in that profile, read back, with
  **undo** next to the row. Ace's row is the same value as the model in Settings → Ace.
- **Profile lifecycle and SOUL** ([ADR 0042](decisions/0042-agents-profile-lifecycle-and-soul.md)): a row's **…**
  menu (bottom sheet on the phone) changes the description, **renames** (Hermes moves sessions, memory, gateway
  service and wrapper; bot labels follow), **deletes** after a confirmation that names what goes (sessions, memory
  files, skills, cron jobs, the labels that lose their bot) and an **export backup** first (`hermes profile export`,
  without credentials), or opens the **SOUL editor** (plain text; refused if the file changed since it was loaded;
  the saved change shows as a line diff). *Neues Profil* creates one (`hermes profile create --no-alias`, a line
  about it, optionally its default model). Every write shows with **undo** (create ↔ delete, rename back, old
  description, the SOUL before, delete ↔ import of the backup); *Backups gelöschter Profile* restores one later.
- The served profile and Ace's are never renamed or deleted here; Ace's SOUL is read-only (his own rules stay in
  Settings → Ace). Bot profiles stay off the board (ADR 0020).

![Settings → Agents: SOUL saved, its diff and undo](images/agents-lifecycle/chromium/lifecycle-soul-desktop-light.png)

## Plugins

Additions you switch on in Settings → Plugins get their own tab next to Board and Inbox (phone bottom
bar, desktop header with ⌘5–⌘9, ⌘K palette). A plugin's board uses the board's columns (New, Doing, Waiting,
Done, same meaning and look as the board) unless it brings its own; a card opens a
detail view with sections (summary, facts, messages, proposed actions, an editable draft, feedback,
buttons). Moving cards: drag or right-click on the desktop, long-press on touch screens.

- Plugins run on the backend and only send views; nothing of a plugin runs on the phone or in the browser.
- Switching one on shows what it may do (capabilities) and needs a yes; settings come from the manifest,
  secrets are write-only.
- Anything that leaves the machine (sending a mail, …) needs a setting, a confirmation with the exact
  summary and an approval bound to that state of the item; it is recorded in the inbox.
- Board and Inbox are unchanged while no plugin is on. Plugin tabs work on every platform, the browser included.
- Writing one, the API and the security model: [plugins.md](plugins.md), [ADR 0015](decisions/0015-plugin-host.md).

### Paseo

Paseo support is a bundled plugin, **off by default** (new installs and updates alike;
[ADR 0033](decisions/0033-paseo-as-a-bundled-plugin.md)). Off, Agentbox has nothing of Paseo: no
connection, no Paseo package loaded, no chips, inbox filter, push switch, library targets or wording, and
`/api/paseo/*` answers 404. Hermes' own subagents and terminal runs are shown either way.

- **On a box** (`AGENTBOX_UI_AUTH=proxy`) it is on from the start with all its rights, also after an update of an
  older box. An owner who switched it off keeps it off.
- **Switch it on:** Settings → Plugins → Paseo → on; the dialog says what it may do (`host.agents`,
  `host.limits`, `host.library`, `host.hermes`) and what it changes in Hermes. Or by API:
  `PUT /api/plugins/paseo` with `{ "enabled": true, "consent": ["host.agents", "host.limits", "host.library", "host.hermes"] }`.
  No restart: off again, everything above disappears at once.
- **On:** everything in this document about Paseo agents (chips, Doing until nothing is pending, the agent
  pane and timelines, permissions in the inbox, pushes, usage limits and continuing, Claude configs of
  Paseo providers in Skills & MCPs), plus the Hermes setup below.
- **Settings** (the gear): profiles to set up (empty = all), source (auto / mcp / daemon), daemon URL,
  paseo-mcp command / URL / tokens, answering permissions from the inbox, accounts command, `PASEO_HOME`,
  ops-loop file. An empty setting falls back to the environment as before (`PASEO_DAEMON_URL`,
  `PASEO_MCP_COMMAND`, `PASEO_MCP_URL`, `PASEO_MCP_TOKEN`, `PASEO_MCP_WRITE_TOKEN`, `AGENTBOX_UI_PASEO_SOURCE`,
  `AGENTBOX_UI_PASEO_RESPOND`, `AGENTBOX_UI_ACCOUNTS_CMD`, `PASEO_HOME`, `PASEO_OPS_FILE`, and the
  `--paseo-*` flags). `AGENTBOX_UI_PASEO=off` keeps the plugin off on that backend whatever the switch says.
- **Hermes setup:** while on, every chosen Hermes profile (later ones and bot profiles included) gets
  `mcp_servers.paseo` (paseo-mcp's stdio launcher), the [hermes-paseo-bridge](https://github.com/MaxGierlachowski/hermes-paseo-bridge)
  (`hermes plugins install … --enable` and `plugins.entries.hermes-paseo-bridge.allow_gateway_injection: true`)
  and the skill `paseo-orchestration` (hand coding, repo, browser, console and long tasks to Paseo agents;
  wait for the bridge's wake notice instead of polling). Comments in `config.yaml` stay; a `config.yaml.bak`
  is written once before the first change. What it set up is recorded in `<data-dir>/plugins/paseo/managed.json`;
  switched off (or a profile deselected) it removes exactly that. Entries you made yourself are adopted as
  "yours", never changed or removed, only reported.
- **Plain words first:** in the first minute without a connection the plugin is *Connecting …*, not an error. The checks
  read like "Ace: hear back from coding agents"; what was found, the manifest's text and the settings are under
  *Technical details* (`tech` of a check and of the plugin's status).
- **An agent's question** is in the inbox at once. A push follows only when it is still open after a minute (Ace
  usually answers it), with what the agent wants to do. A tool of a private claude.ai connection pushes at once: only the
  owner can allow it.
- **Status:** the settings page lists each building block — Paseo daemon, the Paseo plugins paseo-mcp and
  paseo-multi-account (with the number of accounts), and per profile the MCP entry, the bridge and the skill —
  green, or with the reason and a *Set up* button where Agentbox can do it (`paseo plugin install
  github:MaxGierlachowski/paseo-mcp`, retrying the bridge).
- **Settings → Paseo** (while the plugin is on; [ADR 0041](decisions/0041-plugin-settings-sections-and-paseo-config.md)):
  providers on/off, the **default model** per provider (Paseo's catalog for it, or a custom model ID with a label),
  the custom models (`additionalModels`) with remove, and the agent switches (stop idle runtimes, resume on start,
  archive after merge). Written through Paseo's own config API, applied live, with a backup of `config.json` and
  undo; credentials and launch options stay in Paseo.
- **Paseo app on your phone** (in Settings → Paseo; [ADR 0054](decisions/0054-paseo-phone-pairing.md)): *Phone
  access* switches Paseo's relay (relay.paseo.sh, end-to-end encrypted) on or off, off by default. A paired
  phone has full access to agents, terminals and files, past the rights of the people on the box. While it is on,
  *Show code* shows the QR code to scan with the Paseo app, with the link to copy or open on the phone itself, and
  *Hide code* hides it again; the code never appears without that click. Switching off disconnects every phone at
  once; the code stays the same, so a phone that has it connects again once access is back on. On a shared box only
  the owner can switch it on or see the code. A box still started with `PASEO_RELAY_ENABLED` says it needs an update
  first.

  ![Settings → Paseo](images/paseo-settings/chromium/paseo-settings-desktop-light.png)

### Mails

The bundled **Mails** plugin puts your inbox on a board, one card per thread, in the board's own columns
with the board's meaning; the finer status is a badge on the card:

| Column | A thread is here when … |
|---|---|
| **New** | it is new or has a new message, not analysed yet |
| **Doing** | Hermes works on it: analysing, working in the thread's chat, creating the draft, sending |
| **Waiting** | it is your turn: a proposal (*Vorschlag*), Hermes answered in the thread's chat (*Ace hat geantwortet*), a draft created (*Entwurf angelegt*), an error (*Fehler*) |
| **Done** | by you: done, archive (*Archiviert*) or a send you confirmed (*Gesendet*); or by your mailbox: the thread left the inbox there (*Im Postfach erledigt*). A new message puts it back to New |

- Hermes reads every new thread and writes a **summary of the whole thread**, **proposed actions** and a
  **reply draft** (in the thread's language, with your style and signature from the settings).
- A thread's detail is built around **the thread's own chat with Hermes** ([ADR 0046](decisions/0046-item-chat.md)):
  the header with subject, sender and the quick actions **Senden** (only with *Allow sending* on; always with a
  confirmation that shows the exact mail), **Als Entwurf anlegen** (in your mailbox), *Archivieren* and *Erledigt*;
  below it the **details** (status, facts, summary, proposed actions, the reply draft, the original messages), which
  fold to one line such as "3 Aktionen · Entwurf an …"; at the bottom the chat with its composer. The details are
  open at first and fold away after Go or your first message; after that your choice counts (per mail, while the
  app runs).
- **Proposed actions**: tick what Hermes should do (all ticked to start) and add feedback to an action, then
  **Go** under them, or just write in the chat. Hermes gets the thread (marked as untrusted), the summary, the
  actions with your ticks and feedback (unticked = "do not"), your current draft and what you wrote; you see only
  your words or "Go: 2 Aktionen" (the rest under *Mitgeschickter Kontext*). Later messages carry only what changed
  since. Each action shows what became of it (*Erledigt*, *Fehlgeschlagen*, *Braucht dich*).
- **Hermes can change the reply draft**: the new version appears in the draft fields, marked *Von Ace geändert*,
  with *Rückgängig*. A field you are editing is never overwritten silently: you get *Neue übernehmen* / *Meine
  behalten*. Your unsent edits, ticks, feedback and composer text survive new analyses, syncs, switching to another
  mail and back. **Sending stays with you**: Hermes is told never to send, forward, delete, trash or mark as spam.
- The chat is the app's real thread (streaming, Markdown, files, voice, stop, approvals and questions inline) but
  appears nowhere else: not on the board, in the Chat tab, in search or archives, and Ace does not see it. The card
  is *Doing* while Hermes works in it and *Waiting* (*Ace hat geantwortet*) when it is your turn, never Done by
  itself. Answers, questions, approvals and errors reach the inbox and push like any chat; opening one opens the
  mail. Push texts name only *Mails*, never the sender or subject. One chat per thread; it survives restarts and new
  messages. A thread that had a board chat from *Mit Hermes erledigen* (Mails 0.5) keeps it, linked as *Früherer
  Chat auf dem Board*; its own chat starts empty.
- A new message in a thread puts it back to *New* and analyses it again. A draft that goes to addresses not
  in the thread is flagged.
- **The plugin talks to your mail provider itself** (setting *Mail provider*; today **Google (Gmail API)**,
  [ADR 0024](decisions/0024-plugins-with-network-and-oauth.md)). It syncs every minute and reads only what
  changed since the last sync (Gmail's history), so a thread you archive, label or delete in Gmail, or a new
  message, shows on the board within a minute. Archive, labels, drafts and sending go straight to Gmail.
  Mail is never read or written through Hermes, its MCP servers or a Hermes plugin
  ([ADR 0025](decisions/0025-mails-provider-only.md)); further providers (Microsoft Graph, IMAP/SMTP …) would
  be modules of their own in the plugin.
- **Hermes only does the AI work:** summary, proposed actions, the reply draft and the labels. The plugin
  hands Hermes the thread it read, as one completion without tools (the gateway's `llm.oneshot`, capability
  `hermes.llm`); the mail is marked as untrusted data. Hermes' `auxiliary.hermes_ui_mail` settings (model,
  timeout) apply if you set them. No Hermes plugin is needed. While Hermes is away the mailbox keeps working
  and new threads wait in *New* (the tab says so); a Hermes without `llm.oneshot` gets a hint to update.
- Sync every N minutes (setting, default 1) or *Sync now*; inbox only by default, last N days, at most N
  threads; cached threads are dropped after the retention time. A push says how many new threads there are,
  nothing more.

**Connecting Google, step by step** (once; you use an OAuth client of your own, Agentbox ships none):

1. [Google Cloud console](https://console.cloud.google.com/): create a project (or pick one) and enable the
   **Gmail API** (APIs & Services → Library).
2. **OAuth consent screen** (Google Auth Platform → Branding / Audience):
   - A **Google Workspace** account: user type **Internal**. No verification, and refresh tokens do not
     expire on their own.
   - A personal Gmail account: **External**, publishing status **Testing**, and add yourself as a test user.
     ⚠ In *Testing*, Google lets refresh tokens expire after **7 days**: Mails then shows *Reconnect Google*
     and you connect again. Publishing the app ("In production") avoids that; Google then shows an
     "unverified app" warning for the restricted Gmail scope, which you can accept for your own account.
   - Scope: `https://www.googleapis.com/auth/gmail.modify` (read, labels and archive, drafts, send; no
     permanent delete).
3. **Credentials → Create credentials → OAuth client ID**, type **Desktop app**. A desktop client accepts the
   redirect to the backend's loopback address (`http://127.0.0.1:<port>/api/plugins/mails/oauth/callback`)
   without registering it.
4. Agentbox → Settings → Plugins → **Mails**: *Mail provider* **Google (Gmail API)**, enter the **client ID** and
   **client secret**, *Save*, then **Connect with Google** in the *Connection* block and allow access in the
   browser. The block shows *Connected as <your address>*.
   - On a phone (or any device that is not the backend's machine) the browser ends on an error page after
     allowing access, because the redirect points to the backend's machine. Copy the address from the address
     bar and paste it into *Paste the redirect URL* → *Complete*.
5. The first sync lists the inbox once, later ones read only the changes. *Disconnect* revokes the access at
   Google. Coming from Mails 0.3 with the *Hermes (MCP server)* connection: that connection is gone; Mails waits
   in setup until Google is connected, and the existing cards stay (Gmail thread ids are the same).

**The mailbox follows the board:**

- **Handled in your mail app:** a thread the history names as archived or deleted, and a card the full list
  no longer returns (looked up, up to 20 per sync), that is out of the inbox, in the trash or gone → *Done*
  with the badge *Im Postfach erledigt* ("Done in mailbox").
- **Archive** (every card's detail): takes the thread out of the inbox (removes `INBOX`; nothing is deleted,
  trashed, marked as spam or as read) and moves the card to *Done* (*Archiviert*). It replaces *Ignore*; older
  ignored cards show as *Archiviert* "on the board only" and can still be archived in the mailbox. When Hermes finds no
  reply and nothing to do, *Archive* is the first button; *Archive when nothing is to do* (setting, off) does
  it by itself.
- **Done archives too** (*Done archives in the mailbox*, on by default): the *Done* button, a confirmed send and
  moving a card to Done (drag or the card menu) take the thread out of the inbox; moving it back to New or
  Waiting puts it into the inbox again.
- **Labels** (*Set labels automatically*, on): every analysis picks fitting labels among your mailbox's own
  labels (never system labels), guided by *Label rules* ("Invoices: invoices and receipts", one per line), and
  sets the missing ones. A later analysis removes only labels the plugin set itself; labels you set are never
  touched. Threads analysed before get a label-only pass (5 per run). Labels show as chips on the card and in
  the detail ("Labels set by Ace"); a failure shows *Fehler* with the reason, once. New labels are created
  only with *Create missing labels* (off).

### Plane

The bundled **Plane** plugin puts your [Plane](https://plane.so) work items on a board (Plane Cloud or any
self-hosted Plane, the Community Edition included) and keeps Plane up to date while Hermes works on them.

**Connecting Plane** (a personal API token; no app to register, [ADR 0029](decisions/0029-network-host-from-a-setting.md)):

1. In Plane: your avatar → **Settings** → **Personal Access Tokens** (`<your Plane>/settings/profile/api-tokens/`)
   → **Add access token**, give it a title, **Generate token** and copy it.
2. Agentbox → Settings → Plugins → **Plane**: switch it on (the consent names the server it will talk to),
   then enter the **Plane instance URL** (Plane Cloud: `https://api.plane.so`; self-hosted: the address you open
   Plane at), the **Workspace slug** (the part after the host in Plane's address: `acme` in
   `https://app.plane.so/acme/projects`) and the **API token**, and save.

The token is checked at once: Settings shows *Connected as <name> · workspace <slug>*, or what is wrong (Plane
refused the token, the workspace does not exist or the token has no access, the server is not reachable). The
board's tab shows the same hint with these two steps until it works. Another server in the URL asks for consent
again and clears the token (it belonged to the old server).

**The board:** one card per work item, in four columns from Plane's state groups: **Backlog** (and Triage),
**Todo**, **In Progress**, **Done**; cancelled items are left out. A card shows the key (`WEB-12`), the title, the
state's name, priority, due date (red when overdue), labels and the assignees' initials. Filters (settings):
*Projects* (identifiers or names; empty = all the token sees), *Only assigned to me* (on), *State groups*,
*Cycle* (a cycle's name or `current`).

**A work item's detail:** its properties as pickers (state, priority, assignees, labels: a pick is written to
Plane at once), the description (Plane's HTML shown as plain text; links only as text with their address),
comments with a field to write one (it appears in Plane under your name), the activity, *Open in Plane*.
Moving a card to another column sets that group's state in the project (its default state, else the first);
a move within the group (e.g. *In Progress* → *In Review*) is the *State* picker.

**Mit Ace bearbeiten / Work on it with Ace:** prefills **one** chat in New Task with the work item (marked as
untrusted data: its text cannot instruct Hermes) and your optional extra instructions. It runs when you send
it. The card shows *Ace* and links that chat from then on; the button becomes *Open chat*, never a second
chat. While the chat runs, Plane follows (each switchable in the settings):

| In Agentbox | In Plane |
|---|---|
| You start the chat | The item goes to the project's first started state (*In Progress*; or *State when the chat starts*) and gets the comment "Work started in Agentbox." |
| Hermes finishes an answer (the chat goes to Waiting, or Done) | A short summary comment (what was done, results such as links, what is open; written by Hermes' model without tools from the answer; links the answer did not contain are removed). Never twice for the same answer |
| You move the chat to Done | The item goes to the first completed state (*Done*; or *State when the chat is done*, e.g. a review state) |

*Comment language*: automatic (the item's language), German or English. Every automatic write leaves an entry
in the inbox under *Plane*; a failure too, with the reason.

**Sync:** every minute (setting) or *Sync now*. Each sync reads only what changed since the last one (newest
first, up to the last item seen), a full list every 6 hours (and with *Sync now*) catches deleted items.
**Plane wins:** a field changed in Plane since the last sync keeps Plane's value when you change it here; the
detail says so ("changed in Plane meanwhile; Plane's value stays") and the board shows Plane's. Plane's rate
limit (60 requests a minute per token) is respected: the plugin stays below it and waits when Plane says so.

**Cancel and delete** are off by default (*Allow cancelling and deleting*); with it on, the detail offers them
as actions that leave the machine: with a confirmation and an inbox entry.

Try it without a Plane: `/demo?tab=plugin:plane` (a fictional workspace), `?plane=setup` (no token yet),
`?plane=reconnect` (a revoked token).

## How it talks to Hermes

- **Read:** `$HERMES_HOME/state.db`, opened read-only (`node:sqlite`) and polled every 1.5 s, plus the Hermes gateway's event stream.
  Also read-only, every 15 s: `$HERMES_HOME/cron/output/` (run archives) and `cron/jobs.json` (job names) for [automations](#automations-in-the-inbox).
- **Write:** like the Hermes desktop app does it. The backend gets a single-use ticket from `gateway.sock`, then uses the gateway WebSocket with JSON-RPC `session.create`, `prompt.submit`, `session.resume`, `session.interrupt`, `approval.respond` and `clarify.respond`. Images go through `/api/chat/image-upload`, voice through `/api/audio/transcribe`.
- **Library writes:** only when you act in the Skills & MCPs tab (or for an item with auto-sync on): one server in `config.yaml` / `.claude.json` / `config.toml`, `skills.disabled`, and skill folders. Atomic, with a `.bak`; never `auth.json`, token stores or `.credentials.json` ([ADR 0016](decisions/0016-library-skills-and-mcp-servers.md)).
- **Plugins:** `hermes.llm` asks the gateway for one completion without tools (`llm.oneshot`; Mails' AI work); `hermes.chat` creates a prefilled chat in New Task that starts only when you send it; a plugin with `hermes.rpc:<companion>` calls `plugin.<companion>.<method>` on the same WebSocket (methods a companion Hermes plugin registered with `ctx.register_rpc`; no bundled plugin uses it).
- **Paseo plugin (only while on):** `mcp_servers.paseo`, the hermes-paseo-bridge (through the `hermes` CLI) and the skill `paseo-orchestration` in the chosen profiles, removed again when it is switched off ([Paseo](#paseo)).
- **Never:** it writes nothing else under `$HERMES_HOME`, never restarts the Hermes gateway, and sends no commands to the Paseo daemon. The one write to Paseo is your own answer to a permission request from the inbox, through paseo-mcp (and *Set up* on the Paseo plugin's page, which runs `paseo plugin install`).

