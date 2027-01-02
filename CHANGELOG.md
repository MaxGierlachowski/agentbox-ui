# Changelog

All notable changes. The backend and the app (phone, web, desktop) share one repository. Releases are
tagged `vX.Y.Z` (backend tarball, web app zip, desktop DMG; [docs/releasing.md](docs/releasing.md#release-vxyz));
store builds of the phone app `app-vX.Y.Z` (version and build number in `app/version.json`; up to 0.3.0:
`mobile-app-vX.Y.Z`). Desktop pre-releases before 0.4.0 were tagged `desktop-spike-N`.

## 0.41.1 – 2027-01-02

- **Android: the box's browser and HTML files no longer crash the app.** Opening "Browser der Agentbox öffnen" (and
  the preview of an HTML or SVG file) took the whole app down the moment the page's view appeared: one of its settings
  reached Android's view layer in a form it cannot read. A smoke test opens the browser screen in the release app on
  Android emulators, closes it every way and opens it again, so this cannot ship again unnoticed.
- **Phone: one side margin, a roomier bottom bar, the chat title with room.** Chats, the composer, toolbars, lists,
  board cards, the people bar, the Chat tab's and a box chat's messages and the floating buttons start where the page
  title does (14 dp, also in a phone's browser); tablets keep 20 on both. The bottom bar is 64 dp high, so its icons
  and the inbox badge no longer touch its top border. An open chat's header has two rows: back and the title over the
  full width, then the chips and the actions. Between a message and the card above it there is always the same gap (it
  sometimes went missing on Android).

## 0.41.0 – 2027-01-01

**Backend changed.** The status of a tool call (running, done, failed) comes from the backend; an older backend sends
none, and a group of calls then shows only how many there were.

- **More air, larger type on a phone.** Chat text is 17 pt by default on a phone (15 with a mouse; the font size in
  Settings still goes three steps either way, and a size chosen before moves to the nearest step). Secondary text,
  titles and tool cards are a size or two larger, chats have 24 px side margins and more room between messages, cards,
  settings rows and the inbox breathe more. With a mouse the same rules with smaller values (body 15, titles 18). Rows
  and buttons on a phone grow with the system font size (iOS Dynamic Type, Android font scale) instead of clipping;
  tab labels and counters grow at most 1.3 times.
- **Tool calls in one card.** Two or more tool calls in a row are one card: how many, which tools, and pills for what
  runs, what failed and what is done, also while it is collapsed. *Wartet auf dich* when a call waits for your approval,
  which stays its own row below the card. Opened, each call has its status, its argument and its output. A single call is
  a one-row card. The backend tells each call's status from Hermes' transcript (the same rules as Hermes' own display)
  and marks a call that has no result yet while the turn runs.
- **The box's browser in the phone and desktop app.** *Browser Anmeldungen* (and the setup, websites, apps and programs
  that sign in there) opens the box's own Chrome right in the app: on the phone as a screen of its own with *Fertig*,
  in the desktop app as a window of its own, both over the app's own connection to the box. While it is open you have
  control and Ace waits; closing it, a minute in the background, signing out or switching accounts hands it back. The
  page runs behind a proxy on 127.0.0.1 with a secret per session and reaches nothing of the box but the browser
  ([ADR 0059](docs/decisions/0059-box-browser-in-the-apps.md)). Works with boxes that are not updated; using it with fingers
  on a phone is comfortable from agentbox v0.1.0-rc.25 on. Needs the new app build; the web app the box serves keeps its tab.
- **Fixed (phone app):** a sheet with fields, such as *Mit deinem Konto anmelden*, moves up with the keyboard instead of
  staying behind it, and scrolls when there is little room. Dialogs on a tablet do the same.

## 0.40.0 – 2027-01-01

**Backend changed.** An older backend has no Proton Pass plugin. Programs of your own from other places than npm, their setup and their terminal need the agentbox
release v0.1.0-rc.24 or later (ADR 0031 of agentbox); on an older box *Eigenes Programm* keeps npm alone and shows none of it.

- **Any program of your own.** Settings → Skills → Programs → *Eigenes Programm* takes what the instructions of a program
  say: an npm or PyPI name, an install line such as `curl -fsSL https://… | bash`, the address of a download or a page on
  GitHub. Before the yes it shows where it comes from, what is fetched, its checksum and one warning in the app's
  language (an install script is marked as not pinned; the box's own text only when it says something more), and a guessed command can be corrected (looked at again). Its setup has the command that
  signs it in, a check, a sign-out, settings that are not secret, secrets (entered masked, then shown by name only,
  replaced or removed; Ace and the agents are not handed them but run as the same Linux user) and *Von selbst wieder anmelden* (only with a check and a secret). Where the box reads a program's
  questions wrong, *Terminal zeigen* shows the program's screen beside the guided view, with a field (hidden for secrets)
  and keys. Only the owner adds, sets up, signs in such a program or types into it. Try it with
  `/demo?backend=0.39.0&settings=skills`, an older box with `&programs=old`.
- **Proton Pass for agents (experimental).** A new plugin, experimental until it has been tried with a real Proton
  account and switched off until the owner switches it on, connects a Proton Pass vault with an
  access token. Agents search it, save new accounts with generated passwords, change passwords and type logins and
  one-time codes into the shared browser without seeing them, only on the login's exact website. Whether Proton keeps
  the old password in the item's history after a change by a token is not verified yet. Reading a secret in
  plain text is a separate switch, off by default; off means no tool returns a value into the chat, but an agent with a
  terminal can still get at values (through commands with secrets, on by default, or the vault's session). Every use is in Settings → Proton Pass with the agent's reason.
  The default profile gets the tools; other profiles and the coding agents only when chosen. Only the owner of the
  box can connect it. Best with a vault of its own for agents ([ADR 0058](docs/decisions/0058-proton-pass-plugin.md)).
- **Fixed:** a message sent while Ace was working no longer shows a second time at the end of the chat as *von Ace nicht
  bearbeitet* although he had read and answered it. Messages already marked that way by mistake disappear with the update.
- **Fixed:** the chat of a connected box appears with all its questions at once. Before, its open question showed first
  and moved down when the older ones came in, so a tap right after opening the chat could open the wrong question or none.

## 0.39.0 – 2026-12-31

The backend of this repository is unchanged. The new switch needs agentbox v0.1.0-rc.23 on a box (`ai/setConnectionTrust`);
on an older box it is not shown.

- **Private connections without asking.** Under Skills & MCPs → MCP servers the owner can switch *Ohne Rückfrage* on for one
  private claude.ai connection. The coding agents then use it without asking first, also to change or delete something
  there; every other connection, and any added later, still asks. It counts at once, also for agents already running.

## 0.38.0 – 2026-12-31

**Backend changed.** An older backend has no menu; what is typed goes out as before. Ace's two models need this backend too,
and on a box agentbox v0.1.0-rc.22, which no longer overwrites the model in the background.

- **Cards from Paseo workspaces.** An existing Paseo workspace can be turned into a linked card draft.
- **Choices from scripts.** A script can offer up to three answers on a post of Ace and read the decision.
- **Skills and commands behind "/".** Typing `/` in a chat lists the skills and commands this chat can run, each with a
  short description, and filters while you type. A picked entry takes further words (`/wrap-up only the open tasks`) and
  runs in that chat. Skills in the folder `shortcuts` come first. What a command only answers (`/status`, `/usage`)
  stands above the message field. Needs the right to manage Ace on a box with several people.
- **Two models for Ace.** On a box his chats and his work in the background each have their own model again (e.g. Opus in
  chats, Sonnet in the background): Settings → Ace and Settings → Agents set each on its own, and changing one never changes
  the other. Replaces *One model for Ace* from 0.34.0.
- **Fixed:** a message that started a skill shows the command as it was typed, no longer parts of the skill's text.
- **Artifacts on a phone:** the "Delivered / All files" switch no longer collapses under the list.
- **Fixed:** on a phone, Settings → Ace → Datenquellen no longer runs off the right edge: the choice *Aus | Nur lesen* moves
  below the buttons when they do not fit. Long labels of such choices take two lines instead of overflowing.

## 0.37.0 – 2026-12-31

**Backend changed.** Needs agentbox v0.1.0-rc.21, which switches connected boxes on; on an older box everything stays as it is.

- **Connected boxes.** Settings → Connected boxes connects this box with the one of somebody else by a link, and both sides
  compare six digits. A question to the other box is asked in the chat or by Ace, and its answer comes back there. A
  question that comes in stands in the inbox: Ace suggests an answer, a person sends, changes or declines it. The other box
  sees only what was sent, never the suggestion or a private note. Only owner and admin connect boxes. Ace does not answer
  alone yet. Needs an Agentbox with members that has connected boxes switched on
  ([ADR 0055](docs/decisions/0055-connected-boxes.md)).
- **Fixed:** on a box with several people, a card without a title of its own no longer shows an internal note as its title.

## 0.36.0 – 2026-12-31

**Backend changed.** Several people on one box need the Agentbox version with a team; without one everything stays as it is. The subscription limits also need the
backend of this release; older ones hide the group.

- **Sign in with mail and password.** The app opens with a sign-in instead of the pairing screen, at Agentbox Cloud or an own
  server; QR code and link stay as a small side way. Invitations open a page to join with an own password, and devices from
  before are asked once whose they are. Needs an Agentbox with members
  ([ADR 0056](docs/decisions/0056-mail-and-password-first.md)).
- **Who did what.** With several people on a box each card shows who is in charge of it, a chat names whoever wrote and who
  allowed something, and *Person in charge and history* on a card tells the rest. The board filters by person, everybody
  sees only what they may use, and a viewer watches without a message field. Alone on a box nothing changes. Try it with
  `/demo?backend=99.0.0&team=1&as=member`.
- **The relay of a Cloud box** stands under Settings → Connection, also in the browser. There is nothing to change.
- **New device.** A sign in on a new device stands in the inbox of that person. *That was not me* removes the device and leads
  to a new password.
- **Rights on the box.** The backend checks for every request and every live event what the person may do, and shows people
  limited to projects only those. Cards know who created them and who is in charge, messages who wrote them, approvals who
  gave them; each card has a history. Read entries and notifications are per person
  ([ADR 0053](docs/decisions/0053-people-and-rights.md)).
- **Subscription limits.** Settings → Usage starts with how much of each subscription is used: the 5-hour and the weekly
  window (and a model's week) as a bar with the percent and when it resets ("Wird heute um 19:00 zurückgesetzt"), the plan
  and who uses it. Hermes' own logins come from its `model.options`, the coding agents' Claude accounts from Paseo's
  `paseo-claude-accounts`; one login that both use is shown once. Warning colours near the limit, the last reading with
  its age when a read fails ([features.md](docs/features.md#usage), `GET /api/usage/limits`).
- **The Paseo app on your phone.** Settings → Paseo pairs it with a QR code. *Phone access* is off until the owner of the box
  switches it on, and switching it off disconnects every phone at once. A paired phone has full access to all agents,
  terminals and files, past the rights of the people on the box; the connection runs through Paseo's relay
  ([ADR 0054](docs/decisions/0054-paseo-phone-pairing.md)).
- **What somebody types opens nothing.** With several people on a box, a path or a file note typed into a message no longer
  makes that file readable in the chat, a file is accepted only with its content, and a coding agent can be linked only by
  somebody who may change it where it is. Answers, reasons and notices always carry the name of whoever wrote them.
- **Team.** Settings → Team invites people by link, QR code or mail, gives them one of four roles or an own one, limits a
  person to projects, and shows what was changed. The box may send mails through an own mail server. Notifications come for
  all cards or only for one's own.
- **Signing in from anywhere.** For a self-hosted box, Settings → Team checks an own domain, with guides for Caddy, nginx and
  Cloudflare Tunnel, and makes the key for the sign-in service of a box that cannot be reached from outside.
- **Faster from afar.** Answers over the remote connection are compressed, and a self-hosted box can use an own relay
  (Settings → Connection, with a team under *Signing in from anywhere*).
- **Photos and files on the iPhone.** The picker opened behind the closing sheet and vanished with it; it opens after the sheet
  now. A tile shows that picked photos are still being read, and a refused camera says so.
- **Only models of connected accounts** can be picked. When a message cannot be worked on, the chat says why, and a new card
  takes its title from the message.
- **Same title, new chat.** A new card never lands in an older conversation that has the same title.
- **Dictation flows.** The Mac app recognizes speech on the Mac itself (macOS 26 and newer), also with Siri and Dictation
  switched off, and the iPhone on the phone where its language is available. The words run into the field one after the
  other. Where only the box can transcribe (Firefox), it gets parts of at most 28 seconds and longer breaks instead of the
  whole recording every 2.5 seconds ([ADR 0052](docs/decisions/0052-dictation-on-the-device.md)).
- **Text size in chats.** *Settings → General* sets how large messages, code and the message field are, in seven steps and
  for this device only. The default is one point larger than before: 15 on the desktop, 16 on phones and tablets.
- **Attached files arrive in the Mac app.** The file dialog could close without the chosen file showing up and without a
  word: WebKit may discard the dialog's input while it is open. It now stays in the page until the choice is made. A
  dropped or pasted file that cannot be read says so too.

## 0.35.0 – 2026-12-29

**Backend changed.** The box says how far its update is, and whether something works on it, from Agentbox 0.1.0-rc.19.

- **The box follows the app.** Pressing *Update* in the desktop or phone app updates the Agentbox too: the restarted app
  starts it once neither Ace nor a coding agent works, and a card shows every step. Older boxes, and apps that the store
  updated by itself, need one tap. No shell command appears any more on a box that can update itself
  ([app-updates.md](docs/app-updates.md)).
- The Android release carries only the notes of its own version; the whole changelog was too long for a GitHub release.

## 0.34.0 – 2026-12-29

**Backend changed.** Grouping repositories, suggestions for apps, Figma, programs and one model for Ace on the AI account
page need Agentbox 0.1.0-rc.18 or newer.

- **Several repositories in one project.** Settings → Projekte & Labels joins projects and makes a folder its own project
  again; cards, labels and chats go along. The code step of the setup asks which repositories belong together. Ace is told
  about every folder of the project in front of a chat's first message
  ([ADR 0051](docs/decisions/0051-several-repositories-in-one-project.md)).
- **Programs.** Settings → Skills lists the command line programs of the box and signs in to them without a terminal: the
  page opens in a tab, and what the program asks is answered in the app (`components/programs`). Infisical, Vercel, Supabase
  and seven more are offered, any other one from npm after a look and a yes.
- **New chat on the iPhone.** The message field stays above the keyboard: the screen is no longer a page sheet. The optional
  title field is gone from the wide dialog.
- **Apps.** The step "Apps verbinden" starts with a few apps that fit the role and the repositories, the search stands below.
  Figma can be connected for the coding agents, through Claude Code's own sign in.
- **Skills & MCPs.** An app of the box no longer counts as "Nicht synchron" because every agent has its own key to it, and
  agents that are switched off are not listed on a box.
- The search says "Sucht …" instead of a number while it runs, and looking up the claude.ai connections shows that it takes
  up to a minute.
- An app or skill appears in one piece, so no press on its buttons is lost while the page loads.
- **Settings.** The overview says *Connecting …* while the app still tries and *Not connected* only once that failed. On a
  box the menu is complete from the start, and the address of the page no longer stands in for the name.
- **One model for Ace.** On a box his chats and his work in the background use the same one, wherever it is changed
  (Settings → Ace, Agents or AI account).
- **Settings → Paseo** lists only agents that are ready. On a box it shows no technical names, and Claude once.
- **Skills in the setup.** Ace sends one message for each repository with the skills he chose for it, instead of a table
  (`SkillTalk`). Settings → Skills shows the same as cards to open (`SkillCards`).
- **The setup does not wait.** Skills and routines are set up behind the scenes; their step shows how far they are, and a
  failure stays there with a button to try again (`lib/step-run.ts`). The sign in with Claude counts at once, only a
  problem with Ace's first answer shows up.
- **Ace picks the project himself.** A card, draft, chat or question he creates goes on the board of the repository or topic
  it is about, and he says which one he took. The project in Settings → Ace is for what fits none
  ([ADR 0043](docs/decisions/0043-ace-asks-a-hidden-helper.md)).

## 0.33.0 – 2026-12-27

**Backend changed.** The search for apps and skills, skills per repository, Google and the private connections need Agentbox
0.1.0-rc.17 or newer; on an older box the pages stay as they were.

- **Apps and skills.** One search in the setup, in Settings and in Skills & MCPs (`components/library/Finder.tsx`). What
  Agentbox checked comes first, entries of the community show their source and need a yes. An app counts as connected only
  after it answered. Own servers, keys and pasted JSON work too.
- **Skills per repository** in a table (`SkillTable`), nothing is written into the repositories.
- **Google.** Gmail, Calendar and Drive connect with one sign in where the box offers it. Before anything changes there, the
  app shows what exactly and asks (`components/WriteRequests.tsx`).
- **Suggestions.** In the first two weeks Ace suggests apps and skills that would save work, twice a week at most. He never
  installs anything; Settings → Ace switches it off ([ADR 0050](docs/decisions/0050-ace-suggests-in-the-first-two-weeks.md)).
- **Introduction and setup** stay dark until the board, nothing waits: the next question comes right after signing in and
  repositories arrive one by one. Routines have a time and weekdays to pick. The chat ends with a summary and one button.
- **Tour.** Eight steps, now also projects, setup cards and settings. The last one opens a new chat with ideas.
- **New chat.** Project and assistant are shown on top and can be changed.
- **Ace.** Rules are a short sentence with a longer instruction behind it, the rule about the night is his quiet hours, and a
  new profile starts with the recommended data sources.
- **Usage.** List prices of the day from models.dev or OpenRouter with source and date (`AGENTBOX_UI_PRICES=off` switches the
  request off). The box's own runs are left out.
- **Coding agents.** Skills & MCPs lists the connections of the claude.ai account, a switch turns them off. A question
  reaches the phone only when Ace does not answer it, one about a private connection at once.
- **Header and settings.** One header on every page, the open part of the settings is in the address, a short break of the
  connection changes nothing, and long lists of projects have a search.
- **Android: updates show their progress.** After you accept an update from Google Play, a banner above the bottom bar shows
  the download and then *Install*. It asks first while there is unsent text or an unsaved edit. It replaces the sheet that
  offered the restart ([docs/app-updates.md](docs/app-updates.md)).

## 0.32.0 – 2026-12-27

**Backend changed.** Works with every Agentbox; the live model list and the Paseo plugin on a box need Agentbox 0.1.0-rc.15 or newer.

- **Projects.** The server notices new, renamed and archived projects within 1.5 seconds and tells every open app, so a
  repository cloned during the setup shows up without a reload. The project switcher and Settings → Ace show the name on
  top and the shortened folder below it.
- **Models.** On a box every model list also offers the models of the connected AI account (`ai/status`), with names
  instead of ids. Models that a newer version of the same family replaces are folded behind *Older models*.
- **Paseo.** The bundled plugin is on with its rights from the first start on a box, also after an update. An owner who had
  switched it off keeps it off; other installs are unchanged.
- **Ace.** Confirming his autonomy in the setup also switches him on.
- **Settings.** The name of a box is shown correctly behind a long web address.

## 0.31.0 – 2026-12-26

**Backend changed.** The setup, its cards and the new box settings need Agentbox 0.1.0-rc.15 or newer; older boxes and
backends without Agentbox show none of them.

- **Set up a box with Ace.** After the introduction the box is set up in a chat: AI account, about you, code or apps, skills,
  routines and your phone, each with its own widget. Every step can wait; the box keeps the place (`app/setup.tsx`,
  `components/setup`).
- **Setup cards.** Steps left open are cards in *New*. A card opens its own page: why, how long, what you get, and
  *I don't need this*.
- **Settings.** Sections stand in groups with an overview in front. New: AI, code, apps, skills and the box's browser,
  rules and about you, sign in, your data, health, the box's devices and signing out. Nothing was removed.
- **Several accounts.** Settings → Accounts lists the Agentboxes this device is signed in to: add, switch, rename, remove. An
  Android push opens the account it came from ([ADR 0049](docs/decisions/0049-several-accounts-on-one-device.md)).
- **Agentbox Cloud.** A hosted box links to its boxes, access, billing and account. A self-hosted one never does.
- **Ace's sphere** from the introduction shows wherever you wait for Ace (`shared/ace`).
- **Signing out** removes everything the box left in the browser and ends its push.
- **Readability.** Stronger text and link colours in light and dark, better keyboard and screen reader support in the setup.
- **Phone app:** Expo SDK 58.1.5, built with the iOS 27 SDK. **Car app** 0.2.0: several paired boxes, with a
  switch at the top.

## 0.30.0 – 2026-12-25

**App only.**

- **iPad: cards and dialogs.** The cards of Skills & MCPs and Artifacts were as high as the whole grid and the tab did not
  scroll; the dialogs to add or edit skills and MCP servers had no content. Both came from sizes the browser and the native
  layout engine read differently (`h-full` in a wrapping row, `flex-1` in a dialog without a height).
- **iPad: menus.** From 700 to 1023 px (an iPad upright) *Add*, the project switcher and other menus did nothing: the menu was
  only drawn in the wide layout. Rows are 44 px on touch screens.
- **iPad: layout.** The chat pane puts its actions under the title, its edge can be dragged with a finger, the header is
  56 px high, the inbox filters share one toolbar, segmented controls no longer wrap, board columns are at least 220 px wide,
  settings and bottom sheets keep a readable width, dialogs move up for the keyboard, and keyboard hints are gone on touch screens.
- **Check:** `e2e/tablet.spec.ts`, and *Store screenshots* with the platform `ipad` shoots every tab on three iPad simulators.

## 0.29.0 – 2026-12-25

**Backend changed.**

- **Settings → Memory.** What the assistant remembers about you and its own notes: read, correct, add, delete. A hint when
  it is almost full. `GET` and `POST /api/memory` (`src/memory.mjs`), closed to the agents' tools.
- **Today.** An automation opens Settings → Automations; a failed run says so in words, a good one says nothing.
- **Failed messages.** A message that could not be sent (Ace restarts) no longer leaves its card on *running*.
- **Teams.** A colleague's reply to a post of Ace names them, to Ace and in the thread, and a message that waits no longer
  shows the note about its author as text.
- **Run now** says when an automation did not start. The monthly amount in Settings → Usage is saved once per change.

## 0.28.0 – 2026-12-25

**Backend changed.**

- **Settings → Automations.** Everything Ace does on a schedule in one list, the paused ones too: when it runs next, why the
  last run failed, a switch, *run now* and *delete*. Examples open a new chat with the text filled in. Schedules read as
  words (*Weekdays at 08:00*), in the inbox's Today view as well. `GET /api/automations`, `POST /api/automations/:id`.
- **Automatic updates.** Settings → About on an agentbox box has a switch: new releases install themselves between 3 and 5
  at night, when neither Ace nor a coding agent works (agentbox 0.1.0-rc.13 on, `/api/box/update/auto`). Off by default.
- **Screen readers.** On the web, switches, checkboxes, tabs and foldable rows now report their state (`aria-checked`,
  `aria-selected`, `aria-expanded`); React Native Web drops `accessibilityState`. Fields and switches in Settings
  carry the name of their row, every pressable has a role, and small grey text is a little darker. `e2e/accessibility.spec.ts`
  runs axe over the main screens.

## 0.27.0 – 2026-12-25

**Backend changed.**

- **Ace knows who is writing.** On a box a team shares, a colleague's message carries their name: Ace answers them, not
  the owner, and the chat shows who wrote it (hosted boxes from agentbox 0.1.0-rc.12 on, header `X-Agentbox-Member`).
- **Starts faster in the browser.** The start bundle is 17 percent smaller (964 instead of 1157 KB): the demo's sample data
  loads on demand. The logo shows while it loads, not a blank page.

## 0.26.0 – 2026-12-25

**Backend changed.**

- **Settings → Usage: a notice at your amount.** What the assistant cost this month, and an amount in dollars at which you
  get an inbox entry and a push. Nothing is stopped.
- **A new box starts with an invitation**, not with four empty columns: what the board is for, and a button for the first chat.
- **A box without an AI says so.** With the setup skipped, a message failed without a reason and the inbox called it done.
  Now a line on top leads to the setup, and the inbox reports the failure.
- **Skills & MCPs** leaves out skills that cannot run on this system (Apple Notes on a Linux box).
- **Settings opened by a link or a reload** wait for the connection. Usage, Assistant, Agents and plugin pages showed
  "not connected" until you left them.

## 0.25.0 – 2026-12-25

**Backend changed.**

- **Settings → Usage: what your assistant used and what for.** The estimated cost and the tokens of the last 7 or 30
  days, split into chats, automations and the other assistants, and the chats and automations that used the most.
  The figures are those Hermes keeps per session; coding agents run on their own accounts and are not included.
- **A new chat offers tasks to start with** that fit the work the box is set up for (boxes from agentbox 0.1.0-rc.11 on).
  A tap fills in the message, nothing is sent.
- Settings → About shows the real version in the web and desktop app (it was the phone app's).

## 0.24.0 – 2026-12-25

**Backend changed.**

- **A chat says what happened in plain words.** Tool rows read *Run a command*, *Start a coding agent* or *Search the
  web* instead of raw names like `mcp__paseo__create_agent`; the raw name moved to the expanded details. The same goes
  for the live line on a card and for the tools of coding agents.
- **Tool rows keep their detail after a reload.** Command, file or search text used to be there only while the call ran.
  An older backend shows the rows without it.
- **No technical words around chats.** Sources read *Board*, *Terminal* or *Automation* instead of `kanban`, `cli` or
  `cron`, the chat header no longer shows an id (it stays in the menu), and *Archive all* fits into a narrow column.
- **What's new in Settings → About.** Every version since 0.1.0 with what it added, what can be configured since then
  (and where) and what it fixed, in German and English. The newest one is open. The texts are in
  `app/src/lib/changelog.ts`; a release without its entry there fails the app's tests.
- After an update a chat no longer says for two minutes that a background process runs when it ended long ago.
- No more "Board tools for chats are ready" in the inbox after an update.

## 0.23.0 – 2026-12-25

**Backend changed.**

- **The assistant is called Ace everywhere.** The word "Hermes" is gone from every text a user sees: web, phone, car
  and desktop app, notifications, plugins, error messages, the demo and the store listings (new title *Agentbox: AI
  Agent Board*). Texts about the product say *Agentbox*, texts about the assistant say *Ace*, and it introduces
  itself that way. Commands, paths, settings and stored data keep their names
  ([docs/legacy-identifiers.md](docs/legacy-identifiers.md#the-word-hermes)).
- **A chat started while Ace restarts no longer fails.** The backend waits for the gateway (up to 25 s) and looks for it
  every 3 s instead of up to every 30 s. Before, the first task right after the setup of a new box could end in
  *Agentbox gateway not connected*.
- **The phone app says when an update is there** ([docs/app-updates.md](docs/app-updates.md)). Installed from Google
  Play: Google's own update dialog, then an offer to restart. From TestFlight or the App Store: *Update verfügbar* with
  *Aktualisieren* (opens the app there) and *Später* (quiet for a day, per version). Asked only in a quiet moment, never
  over the pairing, onboarding, camera or unsent input. APKs from GitHub, web and desktop are unchanged. After a
  TestFlight upload the new workflow `testflight-feed.yml` announces the build once Apple has processed it. Privacy
  policy updated.
- **Shared logic comes from `@mxgi/app-kit`** ([app-kit](https://github.com/MaxGierlachowski/app-kit), MIT): the queue of the
  usage data, the client of the support chat and the update prompts, the same code as in the maintainer's other apps.
  Nothing changes for users, and saved answers stay.
- **More of it in `@mxgi/app-kit` 0.2.0**: sending through Firebase, the limit for wrong passwords, building and signing for
  iPhone, uploading the store listing. The texts for the stores are now plain files in `store/metadata/`
  ([store/README.md](store/README.md)). The secret `IOS_PROFILE` is no longer used; the profile comes from Apple.
- **Backend: the limit for wrong passwords cannot be dodged with a made-up address.** Behind a proxy it counts by the address
  that the nearest proxy reports, not by whatever `X-Forwarded-For` starts with.
- iOS: the privacy manifest names the data the app collects. Builds need JDK 21 instead of 17.

## 0.22.0 – 2026-12-24

**Backend changed.**

- **Devices: full device management in the app** (ADR 0048). Settings has its own section *Geräte / Devices* on
  the phone, in the web app and in the desktop app: pair a new device with a QR code or link (copy, share sheet,
  countdown, cancel, new code; it switches to *paired* live), rename devices, remove one or all others (access
  ends at once, also open connections and push), see how each is connected, when it was last seen, paired and
  until when it is valid. **Changed security rule:** every paired device may now create pairing codes, not only
  the host; the other devices get an inbox entry and a push for each new device. Removing a device also cancels
  the pairing codes it opened, so a removed device cannot come back through them. **Sliding device expiry:** a
  device that is used keeps its access (with fewer than 30 days left, a request extends it to 90 days and
  re-sends the cookie); unused devices still expire after 90 days. `AGENTBOX_UI_PAIRING=host` restores the old
  rule. At most 3 open codes, 10 new codes per device per 10 minutes. New devices name themselves more clearly
  (*Pixel 8 · Agentbox app*, *Safari · macOS*); duplicates get a number. An older backend shows the list
  read-only.

## 0.21.0 – 2026-12-24

**Backend changed.**

- **Mails: each thread has its own chat with Hermes** (ADR 0046, Mails 0.6.0). The mail's detail is now the place
  where the work happens: subject, sender and the quick actions *Senden*, *Als Entwurf anlegen*, *Archivieren*,
  *Erledigt* at the top; the details (summary, actions, draft, messages) fold to one line; the chat with Hermes at the
  bottom. Tick and comment the proposed actions, press **Go** or just write: Hermes gets the thread, your ticks and
  feedback and your current draft, and can change the draft (marked, with *Rückgängig*; a field you are editing is
  never overwritten silently). Each action shows its result. Sending stays with you. The chat appears nowhere else
  (board, Chat tab, search, Ace); its answers and approvals reach the inbox and push like any chat and open the mail.
  *Mit Hermes erledigen*, *Chat öffnen / Neuer Chat* and the feedback box with *Neu generieren* are gone; a board chat
  from before stays linked. **Mails asks for its new permission once** (*Settings → Plugins → Mails*: it waits in
  *consent* until you allow "a Hermes chat per item").
- **Plugins: an item's own chat** (`hermes.chat.embedded`, [docs/plugins.md](docs/plugins.md#an-items-own-chat-adr-0046)):
  a `chat` section, the hook `chatCompose`, update blocks for `chatChanged`; unsent edits in any plugin detail now
  survive new revisions, other items and back, with a conflict prompt when the server changed the same field.
- **Phone, web app: an early tap on a board column is kept.** On a slow phone a tap on a column's tab while the board
  was still loading was undone by the board's own first jump, or left it between two columns.
- **Details open at the side, as a pop-over or full screen** (ADR 0045). The new *Öffnen als* button in a chat's or a
  plugin item's header (and Settings → General → *Details öffnen*) picks how details open on wide screens: next to the
  tab as before, as a large dialog over the dimmed tab, or over the whole area under the header, like Notion's page
  menu. It switches at once without reloading the detail and is remembered on the device. Phones are unchanged.
- **Ace archives finished chats in the Chat tab himself.** New built-in rule `done-archive` (ADR 0037, addendum
  0.20.1): a Chat-tab entry has no columns, so its way to finished is the archive. Ace archives an entry whose task
  is verified done, with only optional steps or self-reporting jobs left (autonomy *Normal* and *Voll*: logged with
  undo, no post; *Vorsichtig*: a proposal "Archivieren"). Not while its agent or a job still runs, a question to
  you is open or you wrote in it within the last 30 minutes. Board cards still go to Done. Before, Ace judged such
  entries done and did nothing.
- **Ace's data sources work without asking, and you set their trust in Settings.** Hermes 1.0.8 asks before every
  tool of an `untrusted` server, read-only annotations included, and nobody answers in Ace's sessions; sources
  whose tools were all annotated read-only got `untrusted` and were refused on every call. A new grant (and
  *Empfohlen*) is now `full` ("Automatisch"): the granted read tools run without asking, the confirmations say so.
  *Settings → Ace → Datenquellen → Vertrauen in Hermes* shows the tier and lets you choose *Automatisch (Ohne
  Rückfrage)*, *Ohne Rückfrage* (after a confirmation) or *Mit Rückfrage*; a refused source says so. Your choice
  survives regrants, overrides, *Empfohlen*, off → on and the reduction on start; Ace's tokens and his Hermes
  administration cannot change it. Existing grants are not migrated: an old refused one stays so until you click
  (a choice, *Freigeben* again or *Empfohlen*). Only granted read tools run either way (ADR 0035, addendum
  2026-12-23).
- **The store app asks whether it may share usage data** ([docs/analytics.md](docs/analytics.md)). Once, as a
  sheet with *Ja, gern* and *Nein, danke*; Settings → About → *Nutzungsdaten teilen* changes it. Only after a yes
  the iOS and Android store builds send screens (route patterns), onboarding steps and a few events (backend
  paired, demo, chat started, message sent with counts only, push on) under a random id to the developer's own
  OpenPanel. Never prompts, chat contents, titles, projects, models, files, server addresses or node ids. A no
  sends nothing; web, desktop, development builds and forks never track. Privacy policy, store privacy answers and
  the iOS privacy manifest are updated; `ios.yml` and `android.yml` pass `ANALYTICS_URL` and the secret
  `ANALYTICS_CLIENT_SECRET` to the build.

## 0.20.0 – 2026-12-23

**Backend changed.**

- **New app icon.** The Agentbox box from the product page replaces the "H" everywhere: phone and desktop app, web app,
  menu bar, notifications, Android Automotive, store graphics and the brand in the app's header. Hermes' avatar in
  chats keeps its "H". All sizes come from one drawing (`store/graphics/src/icons.mjs`).
- **The desktop app can update itself** ([docs/desktop-app-updates.md](docs/desktop-app-updates.md)): Tauri's
  updater checks 20 s after start and every 6 hours, shows "Agentbox X.Y.Z is available" with *Install and
  restart*, and installs only archives signed with the maintainer's key for exactly that version. Also *Check for
  Updates…* in the menu bar and Settings → About → Updates. `release.yml` signs the re-signed bundle and attaches
  `.app.tar.gz`, `.sig` and `latest.json`; publishing a release offers it through the release `desktop-latest`
  (`desktop-update.yml`). Active from this version on: earlier desktop apps need its DMG once.
- **A failed rename of Ace's old profile is no longer silent.** When `hermes profile rename` fails, the backend log
  names the reason and the command that finishes the move (`hermes profile migrate-identity <old> <new>`); Hermes gets
  three minutes for it instead of one.
- **Swipe to rate Ace's posts.** Right is 👍, left is 👎, in the feed and in *Heute*; the thumbs are larger, and the
  notice has *Rückgängig*. A rating never answers the post. `GET /api/feedback` now also exports how a post was answered.
- **Scripts can ask a question through the system bot.** `POST /api/system-bot/posts`
  `{ message, details?, context?, urgent? }` writes one question as a post in the Chat tab: no card, no model run. The
  reply opens a normal Hermes chat that carries `context`, so the agent there can finish what the script waits
  for. `PUT /api/quick/:id/archive` takes a post away once it is resolved.
- **The "History / Today" switch in the phone inbox has its full height again.** It was squashed and covered the first
  heading.
- **Cards waiting for an approval say "Approval:" in English.** The label was always German ("Freigabe:").
- **The phone board keeps its column when the app opens on another tab.** Opened on the inbox (from a notification, for
  example), the hidden board jumped to Done on Android and saved that as the chosen column.
- **New store screenshots** for Android, iPhone and iPad with the current app and icon.

## 0.19.1 – 2026-12-22

- **The app is called Agentbox.** The name shown in the app, on the home screen, in notifications, on the website and in
  the store texts is now "Agentbox" instead of "Agentbox UI"; the DMG is `Agentbox-vX.Y.Z-aarch64.dmg`. On a Mac, delete
  the old *Agentbox UI.app*. Bundle ids, stored keys and the `agentbox-ui` package, CLI and variables stay, so pairing and settings carry over
  ([docs/legacy-identifiers.md](docs/legacy-identifiers.md)).
- **Support chat on its new host.** The chat goes to the shared Chatwoot at `support.hosting.home.mxgi.io`; the old
  host is gone.

## 0.19.0 – 2026-12-22

**Backend changed.**

- **Desktop app: HTML artifacts run their scripts.** Interactive reports and charts in the artifact preview now work
  in the Mac app as in the browser. The page loads from the app's own sandboxed scheme, which Tauri does not know:
  still no network, no access to the app, its storage or its commands. Other platforms unchanged
  ([ADR 0044](docs/decisions/0044-artifacts.md#scripts-in-the-desktop-app-amendment-2026-12-22)).

- **Artifacts.** A new tab collects the files chats delivered (attachments, `::preview`, `desktop_preview`, links to
  pages, PDFs, images, spreadsheets): search (also in text files and by chat title), kinds, *All files* for what a
  chat only named or wrote, a preview that steps through the list and *Open in chat*, which scrolls to the message.
  A chat's header shows its count; a tap opens its artifacts next to the board (desktop) or as a screen (phone).
  HTML and SVG render in a sandbox without network or access to the app. Desktop: ⌘E; phones: the last bar tab is
  now *More* (Artifacts, then plugin tabs). The backend keeps an index in `data/artifacts/`, built in the background;
  agents get `artifact_list` ([ADR 0044](docs/decisions/0044-artifacts.md)).
- `::preview{file=…}` lines show as a file card instead of raw text.
- **Agents as a tree under Hermes.** The agents button opens a tree instead of a flat list: Hermes on top, the
  chat's agents under it, successors under their predecessor and each agent's background tasks (subagents, shells)
  under the agent. Filters Alle / Aktiv / Wartet / Fertig, a Baum / Liste toggle, breadcrumbs and a status card in
  the agent's detail. On the desktop the pane expands to a full overview (tree left, transcript right). The agent
  card in a chat shows its successors and background tasks. Design: `design-changes/agent-hierarchy.md`.
- **Ace's posts archive themselves once answered.** After a button that answers a post (one of its actions,
  "Nein", or undo of a report) the chat goes to the archive, unless Ace is still answering in its thread or his
  last answer asks something. The toast says "Erledigt und archiviert" and has *Rückgängig*; a reply in the
  thread brings the post back. "Später" and 👍/👎 leave it where it is.
- **Ace asks other agents.** When a fact is missing he asks another Hermes profile in a hidden session (no card, no
  chat) and goes on once the answer is there. The helper only reads, enforced per tool call by a small Hermes plugin;
  a write needs your approval, in the inbox and as a push. One that runs out stays in the inbox with *Ask again*. Autonomy *Full* asks on its own, *Normal* on your go,
  *Cautious* never. *Settings → Ace* has the limits, its log shows question, answer and result
  ([ADR 0043](docs/decisions/0043-ace-asks-a-hidden-helper.md)).
- **Ace picks the project.** *Settings → Ace → Project* is the default for his cards, drafts, chats and questions; the
  board tools of every chat take a `project` and list the projects. An unknown or archived project is an error, never
  a silent *Default*.
- After the update send `/reload-mcp now` once in a chat: Hermes keeps the old list of board tools until then.
- **Support chat.** Settings → About → Support, "Help with connecting" on the pairing screen and the support page
  on GitHub Pages open a chat with the developer (self-hosted Chatwoot, no push; a new reply shows when the app
  opens). Nothing is sent before the first message. Privacy policy, privacy manifest and the store answers cover
  it: the next store build needs "Customer Support" (Apple) and "Other in-app messages" (Google) declared.
- **Store builds.** The iPad header starts below the status bar, a German device gets the German app on iOS, and
  store screenshots come from the demo mode. App 0.18.0 (build 33).
- **Android Automotive (source and CI build).** A separate media app in `automotive/` reads the briefing and chats
  aloud; not part of this release's downloads ([docs/automotive.md](docs/automotive.md)).

## 0.18.0 – 2026-12-22

**Backend changed.**

- **Settings → Agents: every Hermes profile and its default model.** One row per profile (main, Ace, bots,
  unused leftovers) with a line about it and its last session. The model picker is the chat's live list for
  that profile (models Hermes' static catalog lacks included) plus a custom model ID; Hermes' CLI writes it,
  the row shows the value read back and offers undo. Ace's row is the same value as Settings → Ace, which links
  there.
- **Settings → Paseo.** With the Paseo plugin on, Settings gets a Paseo section: providers on/off, each provider's
  default model (Paseo's catalog or a custom model ID), custom models, agent switches. Written through Paseo's
  config API (applied live), with a backup of its `config.json` and undo; models added by hand stay. Plugins can
  now add Settings sections of their own ([ADR 0041](docs/decisions/0041-plugin-settings-sections-and-paseo-config.md)).
- **Settings → Agents: create, rename and delete profiles, edit their SOUL.** Through Hermes' own CLI with fixed
  arguments; a delete names what goes and exports a backup first (restorable later), a rename takes bot labels
  along, the SOUL editor refuses a file changed meanwhile and shows the last save as a diff; every change has
  undo. The served profile and Ace's stay, Ace's SOUL is read-only here
  ([ADR 0042](docs/decisions/0042-agents-profile-lifecycle-and-soul.md)).
- The settings nav showed "Ace" after the bot was renamed; it follows the name again.
- Settings → Ace showed "Standard" for a model the served profile's list does not contain; it shows the model now.
- **The desktop DMG is signed with a Developer ID and notarized.** It opens with a double click, without the
  right-click → Open step. `release.yml` imports the certificate from `MACOS_DEVELOPER_ID_*` and notarizes with
  the App Store Connect key; without those secrets the build stays ad-hoc signed. The first signed version asks
  once more for microphone, camera, notification and Keychain access.
- **Store builds use the app id `io.mxgi.agentbox`** (repository variable `AGENTBOX_UI_APP_ID`): TestFlight
  and Google Play internal testing. The iOS workflow now reads the `AGENTBOX_UI_*` repository variables.
- **Store listings from the repository.** The manual workflow *Store listing* uploads texts, screenshots,
  graphics and App Review information from `store/` to App Store Connect and Google Play
  (`store/scripts/`, settings in `store/store.json`); screenshots now sit in `store/screenshots/<device>/<locale>/`.
- **Android release builds check the shared upload key** (SHA-256 fingerprint) before uploading, and a manual
  run uploads to Play internal testing too. App 0.17.4 (build 32).
- **iOS export compliance answered**: standard encryption, not offered in France, so App Store Connect needs no
  documents and the build declares `ITSAppUsesNonExemptEncryption = NO` (was YES, which made App Store Connect
  refuse uploads without approved documentation).

## 0.17.4 – 2026-12-21

**Backend changed.**

- **Ace puts finished cards on Done when only something optional is left.** A card whose task is verified done
  (thread, agent state, data sources) and whose agent only offers an optional follow-up ("only on your go", "nice
  to have") used to stay in Waiting: Ace asked about the optional step, and "Not needed, leave it" sent a message
  into the card, which reopened it. New built-in rule `optional-done`: Ace moves such a card to Done himself
  (autonomy Normal and Full; Cautious proposes the move) and asks about the optional step in the same run. The
  decline button is a move to Done, so the card stays in Done and nothing is sent to the agent; a decline that
  comes as a message to the agent is turned into that move. Accepting sends the instruction, and the card goes
  back to Doing as before. That question is not dropped or withdrawn because the card is Done (it is still
  withdrawn when you write in the card). A follow-up the goal needs is not optional: the card stays and Ace asks.
  New replay cases 11 and 12 cover both.

## 0.17.3 – 2026-12-21

**Backend changed.**

- **Update the box from Settings → About.** On a box installed by agentbox, About shows the box's agentbox version
  and, when a newer release is out, "Jetzt updaten". It runs `agentbox up` with that release on the box; the app
  reconnects once the services are back. Needs agentbox with the update procedures (agentbox 0.1.0-rc.7); an older box shows
  the command to run once instead.
- **Live dictation on the Mac falls back to Hermes again.** With Siri & Dictation off, the macOS WebView ends its
  recognizer at once and calls that `aborted`; the composer took that for the user's own stop, so the mic button
  flashed red and nothing happened. Any end without a word right after the start now hands over to Hermes' speech
  to text, and the app remembers that for every chat until it is restarted. When Hermes cannot transcribe a take,
  the toast names the reason before the take goes as a voice message.

## 0.17.2 – 2026-12-21

**Backend changed.**

- **Ace no longer pauses with `profile_mismatch` after the rename.** 0.17.0 moved the bot's profile directory
  (`<profile>-mat` → `<profile>-ace`) itself, so a running Hermes gateway did not serve the new profile and refused
  every run. The move now goes through `hermes profile rename` (unroutes the old name, re-keys its state, serves the
  new one), with the plain move only as a fallback for an older Hermes. Before a run the backend also checks that
  the gateway serves the bot's profile and otherwise asks it to rescan profiles (`rescan-profiles`), which also
  heals a box already moved by 0.17.0. The refusal text names the fix if that is not enough: `hermes gateway restart`.

## 0.17.1 – 2026-12-20

**Backend changed** (the event stream's hello names the backend's version and how it is installed).

- **Old posts and conversations follow the bot's current name.** Posts kept the name they were written under, so
  chats from before 0.17.0 still said Mat and a reply to one spoke to "Mat". The feed, his threads and replies now
  always use the name from Settings.
- **"Backend ist älter als die App".** When the app is newer than the backend it talks to (e.g. app 0.17.0, box
  still on 0.12.1), a hint stays at the bottom with both versions and the update command for that install
  (the agentbox installer on a box, `agentbox-ui update` in a checkout), with a copy button. A backend before
  this version names no version and counts as older. Demo: `/demo?backend=0.12.1`.

## 0.17.0 – 2026-12-20

**Backend changed.** New phone build (0.17.0, build 28). Most of this release comes from Julian's 13 pull requests
(#101, #114, #119 to #129).

- **Mat is now Ace.** The system bot is called Ace everywhere (app, onboarding, settings, docs). An existing box
  moves on its own at the first start: the bot's Hermes profile `<profile>-mat` becomes `<profile>-ace` with its
  memory, its skill `mat-basics` becomes `ace-basics`, SOUL.md and the default name follow (a name you chose stays).
- **Updates without GitHub by hand** ([ADR 0039](docs/decisions/0039-updating-a-self-hosted-backend.md)):
  `agentbox-ui update` brings a git checkout to the newest published release (fast-forward to its tag, `npm ci`,
  build, restart of the LaunchAgent / systemd user unit; refuses local changes, rolls back a failed build);
  `--check` only reports. A backend running from a checkout looks once a day and puts "Agentbox UI X.Y.Z is
  available" into the inbox (`AGENTBOX_UI_UPDATE_CHECK=off`). `server/scripts/update-schedule.mjs` prints a nightly
  LaunchAgent or systemd timer for unattended updates. New settings `AGENTBOX_UI_UPDATE_CHECK`,
  `AGENTBOX_UI_UPDATE_REPO`, `AGENTBOX_UI_UPDATE_PRERELEASE`.
- **Ace uses your MCP logins.** A data source that signs in with OAuth (Gmail, Slack, …) no longer fails in Ace's
  profile with "not signed in, log in through the Hermes CLI": his token files for a granted server are links to
  your profile's (`mcp-tokens/`), so he is signed in wherever you are, and a token refresh by either of you
  reaches both (one shared refresh lock). A login you make after the grant is picked up before his next run; the
  links go with the grant. Settings → Ace → Datenquellen marks an OAuth server you have not signed in yet
  ("Nicht angemeldet") with a link to Agentbox Setup's "Connect accounts", and Ace's prompt says so instead of
  asking for a CLI login.
- **Heute in the Inbox.** A Verlauf | Heute toggle on top of the Inbox. Heute shows the cards running in Doing with
  their agents, how many approvals and questions wait for you, today's posts of Ace folded to one row per routine
  with 👍/👎, Hermes Kanban counts (running, blocked, todo) with the running and blocked tasks by title, and every
  active cron job with its schedule, last status and next run. Read only, nothing new lands on the board
  (`GET /api/kanban/stats`, `/api/kanban/active`, `/api/kanban/routines`; the Hermes CLI is only asked while Heute
  is open).
- **Rate Ace's posts.** Every post of Ace gets 👍/👎, independent of yes/no/later: the rating teaches him like every
  other answer, and the chat post and the Heute row share it. A post left without answer or rating for 48 hours gets
  one "Seltener so etwas?" question, at most one such question a day. `GET /api/feedback` exports the ratings.
- **Write while Hermes works.** A message sent during a running turn joins that turn (Hermes' `session.steer`, read
  after the current step) instead of waiting until the turn ends; it is marked "gesendet · wird im laufenden Schritt
  gelesen". If the turn cannot take it, it waits in the queue as before; slash commands always wait.
  `AGENTBOX_UI_MID_TURN_INPUT=queue` keeps the old behaviour.
- **Paseo:** bridge notices ("Agent X finished its turn") show as compact event rows instead of a long user
  message. New plugin setting `quietLabels` keeps agents with matching labels (e.g. `origin=automation`) out of the
  inbox and push on done, failed and limit; permissions still come through. The settings no longer say "not
  installed" or "daemon not reachable" when the daemon runs under another user or connects a moment later.
- **Inbox:** `POST /api/inbox/dismiss` and the MCP tool `inbox_dismiss` remove old history entries; the app drops
  them live. The "Board tools for chats are ready" notice comes once per installed version, not after every
  gateway reconnect.
- **Ace:** asks about the same card at most once in 24 hours, however the question is worded; an agent's question
  with several options counts as a question again, so the daily budget no longer holds it back.
- **Hermes config.yaml** is read and written with the YAML core schema: `cwd: .` no longer turns into `.nan`.

## 0.16.2 – 2026-12-20

**Backend changed** (new `POST /api/transcribe`; an older backend still works, dictation without a device recognizer
then sends a voice message). New phone build (0.16.2, build 27).

- **The tab tour is back.** After the onboarding's last step a short tour runs on the real board, as designed in
  Doop (Onboarding · Tour 1–5, phone and desktop): the screen dims, one tab gets a glowing ring and a coach mark
  explains it: Board, Chat, Inbox, Skills & MCPs and Plugins (without plugins it points at Settings). Zurück /
  Weiter move between the tabs, ring and coach mark glide along; "Tour überspringen" on the first step, "Fertig" on
  the last; Esc and Android's back button skip it, taps outside do nothing. The first task ("Plan unser Wochenende
  in Lissabon") opens after the tour. "Überspringen" in the onboarding skips the tour too; an app closed during the
  tour shows it again on the next start. Settings → About → "Noch einmal ansehen" replays both. Demo:
  `/demo?tour=1`. Handoff: [design-changes/onboarding-tour.md](design-changes/onboarding-tour.md).
- **Live dictation without any system setting.** Where the device's own recognizer is missing, refused or switched
  off (Firefox; macOS with Siri & Dictation off, where the mic button only flashed red), Hermes' own speech to text
  takes over: the recording so far goes to the backend every 2.5 s and its text appears in the field while you
  speak; on stop the whole take is transcribed once more, then edit and send. A take Hermes cannot transcribe is
  sent as a voice message, never lost.

## 0.16.1 – 2026-12-20

**Backend only** (desktop app included: its built-in backend). The phone app stays at 0.16.0.

- **Board: no more empty "Neue Session" cards.** A chat another Hermes client opened and never wrote to (e.g.
  "new chat" in Hermes' own dashboard or desktop app, or a session whose create answer never reached the backend)
  showed up in New Task as an empty card with source desktop. Untitled sessions without a single message now stay
  off the board after 10 minutes, and leave it live when that time passes. Cards started on the board, Chat-tab
  sessions and titled sessions are kept. Subagents were never shown as cards (their rows have a parent session).

## 0.16.0 – 2026-12-20

**App only** (no backend change; works with the 0.13.0 backend). New phone build (0.16.0, build 26) with the native module `expo-speech-recognition`.

In short:
- **Live dictation in the composer:** the microphone now writes what you say into the message field while you
  speak, like the Claude apps; stop, edit, send. It uses the system's own recognizer (Siri & Dictation on iOS,
  Google on Android, the Web Speech API in Chrome, Edge, Safari and the macOS app) in the device language and
  continues text already in the field. Where none works (Firefox, a recognizer that refuses or is offline) the
  microphone records a voice message for Hermes as before.

## 0.15.0 – 2026-12-19

**App only** (no backend change; works with the 0.13.0 backend). New phone build (0.15.0, build 25).

In short:
- **New onboarding, "Final 2":** six steps on one moving stage, exactly as designed in Doop: kinetic type ("Dein
  Assistent. Denkt mit."), fanning cards, Ace as a 900-particle sphere that speaks with karaoke captions, splits
  into three helpers and forms a check, labels flying into place, stacked notifications and the Lisbon trip card
  with opening slats; particles, glow and the button's shimmer never stop. Each step plays its intro and waits;
  the button plays the frame's transition to the next. Ace's autonomy (Vorsichtig, Normal, Voll) is picked on the
  stage itself; "Ace einschalten" saves it, "Ohne Ace weiter" switches Ace off. "Fortfahren" on the notifications
  step asks for the permission, "Aufgabe starten" opens *Neuer Chat* with "Plan unser Wochenende in Lissabon".
  Respects reduced motion (still frames, instant steps).

### Details
- Doop canvas ALAjzhpB8M, frames "Onboarding · Handy" (wvD4tuRLdE) and "Onboarding · Desktop" (0yU9cRErkI);
  handoff in `design-changes/onboarding-final-2.md`, the frame saved verbatim next to it.
- `components/onboarding/scene.ts` is the frame's drawing code with two clocks (timeline and wall time) and the
  step logic; web and desktop run it in the page (shadow root, no inline script for the desktop CSP), iOS and
  Android in a WebView from `scene-doc.ts` (generated by `npm --prefix app run onboarding:scene`, Geist embedded,
  works offline; `test/onboarding-scene.test.ts` fails when it is stale).
- Replaces the eleven-step onboarding of 0.14 (`parts.tsx`, `stages.tsx` removed). Steps that are gone: connected,
  tour, project with labels (nothing is created any more), add-ons, second device; the push categories are saved
  with their current values.

## 0.14.1 – 2026-12-19

**App only** (no backend change; works with the 0.13.0 backend).

In short:
- **Onboarding with more life:** the right half of every step is now an animated scene in the style of the Doop
  frames: a dark stage with grid, drifting glow and glass cards; Ace as a glowing orb with orbit rings and floating
  status chips, a beam from this device to the box, the path from your message to the agents, Ace typing its hello,
  a live preview of how Ace reaches out at the chosen autonomy, a clickable app window for the tour, the new board
  whose cards fade with their labels, add-ons linked to Ace by running beams, notifications sliding in onto a dock
  badge, and confetti at the end. Respects reduced motion.

## 0.14.0 – 2026-12-19

**App only** (no backend change; works with the 0.13.0 backend).

In short:
- **First-start onboarding:** after the first connection, eleven steps on phone, web and desktop introduce
  Agentbox for everyone, not only developers: what it does, Ace and how independent it may be, the tabs, a first
  project with labels, add-ons, notifications, the second device and a first task. Every choice is saved for real
  (Ace on or off and its autonomy, the project and its labels, plugins switched on, push categories and the system
  permission); the first task opens *Neuer Chat* with its text. Skip at any time; Settings → About shows it again.

### Details
- Designed in Doop (`feature/agentbox-ui-onboarding`), handoff in `design-changes/agentbox-ui-onboarding.md`.
- `app/onboarding.tsx`, `components/onboarding/parts.tsx`, `lib/onboarding.ts` (flag `hk_onboarded`); new Tailwind
  colours `onb.stage` and `onb.glow`. Demo: `/demo?onboarding=1`.
- UI test `e2e/onboarding.spec.ts` (all steps on phone and desktop, Ace off skips its autonomy step, skip).

## 0.13.0 – 2026-12-19

**Backend changed** (deploy the backend). Hermes with Projects (v0.23 or later) for projects; without it the board
stays one list.

In short:
- **Projects:** a switcher at the top left swaps the board. Each project is a Hermes Project of your main
  assistant, with its own folder where its chats run. All projects share the assistant's SOUL and memory.
- **Labels:** one per card, per project, with a color. Filter the board by labels, pick one in *Neuer Chat*,
  change it in the thread header.
- **Bots on labels:** a label can name another Hermes profile. Your assistant reads such a card first and then
  hands it to that bot with `delegate_task`, with the context it needs. The backend installs and wires the
  `agentbox-labels` delegation plugin for that.
- **Desktop app in every release:** the release workflow builds the macOS DMG (Apple silicon, ad-hoc signed) and
  attaches it next to the tarball.

Thanks to Julian Pomper for the first take on labels (PR 26).

### Details
- ADR 0038. New API: `GET|POST /api/projects`, `PATCH|DELETE /api/projects/:id`, `POST /api/labels`,
  `PATCH|DELETE /api/labels/:id`, `PUT /api/sessions/:id/label`, `GET /api/sessions?project=`, SSE `places`. Cards
  carry `project` and `label`. New chats in a project start with `cwd` = the project folder.
- Settings → Projekte & Labels: projects (new, rename, archive) and labels (name, color, bot, delete).
- The release tarball includes `server/hermes-plugin/`.
- Demo: `/demo?places=1`.

## 0.12.1 – 2026-12-18

**Backend changed** (deploy the backend). Phone app 0.12.1 (build 21).

In short:
- **Questions always get through.** Only proposals and releases count against "Vorschläge pro Tag". A question,
  approval or failure is never blocked by the budget. A proposal over the budget is **held back, not dropped**,
  and shown the next day (or now, from Settings).
- **Ace's own rules are checked.** A rule he learns that contradicts a built-in rule, or that is about a single
  card, flag or ticket, is rejected and listed. Learned rules show where they came from and can be removed with
  one click.
- **Your words, verbatim.** When Ace passes your instruction to an agent, he quotes you. An approval you never
  gave is never added (enforced in code).
- **Ace administers Agentbox UI too:** its settings and plugins, and the skills of your profile. Every change has
  before → after and Rückgängig.
- **Ground rules in your language** (German or English) in Settings → Ace.
- **Dry runs have no tools at all.**

### Daily budget (ADR 0037 addendum)
- `budgetPerDay` counts posts with `propose` and `release` only. `ask` (questions, approvals, failures, limits)
  never counts and is never refused for the budget. Quiet hours still mute only the push.
- A proposal over the budget becomes a held-back post (log: "Zurückgehalten"). Held-back posts are posted, oldest
  first, as soon as the budget allows: on the next day, or right away when the user raises the budget. Before
  that, Ace checks again whether each one is still needed (the card resolved, a mute rule, more than 7 days old).
  Settings → Ace → "Heute" lists them with **Jetzt zeigen** and **Verwerfen**. A post that comes late says so
  ("Wegen des Tagesbudgets zurückgehalten seit …").
- Your budget value is not changed.

### Learned rules
- Before a rule from a run's `learn` is kept, it goes through two checks against the built-in rules. First
  heuristics: holding back, waiting or re-asking after the user's explicit instruction, demanding proof, always
  posting status, or writing externally. A single card, flag, ticket or job also fails. Then a model check in a
  session without tools. Rejected rules are logged ("Regel abgelehnt") and listed under **"Abgelehnte Regeln"**.
- Kept rules carry their origin ("von Ace gelernt, aus „…“"). The trash button removes one rule with one click
  (`DELETE /api/system-bot/rules/:id`).
- Once on start: rules Ace learned before 0.12.1 go through the heuristics. Rules that fail are removed and
  listed. Your own rules are never checked.

### Relaying the user's words
- New built-in rule **"Worte des Nutzers wörtlich weitergeben"** (now 8 ground rules).
- A post button that sends a message to an agent and claims an approval the user never gave is replaced by the
  user's own words, quoted (log: `relayFixed`). The backend refuses such a message from Ace's token with a
  message that tells him to quote. With autonomy "Normal", a relay must contain the user's words verbatim.
- The replay harness checks it: case 6 now fails on an invented approval and on a paraphrase.

### Agentbox UI administration
- New tools for Ace only: `agentbox_settings` (Agentbox UI settings; his own settings stay locked),
  `agentbox_plugin` (list, on/off, settings; never secrets, never consent), `agentbox_skill` (the served
  profile's skills: list, read, on/off, edit, delete). A deleted skill is kept as a backup in
  `<data dir>/system-bot-backups/`, so undo restores it.
- Same model as the Hermes tools: logged in "Was Ace getan hat" with before → after and Rückgängig, gated by
  autonomy ("Normal": on your word or a button).

### Other
- `scripts/ace-replay.mjs` and the rule check create their sessions with `toolsets: []`: no board tools, no MCP
  servers, nothing. A tool call in a replay fails the case.
- Two new replay cases: a question when the budget is used up (an external send, a feature-flag decision).

## 0.12.0 – 2026-12-18

**Backend changed** (deploy the backend). Phone app 0.12.0 (build 20).

In short:
- **Ace is an assistant, not a status feed.** He posts only when you must decide or act, with 1–3 buttons that
  do the thing. Status and FYI are never a post, enforced in code.
- **Built-in ground rules** for every setup (post policy, "the user is root", local Hermes administration,
  read-only data sources). They are restored on every start and shown locked in Settings → Ace.
- **Ace can fix local Hermes problems** (cron jobs, config, plugins, MCP entries), logged with before → after and undo.
- **Datenquellen:** exclude or allow single tools, a "server is read-only" switch, and "Empfohlen" in one step.

### Posts (ADR 0037)
- A post is short context plus up to 3 action buttons (start a card, tell the agent, create, move, archive,
  snooze, pause or change a cron job), then **Eigene Antwort**, **Später** (asks again in 3 h) and **Nein**
  (drops it; similar events stay silent from then on).
- **No more cut-off posts:** the full text is stored (the 500-character cut is gone). Long posts are collapsed
  with "Mehr anzeigen" and show their background when expanded.
- **Freshness:** before posting about a card, Ace checks whether you already answered, the agent goes on or the
  card is done. An open post **withdraws itself** when that happens later. It is archived and logged, and
  "Wiederherstellen" brings it back.
- Digests and reports become one post with at most 3 proposals, after checking what is already in progress.
- "So etwas brauchst du mir nicht melden" in a reply becomes a mute rule; it shows in "Deine Regeln" as "stumm".

### Built-in rules
- Seven rules in code (`server/src/ace-policy.mjs`), in a managed block of Ace's SOUL.md and in the bundled skill
  `ace-basics`. All three are re-asserted on every backend start and before every run. The skill can no longer
  be switched off or deleted (409).
- Settings → Ace: **"Grundregeln (eingebaut)"** (locked), then **"Deine Regeln"** (editable).
- **Migration:** six known stopgap rules that the built-in rules now cover are removed from the user rules once
  (exact text match); all other rules stay.

### Authority and Hermes administration
- An explicit approval or instruction from you counts: Ace relays it to the agent or does it, and never asks
  for proof. With autonomy "Normal" this holds in a conversation with you and when he relays your words from
  the card.
- New `hermes_*` tools for Ace only: cron jobs (list, pause, resume, change delivery or schedule, remove),
  config, plugins, MCP server entries. The backend runs the Hermes CLI (fixed arguments, no shell); every change
  is in "Was Ace getan hat" with before → after and Rückgängig. Credentials and Ace's own guardrails are locked.
  "Normal": only on your word or a button; "Vorsichtig": never; "Voll": also on his own for clearly broken
  things. External writes stay off.

### Datenquellen
- Per tool: **Ausschließen** and **Trotzdem erlauben (lesend)** (with a warning). Per server: **Server ist
  read-only konfiguriert – alle Tools erlauben**. Secrets and destructive tools are never allowed.
- The list is grouped (Deine Ausnahmen, Freigegeben, Lesend, Ausgeschlossen), searchable, with "Alle lesenden
  auswählen"; **Empfohlen** grants every known server's read tools after showing the counts.
- Granted servers whose tools are not all annotated read-only get `trust: full` (the `tools.include` list
  stays the boundary). Otherwise Hermes would gate them behind approvals that Ace's sessions decline.
  Grants from before 0.12 are migrated on start.

### Tools
- `scripts/ace-replay.mjs`: replays generic situations against the real model in Ace's profile, dry-run
  (no tools, hidden sessions deleted afterwards). The fixtures are in `server/test/fixtures/ace-replay.json`.

## 0.11.2 – 2026-12-18

**Backend changed** (deploy the backend). Phone app 0.11.2 (build 19).

In short:
- **Ace works on a real Hermes gateway.** Since 0.11.0 every run failed with `permission_denied`; now his runs,
  conversations and reviews reach his profile.
- **When Hermes refuses his runs, Ace says why and pauses** instead of trying on every event.
- **Datenquellen:** every source shows its tools, also while it is off.

### Ace's runs (ADR 0036)
- **Root cause:** the backend's gateway socket is bound to the served profile; Hermes routes a request to
  another profile only when it names it (`profile`). `session.create` did, the calls after it
  (`prompt.submit`, `session.resume`, approvals, clarify, `/refine`) did not, so Hermes refused them with
  `permission_denied`. Every call about a session of Ace's profile now names it, also after a restart.
- **Readable refusals:** the log says "Hermes hat den Lauf abgelehnt (permission_denied): …" instead of the
  raw code.
- **Pause:** after 3 refusals in a row his runs pause (15 min, doubling up to 6 h), with a note in
  Settings → Ace and one inbox entry. Events stay queued. A change to his settings, model, profile or data
  sources starts him again at once.
- Tests: the fake gateway enforces the profile binding like Hermes (the 0.11.1 client fails against it).

### Datenquellen
- Every row has *Tools ansehen*: the read tools it grants or would grant, and the ones that never are, with the
  reason; from Hermes' cache, with a reload. *Nur lesen* opens the same list with checkboxes and
  *Freigeben (n Tools)*.
- A server that marks every tool as writing says so: "Server markiert alle Tools als schreibend".

### Smaller fixes
- **Paseo plugin:** never sets up a bot profile (its skill `paseo-orchestration` went into Ace's profile too);
  what it put there is removed.
- **USER.md:** a migrated profile starts with an empty `USER.md` (it is entirely yours). A profile migrated by
  0.11.1 loses what was left once (backup `backup-0.11.1/USER.md.leftover`); nothing changes if it is empty.

## 0.11.1 – 2026-12-18

**Backend changed** (deploy the backend; the update migrates Ace's profile on start). Phone app 0.11.1
(build 18).

In short:
- **Ace may read your data sources, read-only:** *Settings → Ace → Datenquellen* lists the MCP servers of
  your profile; off by default, *Nur lesen* grants only their read tools after you confirm the list.
- **Ace has his own memory and skills:** your memory and skills are no longer in his profile, and your skills
  no longer show as "created by Ace".
- **"Modell von Ace" now writes his profile**, and a change in the profile shows in Settings.

### Ace's profile: least privilege, his own memory, his model (ADR 0035)
- **Data sources (Datenquellen):** every MCP server of the served profile except `agentbox-ui` is off in Ace's
  profile unless you grant it. A grant is read-only: `tools.include` with the read tools you confirmed and
  `trust: untrusted`, copied fresh from your profile's entry (your own tool filter still applies). Read tools
  come from MCP annotations (`readOnlyHint`, `destructiveHint`) or a conservative name rule. Tools that touch
  secrets, write or run code are never offered; each shows why. Tool lists come from Hermes' schema cache, or
  *Tools laden* lists them once. There is no "full" level.
- **On every backend start** Ace's `config.yaml` is reduced to the grants (a server on without a grant goes
  off, include lists are cut to the grant). Nothing is ever switched on, and the log names each change.
- **Hermes toolsets off in Ace's profile:** terminal, file, browser, computer use, code execution, delegation,
  cron, web/search, image/video/TTS, connections, kanban, Discord/Feishu. He keeps memory, skills,
  session search, todo, clarify, vision and his MCP servers. `approvals.mode: manual`.
- **His prompt names the granted sources** (or says none are granted).
- **Fresh memory and skills:** a new Ace profile is still cloned (model, credentials) and then reset: empty
  `MEMORY.md` and `USER.md`, none of your skills (only `hermes-agent` and the bundled `ace-basics`), a reset
  `skills/.usage.json`, no curator ledger, `.no-bundled-skills`.
- **Migration — once, on backend start, for a profile made by 0.11.0:** backup of `memories/`,
  `skills/.usage.json` and the curator ledger to `<profile>/backup-0.11.1/` and of `config.yaml` to
  `config.yaml.pre-0.11.1`. Memory entries identical to your profile's are removed; your skills move to the
  backup; skills Ace created and inherited skills he patched stay; records that came with the clone never
  count as "created". A profile whose servers were switched off by hand stays off. Settings → Ace shows a
  dismissible note.
- **Skill badges:** *angelegt* (by Ace), *geerbt, angepasst*, *mitgeliefert* (`ace-basics`).
- **Model:** *Modell von Ace* writes `model.default` / `model.provider` into his profile (a provider change
  drops `base_url` / `api_mode`; *Standard* copies your profile's model) and reads it back from there. The
  per-run model is only used in the fallback mode.
- **Skills & MCPs** no longer lists or syncs into Ace's profile.
- **API:** `GET /api/system-bot/sources`, `POST /api/system-bot/sources/:name/tools`,
  `PUT /api/system-bot/sources/:name` (`{ level: "off" | "read", tools }`),
  `DELETE /api/system-bot/migration-note`; `GET /api/settings` reports Ace's model from his profile.

## 0.11.0 – 2026-12-17

**Backend changed** (deploy the backend and update the apps; Ace needs the new backend). Phone app 0.11.0
(build 17).

In short:
- **Ace, the system bot:** watches board, chats, agents and inbox, acts within his autonomy (with undo) or
  asks; reply to his posts to talk to him; he learns from your feedback. Off by default (*Settings → Ace*).
- **Paseo is a bundled plugin, off by default:** switch it on in *Settings → Plugins → Paseo* after the
  update; it can set up Hermes for Paseo by itself.
- **Phone bottom bar with a Plugins tab:** Board, Chat, Inbox, Skills & MCPs and one *Plugins* tab with
  every plugin tab in a sheet.
- **Performance:** tab switches are about 3–4× faster; hidden tabs no longer re-render.

### Paseo is now a bundled plugin, off by default (ADR 0033)
- **Migration — Paseo support is off after the update**, on every backend, also where it was used. Switch it
  on in Settings → Plugins → Paseo (or `PUT /api/plugins/paseo` with `{ "enabled": true, "consent":
  ["host.agents", "host.limits", "host.library", "host.hermes"] }`); no restart. The former environment
  variables (`PASEO_DAEMON_URL`, `PASEO_MCP_*`, `AGENTBOX_UI_PASEO_SOURCE`, `AGENTBOX_UI_PASEO_RESPOND`,
  `AGENTBOX_UI_ACCOUNTS_CMD`, `PASEO_HOME`, `PASEO_OPS_FILE`) still work as the defaults of the plugin's
  settings. `AGENTBOX_UI_PASEO=off` keeps it off whatever the switch says.
- **Off:** no Paseo connection, no Paseo package loaded (`@getpaseo/client` is an optional dependency now),
  `/api/paseo/*` answers 404, and the app shows nothing of Paseo (chips, agent pane, inbox filter, push switch,
  Skills & MCPs targets). Hermes' own subagents and terminal runs are shown as before.
- **On:** everything as before, plus the **Hermes setup**: every chosen profile gets `mcp_servers.paseo`, the
  hermes-paseo-bridge with `allow_gateway_injection` and the skill `paseo-orchestration`, so Hermes hands
  coding work to Paseo agents by itself. `config.yaml.bak` before the first change; entries you set up by
  hand are kept as yours; switching off removes only what the plugin added. The plugin's settings page shows
  each building block (daemon, paseo-mcp, paseo-multi-account, per profile MCP entry, bridge, skill) with
  *Set up* where it can.
- **API (generic):** cards carry `agents` / `agentNote` (was `paseo` / `paseoNote`), thread rows role
  `agent`, inbox entries `source: 'agent'` with `provider` / `providerLabel` and kinds `agent-*` (stored
  `paseo-*` entries migrate on load), push setting `agents` (was `paseo`, migrates), routes
  `/api/sessions/:id/agents`, `/api/agents`, `/api/agents/:id/timeline`, `/api/agents/:id/permissions/:rid`.
  The `/api/paseo/*` paths stay as aliases while the plugin is on. App builds before this one show no agent
  chips until updated.
- **Plugins:** bundled plugins may have a privileged host part (`host`, capabilities `host.agents`,
  `host.limits`, `host.library`, `host.hermes`, `consentNote`) and a status list with fix buttons (`checks`,
  `POST /api/plugins/:id/checks/:check/:action`). Installed plugins cannot have either; their sandbox is
  unchanged.

### The system bot "Ace" (ADR 0032)
- **Ace watches everything and speaks up only when needed:** one event bus for the board, chats, agents of
  agent sources (with the Paseo plugin on), the inbox (cron, webhooks, `notify`, plugins, expired snoozes) and cards left lying. He decides
  per bundle of events: stay silent, do something and report it, or ask. Off by default (*Settings → Ace*).
- **Acts himself with undo:** within his autonomy (*Cautious*, *Normal* by default, *Full*) he moves,
  archives, snoozes and drafts through the board tools with his own token; never deleting, devices,
  plugins, files, push or settings. Every action is logged with undo; low confidence turns it into a
  question.
- **Chat-tab posts** under his name with Undo, or the proposal / Keep / Later; a reply continues as a chat.
  Daily budget, pause per card, no repeats, quiet hours; push category *Ace in the Chat tab*.
- **His own learning Hermes profile** (`<profile>-ace`, own SOUL, memory and skills); rules learned from
  your feedback are editable in Settings, with his memory, action log and run log.
- New state: `data/settings.json`, `data/system-bot.json`, `data/system-bot-token`. New routes:
  `/api/settings`, `/api/system-bot`, `/api/system-bot/rules`, `/api/system-bot/actions/:id/undo`,
  `/api/system-bot/posts/:id/:choice`.
- A default model for new chats (*Settings → Ace → Model for new chats*).

### Talking to Ace, Ace improving himself (ADR 0034)
- **A reply to Ace's post is a conversation with Ace:** a session in his profile with the post, event,
  card, decision and actions as context; he answers under his name in the thread and can act (same
  autonomy, action log, undo). Follow-ups stay in the same session. *Als normalen Chat fortsetzen* hands
  it over to a normal chat (not the default).
- **Self-improvement through Hermes' background review:** memory and skill review switched on in
  `<profile>-ace/config.yaml` only (idempotent), plus an explicit `/refine` after every conversation turn
  and feedback run. Log entries *conversation* and *review*.
- **Settings → Ace:** *Skills von Ace* (read, switch off, remove) and *Gedächtnis* (read, remove entries).
  New routes `/api/system-bot/skills/:name`, `/api/system-bot/memory/:id`; `system-bot.json` also keeps
  the conversations.

### Performance (app only)
- **Tab switches are instant again** (Android release APK, demo with 200 chats and 300 inbox entries:
  Inbox 195 → ~55 ms, Chat 191 → ~70 ms; web phone at 4× CPU throttling: Inbox 198 → 48 ms). A hidden tab
  now pauses in React's `<Activity>` instead of re-rendering on every switch and store update (4 000–17 000
  components per switch before, 100–220 now); tab roots and board rows are memoized; refetched data keeps
  unchanged objects; the React Compiler is on.
- Board: the phone's column pager keeps only the neighbouring columns composed (no UI-thread stalls when
  the board is shown again); the desktop board keeps fewer off-screen cards (151 → 87 ms back to the board
  at 4× CPU).
- Chat, Inbox and Skills & MCPs are pre-rendered in the background, so their first visit is faster too.
- Measuring: `/demo?perf=1`, `app/scripts/measure-tabs.mjs` (web), `app/scripts/measure-tabs-android.mjs`;
  rules in [docs/performance.md](docs/performance.md).

### App (phone and tablet layout of the app and the web app)

- **Bottom bar with a Plugins tab:** the bar always shows Board, Chat, Inbox and Skills & MCPs, then one
  *Plugins* tab once any plugin brings a tab (also for a single one, so the bar keeps its shape). It opens a
  bottom sheet with every plugin tab (the plugin's name under rows of a plugin with several tabs) and
  *Manage plugins*; picking one opens it and closes the sheet. While a plugin tab is open, *Plugins* is the
  selected tab (also after a jump from the inbox or a link). The desktop header, ⌘ shortcuts and command
  palette are unchanged.
- The bottom sheet is now a shared component (`components/ui/bottom-sheet.tsx`, with `SheetTitle` and
  `SheetItem`); its backdrop uses the new `scrim` colour token.

## 0.10.0 – 2026-12-16

**Backend changed** (deploy the backend). Agentbox UI now writes `mcp_servers.agentbox-ui` into the
`config.yaml` of every Hermes profile and `agentbox-ui-mcp.json` into its own `HERMES_HOME`; new state
`data/mcp-token`.

### Board tools for chats (ADR 0031)
- **Every Hermes chat can manage the board:** a built-in MCP server (`agentbox-ui mcp`) with 13 tools: list
  and search cards, read threads, create and start cards (or only create a draft), write into a thread, stop a
  turn, move cards between columns, archive and restore, snooze, the Chat tab, a card's agents and their
  timelines, the inbox.
- **Mandatory and self-healing:** in the Hermes home and every profile, also profiles created later; a
  missing, switched-off or changed entry is put back. Hermes is asked to reload its MCP servers (or the inbox
  says how, when Hermes wants a confirmation). Claude Code and Codex are left alone.
- **Locked in Skills & MCPs:** shown as *Built in*; no switch, edit, sync or remove (the API refuses too).
- **Own scoped token** (loopback only, board actions only, text only, never deleting); each profile reaches
  only its own board.

## App 0.10.3 (build 16)

- **Android:** in the Chat tab the composer stayed under the keyboard, in a chat it sat a navigation bar's
  height too high. Every phone screen with a text field (chat, Chat tab, New chat, pairing) now keeps the
  field right above the keyboard; opening the keyboard scrolls the chat to the newest message. App only: needs
  a new app build, nothing on the backend.

## 0.9.3 – 2026-12-15

**Backend changed** (deploy the backend). Nothing to change in Hermes. New state in
`data/plugins/chats.json` (the chats plugins opened) and `hosts` in `data/plugins/config.json`; older backends
ignore both.

### Plane plugin (ADR 0029, ADR 0030)
- **Plane on a board:** the bundled *Plane* plugin shows your work items (Plane Cloud or any self-hosted Plane)
  in four columns from Plane's state groups (Backlog, Todo, In Progress, Done; cancelled left out), with key,
  priority, due date, labels and assignees. Filters: projects, only assigned to me (default), state groups,
  cycle. Off until you switch it on in Settings → Plugins.
- **Connects with a personal API token** (instance URL, workspace slug, token; no app to register). The token is
  checked right after saving: *Connected as … · workspace …* or a clear error; the setup hint names the two
  steps in Plane.
- **Detail:** properties as pickers (state, priority, assignees, labels) written to Plane at once, the
  description as plain text (Plane's HTML is untrusted), comments with a composer (posted under your name),
  activity, *Open in Plane*. Cancel and delete only with *Allow cancelling and deleting*, as confirmed external
  actions.
- **Mit Hermes bearbeiten:** one prefilled draft chat per work item (the item marked as untrusted, optional extra
  instructions); the card keeps the link. Starting it moves the item to In Progress with a comment, every
  finished answer leaves one summary comment (Hermes' model, no tools; never twice), Done in Agentbox UI sets the
  done state. Each switchable; every automatic write leaves an inbox entry.
- **Sync** every minute, only what changed since the last sync; a field changed in Plane meanwhile keeps Plane's
  value (and says so). Stays under Plane's rate limit and waits on 429.
- **Plugin host:** `net:setting:<key>`: a plugin reaches the server entered in a URL setting; the consent names
  that host, another host needs consent again and clears secrets bound to it (`forHost`). Plain http only to
  localhost with `AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST=on`. `hermes.chat.events`: a plugin hears when the chats
  it opened start, finish an answer, change column, are archived or discarded (`chatChanged`).
- **Plugin views:** cards with `ref` and `people`; detail sections `properties` (pickers), `comments`
  (thread + composer), `links`; `feedback` may be `optional`. Settings shows a running plugin's status message
  (e.g. the connected account).
- Fixed: text typed into a plugin's feedback field or comment box was wiped when another action of the item
  finished. At 1024 px with two or more plugins their header tabs show only icons, so *New chat* stays in the
  window.

## 0.9.2 – 2026-12-14

**Backend changed** (deploy the backend). New state in `data/board.json` (`archived`); older backends ignore it.

### Archive on the board (ADR 0028)
- **Archive a card** like a Chat-tab entry: *Archive* on hover on the desktop, right click → *Archive*, the
  archive button in the thread's header, or a long press on a phone (the sheet now offers *Snooze until …* and
  *Archive*). The card leaves the board; the Hermes session stays as it is. Drafts are deleted, not archived.
- **Archive all of Done:** *Archive all N* in Done's header (on a phone at the top of the Done tab), one call for
  every card shown there, no confirmation: the toast "N archived" has *Undo*.
- **Filter *Archived (N)*** in the board's toolbar (phone: header) shows archived cards dimmed at the end of their
  column with *Restore*. Per device, off by default.
- **Back** on new activity (a new reply once Hermes is done, an approval, a question, an agent's permission). Inbox
  entries, pushes and search still open an archived card's chat. Archiving a snoozed card ends the snooze,
  snoozing an archived card restores it.
- API: `PUT` / `DELETE /api/sessions/:id/archive`, `POST /api/board/archive { ids }`, `POST /api/board/restore
  { ids }`, `GET /api/board/archive`; archived cards are left out of `GET /api/sessions` (which carries
  `archivedCount`), cards carry `archivedAt`, SSE `board-archive { count }`. The archive of board and Chat tab is one
  store (`server/src/archive.mjs`).
- Fixed: a quick second click on *Archive* / *Restore* in a thread's header (Chat tab too) could archive again
  when a refresh from before the first click answered late.

## App 0.10.2 (build 15)

- Archive on the board (see 0.9.2).
- Plane plugin views: card keys and people, properties, comments, links (see 0.9.2).

## 0.9.1 – 2026-12-14

**Backend changed** (deploy the backend). Nothing to change in Hermes. New state in `data/quick-chat.json`
(`snoozed`, `returned`); older backends ignore it.

### Snooze in the Chat tab (ADR 0027)
- **Snooze a message and its thread** like a card on the board, with the same picks (*Later today*,
  *Tomorrow* 09:00, *Later this week*, *Next week*, a date and time of your own): *Snooze* next to *Archive* on
  hover on the desktop, *Snooze until …* in the long-press sheet on a phone, or the clock in the thread's header.
- **Out of the feed** until then; the filter *Snoozed (N)* next to *Archived (N)* shows them with their time,
  *Unsnooze* and *Reschedule*. Per device, off by default.
- **Back** at its time (also right after a restart) or earlier on new activity, at the feed's newest end and
  marked *Back* until opened, with an inbox entry and a push that open the thread in the Chat tab (never the board).
- **Archive and snooze:** snoozing an archived entry restores it; archiving a snoozed entry ends the snooze.
- API: `PUT /api/quick/:id/snooze { until }`, `DELETE`; `PUT /api/sessions/:id/snooze` no longer refuses
  Chat-tab sessions (409); feed entries carry `snoozedUntil` / `returnedAt`. One snooze timer for board and feed.

## App 0.10.1 (build 14)

- Snooze in the Chat tab (see 0.9.1).

## 0.9.0 – 2026-12-14

**Hermes UI is now Agentbox UI.** Only the name changes; nothing to change in Hermes, in `.env` or on paired
devices. Install the desktop app as *Agentbox UI.app* and delete the old *Hermes UI.app* (same bundle id,
so pairing and settings stay). Phone app 0.10.0 (build 13).

- **Name everywhere:** desktop app and window, the app's name on iOS, Android and the home screen, the PWA
  manifest and page title, all texts (de + en), notifications, docs, the landing page, privacy and support
  pages, store texts.
- **Repository and Pages:** `MaxGierlachowski/agentbox-ui`; the hosted web app moves to
  <https://maxgierlachowski.github.io/agentbox-ui/app/> (GitHub Pages does not redirect the old path). The
  app opens pairing links below `/agentbox-ui/`.
- **CLI:** `agentbox-ui` (`node bin/agentbox-ui.mjs serve|pair|status|notify`); `bin/hermes-ui.mjs` and the
  `hermes-ui` command stay as aliases.
- **Environment:** the variables are called `AGENTBOX_UI_*`; every `HERMES_UI_*` name keeps working as a
  fallback (`server/src/env.mjs`). New `.env` files get `AGENTBOX_UI_TOKEN`.
- **Release assets:** `agentbox-ui-X.Y.Z.tgz` (unpacks to `agentbox-ui/`), `agentbox-ui-web-X.Y.Z.zip`,
  `Agentbox-UI-vX.Y.Z-aarch64.dmg`; APKs/AAB `agentbox-ui-<version>-<build>…`.
- **Kept:** bundle ids, URL scheme, storage keys, LaunchAgent label, agentbox paths:
  [docs/legacy-identifiers.md](docs/legacy-identifiers.md).

## 0.8.0 – 2026-12-14

**Backend changed** (deploy the backend). Nothing to change in Hermes. New state in `data/board.json`
(`snoozed`, `returned`) and `data/quick-chat.json` (`archived`); older backends ignore it.

### Snooze on the board (ADR 0026)
- **Snooze a card** like a mail in Gmail: right click → *Snooze until …*, the clock in the thread header, or a
  long press on a phone. *Later today*, *Tomorrow* 09:00, *Later this week*, *Next week* (Monday 09:00) or a
  date and time of your own (a small calendar on the desktop and the web, the platform's picker on phones).
  Drafts too.
- **Off the board** until then; the filter *Snoozed (N)* (board toolbar; phone header) shows them with their
  time and *Unsnooze*. Remembered per device, off by default.
- **Back** at its time (a timer in the backend, also right after a restart) with an inbox entry and a push,
  marked *Back* on top of its column until opened; **earlier** on new activity: a reply once Hermes is done,
  an approval, a question, an agent's permission.
- API: `PUT /api/sessions/:id/snooze { until }`, `DELETE`; cards carry `snoozedUntil` / `returnedAt`; inbox
  kind `snooze`.

### Chat tab: archive
- **Archive an entry** (message and thread): on hover on the desktop, long press on a phone, or the button in
  the thread's header; *Undo* in the toast. The session stays in Hermes.
- The filter *Archived (N)* shows archived entries dimmed with *Restore*; per device, off by default. New
  activity in the thread brings an entry back.
- API: `PUT /api/quick/:id/archive`, `DELETE`; feed entries carry `archivedAt`.

### Files of any type in chats
- **Attach PDFs, Office documents, text, CSV, archives …** to a new chat, a message in a chat, the Chat
  tab and a New Task draft, not only images: up to 25 MB per file, 10 per message (a larger file is
  refused with a toast naming it). The desktop's paperclip opens a file dialog for any file (images among
  them still become thumbnails); paste and drag & drop take every file now, not only images. Phones:
  the paperclip offers *Photo or image* or *File* (the system document picker, `expo-document-picker`).
- **Composer:** a chip per file (type icon, name, size, remove) next to the image thumbnails.
- **Hermes reads them:** the backend stores each file under its own name in its media directory
  (`<HERMES_UI_DATA_DIR>/media/<chat>/files/…`) and adds Hermes' own document note to the message
  (`[The user sent a document: 'x.pdf'. It is saved at: /path. …]`, as its Slack or Telegram gateway
  writes it), so the agent opens the file with its tools. Images keep Hermes' image upload.
- **Thread:** the sent file is a file card that opens the preview (PDF, text, CSV …) and the download;
  the note itself is not shown. Notes with spaces in the path (the desktop app's "Application Support")
  are recognised too.
- `OutgoingMessage.files` (optional; older clients send none). Request bodies up to 200 MB.
- Screenshots: [docs/images/file-attachments](docs/images/file-attachments/).

## App 0.9.0 (build 12) – 2026-12-14

Phone app (Android/iOS) build from `main` after Hermes UI 0.8.0:
- **Snooze** on the board (long press on a card, the clock in a chat's header) with the platform's own date
  and time picker (`@react-native-community/datetimepicker`, new native module: needs this build); the filter
  *Snoozed* in the header.
- **Archive** in the Chat tab (long press on an entry, the button in the thread's header), the filter
  *Archived*, *Restore* on archived entries.
- **Files in chats:** attach any file (PDF, documents, text, archives …) through *Attach → File*
  (new native module `expo-document-picker`, so a new build is needed); chips in the composer, file cards
  with preview in the thread.
- Needs backend 0.8.0 or later for snooze, archive and sending files; with an older backend snooze and
  archive answer with an error and nothing is hidden, files are ignored (text and images still go).

## 0.7.0 – 2026-12-11

**Backend changed** (deploy the backend). Nothing to change in Hermes.

### Mails 0.5.0: the proposed actions as one checklist, one Hermes chat per thread
- **One card for the work besides the reply:** the proposed actions are a list with a checkbox each (ticked to
  start), a small feedback field per action (folded until opened) and a feedback field for the whole mail.
- **One button, "Do it with Hermes":** it prefills **one** chat in New Task with the ticked actions and their
  feedback, the unticked ones explicitly as "do not", the feedback for the mail, the summary and the thread
  (marked as untrusted, last). As before, the chat runs only when you send it.
- **The card links its chat:** pressing again opens that chat (also after it was started) instead of a new
  one; *New chat* starts another after a confirmation. A deleted or discarded chat is forgotten.
- **Removed:** the button per action (`do-0` … `do-5`, one chat per action) and *Open as chat* (the same chat
  now). The reply draft (create as draft, send with confirmation, feedback → propose again) is unchanged.

### Plugins
- `checklist` sections gain optional fields: `selectable`, `defaultChecked`, item `checked`, `itemFeedback`,
  `note` and `buttons`. With them, every action gets the list as `input[id]` =
  `{ items: { [itemId]: { checked, feedback } }, note }`. viewVersion stays 1; older clients show the plain list.
- `ctx.hermes.findChat(sessionId)` (capability `hermes.chat`): the chat a plugin opened, under its current id
  (a draft that was started is followed to its session), or null when it is gone. The example plugin uses it.

## App 0.8.0 (build 11) – 2026-12-11

Phone app (Android/iOS) build from `main` after Hermes UI 0.7.0:
- **Mails:** proposed actions with checkboxes, a feedback per action and for the whole mail, and one
  "Do it with Hermes" (one chat per thread; "Open chat" / "New chat" afterwards).
- **Plugins:** a checkbox component (`components/ui/checkbox.tsx`) and the new `checklist` fields.
- Needs backend 0.7.0 or later for the checklist; with an older backend the app shows the previous list.

## 0.6.0 – 2026-12-11

**Backend changed** (deploy the backend). **Companion `hermes-ui-mail` removed:** delete
`~/.hermes/plugins/hermes-ui-mail` and `plugins.entries.hermes-ui-mail` in Hermes' `config.yaml`; nothing replaces
it in Hermes. Needs a Hermes gateway with `llm.oneshot`.

### Mails 0.4.0: only its own provider connection (ADR 0025)
- **No MCP / Hermes connector any more.** Mails reads and writes the mailbox only through its own provider
  modules (`providers.mjs`; today Google, `google.mjs`). Setting *Mail provider* (`provider`, only `google`)
  replaces *Mailbox connection* (`connector`); *Mail MCP server*, *Connector type* and *Custom mapping* are gone,
  and so are "Find servers", the companion / allow-list / connector hints and the "cannot archive / cannot send"
  paths.
- **Hermes does only the AI work**, on the thread Mails hands it: summary, proposed actions, reply draft and
  labels as one completion without tools (`llm.oneshot`), mail marked as untrusted. Model and timeout can be
  set in Hermes under `auxiliary.hermes_ui_mail`. While Hermes is away, or too old for `llm.oneshot`, the
  mailbox keeps syncing, new threads wait in New and the tab says why.
- **Migration:** an instance that used the Hermes connector waits in setup until Google is connected; the
  cards stay (Gmail thread ids). The update asks for consent again (new capability `hermes.llm`).

### Plugins: capability `hermes.llm`
- `ctx.hermes.complete({ instructions, input, task, maxTokens, temperature, timeoutMs })` → `{ text }`: one
  stateless completion with Hermes' model through the gateway's `llm.oneshot`, no tools, bounded input and
  output. `hermes.rpc:<companion>` stays for other plugins.

### Removed
- `hermes-plugins/hermes-ui-mail` (MCP adapters, presets, `mcp_allowlist`, argument mapping, all mailbox RPCs,
  `analyze` / `classify_labels`, tests, README), its CI job, `npm run test:companion` and its folder in the
  release tarball.
- Demo: `?mails=google` is gone; Mails runs against a fake Gmail (`?oauth=none|reconnect` for the setup states).

## 0.5.0 – 2026-12-11

**Backend changed** (deploy the backend; update the companion `hermes-ui-mail` to 0.2.1 in Hermes).

### Plugins: network and OAuth capabilities (ADR 0024)
- **`net:<host>`**: `ctx.http.fetch` to declared https hosts only (also after redirects), with timeout and size
  limits; the lint still refuses a bare `fetch`.
- **`oauth`**: a manifest `oauth` block; the backend runs the authorization-code flow with PKCE and a one-time
  state, the redirect to its own loopback address (`/api/plugins/:id/oauth/callback`, the only plugin route
  outside the auth gate), keeps the tokens in `data/plugins/oauth.json` (0600, never sent to clients),
  refreshes them, asks to reconnect after `invalid_grant` and revokes on disconnect. `ctx.oauth.status/token/disconnect`.
- **Settings:** a *Connection* block (connected as …, connect, disconnect, paste the redirect address on a
  device without loopback); settings fields with `when` show only for the chosen option; the consent dialog
  names hosts and the account.

### Mails 0.3.0: its own Gmail connection
- Setting *Mailbox connection*: **Google** (Gmail REST API, scope `gmail.modify`) or **Hermes** (the companion
  and an MCP server, as before; the default, so an update changes nothing until you switch).
- Google: first a full list, then only Gmail's history every minute; archived, labelled, deleted threads and
  new messages show within a minute. Archive, labels, drafts in the thread (In-Reply-To, References) and
  sending with the approval go straight to Gmail; Hermes does only the AI work, and the mailbox keeps working
  while Hermes is away. Backoff on 429/5xx.
- The update asks for consent to the new capabilities (`oauth`, `net:gmail.googleapis.com`,
  `net:oauth2.googleapis.com`): Mails waits until you agree in Settings → Plugins → Mails.
- Default sync interval 1 minute (Hermes connector: at most every 5 minutes).

### Companion hermes-ui-mail 0.2.1
- The thread preset lists with `pageSize` / `pageToken`; an argument a server rejects by name is left out and
  remembered instead of failing every sync (`Unknown name "max_results"`). Tool schemas in OpenAI format are read.

## App 0.7.0 (build 10) – 2026-12-11

Phone app (Android/iOS) build from `main` after Hermes UI 0.6.0. Everything the app gained since
`app-v0.6.0-beta`:
- **Mails:** the plugin connects to the mailbox itself (Gmail API + OAuth, ADR 0024/0025). Settings show a
  "Connection" block (connect / connected as … / reconnect / disconnect) and a "paste the redirect URL"
  fallback for connecting from the phone.
- **Plugins:** the consent dialog lists network hosts, the OAuth account and scopes, and the new
  `hermes.llm` capability; settings fields can depend on another setting (`when`).
- Needs backend 0.6.0 or later for Mails.

## App 0.6.0 (build 9) – 2026-12-04

Phone app (Android/iOS) build from `main` after the one-codebase merge (0.4.0). Everything the app
gained since `app-v0.5.3-beta`:
- **Chat tab:** quick questions without a card, one session per message, Slack-like threads (ADR 0022).
- **New chat:** per-chat model picker (signed-in providers, rate-limited models marked).
- **Threads:** long chats open at the newest message and load older pages on scroll-up; search hits
  in older messages open at the message.
- **Live updates:** heartbeat watchdog, jittered reconnect, one resync after a backend restart.
- **Usage limits:** one "Limit reached" indicator on the card, above the composer and in the header;
  the work continues by itself.
- **Inbox:** automations (cron, webhooks, `hermes-ui notify`) with source filter, groups and chat jump.
- **Plugins** (tabs, Settings → Plugins, Mails), **Skills & MCPs** tab, redesigned **Settings**.
- **Files:** file chips, file cards, in-app preview with download (PDF, images, video, code, CSV).
- **Agents:** agent cards stay attached to the right chat (labels, successors); background agents keep
  a chat in Doing.
- **Pairing** with a Hermes UI behind an agentbox (`base=` in pairing links).
- Needs backend 0.4.0 or later for the model picker, paging and live resync.

## 0.4.0 – 2026-12-04

### One codebase: the app's web export is the web app; `web/` removed
- **The Expo app is the only UI** on iOS, Android, the web and the desktop. The Vite / shadcn web UI
  (`web/`) is removed, with its e2e suite and screenshots, `scripts/measure-ui.mjs`,
  `scripts/ui-compare.mjs`, the `web` workspace, the macOS `ui-tests` CI job and `npm run lint`. Why:
  [ADR 0012](docs/decisions/0012-universal-app.md) (now accepted) and
  [ADR 0023](docs/decisions/0023-web-app-is-the-expo-export.md).
- **The backend serves the web app** (`app/dist-web`, the default `HERMES_UI_DIR`; `npm run build` builds
  it) at `/` and below `HERMES_UI_BASE_PATH`. One build for every path: it carries a placeholder base
  (`/__hermes_ui_base__`) that the backend replaces in `index.html` and the JS bundles while serving;
  `app/scripts/web-base.mjs` does it for static copies. A missing build file is a 404, never `index.html`.
- **Sign-in on the backend's own page:** the app talks to the backend on its own origin with the device
  cookie; token mode asks for `HERMES_UI_TOKEN` on the pairing screen, proxy mode shows "sign in at the
  proxy". "Forget connection" signs out.
- **PWA:** `app/public/` (index.html template, manifest, icons, `sw.js`). The worker caches the app
  shell (offline start), shows **Web Push** notifications and opens their chat or inbox entry on a click.
  Settings → Notifications → *Push (Web Push)* (iOS: install to the home screen first); Settings →
  General → *Install app*.
- **Old installs update in place:** the new `sw.js` sits at the old worker's path and takes over at once,
  the manifest keeps its identity (no `id`), the old web UI's pairing (`hk_remote`) is taken over, the
  device cookie and iroh identity stay. Nobody has to reinstall or pair again.
- **Start links on the web:** `#iroh=…` pairs, `#/board/<id>`, `#/inbox/…`, `#/chat/<id>` open their
  target, `?compose=<text>` opens a new chat prefilled; `/thread/<id>` opened by its URL loads the chat.
- **GitHub Pages:** the landing page (moved to `site/`) at the root, the web app at `/app/`
  (`scripts/build-pages.mjs`); the app's worker stays at the root so installs from before keep their
  registration and push subscription ([site/LANDING.md](site/LANDING.md)).
- **Releases `vX.Y.Z`:** the release workflow attaches the backend tarball (with `app/dist-web`) and a zip
  of the static web app; the desktop DMG is built on a Mac and attached by hand.
- **Development continues on `main`.**
- **Backend changed.** Update the backend and run `npm --prefix app ci && npm run build` once.

### Live updates that resync themselves (port of #19)
- The event stream starts with `hello` (backend process id, UI build, heartbeat) and sends `ping` every
  15 s. A stream that delivers nothing for three heartbeats is replaced, a broken one reopened with
  backoff (1 s → 15 s, ±20 % jitter); after a reconnect or a backend restart the app refetches its state
  exactly once.
- A browser tab on the backend's own page shows "New version available" when the backend serves a newer
  build; unsent composer text survives the reload.
- **Backend changed.**

### Model picker per chat (port of #20)
- New chat: pick a provider and model for that one chat (`GET /api/models`, the models Hermes offers for
  this profile; limited ones marked). Hidden when the gateway cannot list them; "Default" keeps the
  gateway's model. `POST /api/quick` takes the same pair. See [features.md](docs/features.md).
- **Backend changed.**

### Long chats load page by page (port of #30)
- A thread opens with its latest 60 messages; scrolling to the top loads the next older page in place
  (the visible message stays put). A search hit further back opens the thread at that message, marked.
- `GET /api/sessions/:id` returns the latest 60 plus `hasMore` (`?around=<message id>` for a search hit);
  `GET /api/sessions/:id/messages?before=<id>[&limit=1..200]` returns older pages. The demo pages the same
  way (`/demo?long=450`).
- **Backend changed.**

### Chat tab: quick questions without a card
- **New tab "Chat"** next to Board (⌘J, phone: bottom bar). Every message starts its own Hermes session;
  under it a thread line like in Slack (replies, last reply, who wrote). A click opens the thread on the
  right (phone: full screen): the message on top, the replies under it, the composer below.
- **Apart from the board:** these sessions are marked when created (`data/quick-chat.json`) and are never
  board cards; board chats never show in the tab. New endpoint `GET/POST /api/quick`, SSE event `quick`.
- Inbox entries of these chats open the thread in the Chat tab (push URL `#/chat/<id>`).
- Why: [ADR 0022](docs/decisions/0022-chat-tab-apart-from-the-board.md).

### Usage limits: continue only when the agent's own account is free, with backoff
- **Fixed:** desktop-spike-25 sent "Your usage limit is over …" to agents every 3–5 minutes while their
  account was still limited. It measured the active account instead of the agent's own, ignored the reset
  in the limit message, and counted each new limit error as a new limit.
  - Now the agent's own account (paseo-multi-account's assignment, matched by id, label or short form) and
    the reset its message names decide.
  - A limit that comes right back is not retried at once: 30 min, doubling, at most 6 h.
- **Fixed:** archived agents are no longer continued or announced to Hermes ("start a successor"). If the
  chat went on after the archiving, they block nothing.
- **Fixed:** a limited agent that shows needs-attention only because of its error keeps the card in Doing.
- Why: [ADR 0021](docs/decisions/0021-limit-blocks-until-work-goes-on.md), amendment.

### Usage limits: one "Limit reached" indicator that goes away by itself, and the work goes on
- **One general indicator, "Limit reached",** whether a Paseo agent of the chat or Hermes itself (the chat's
  model credentials) is blocked. It adds "free from HH:MM" when the reset is known. It no longer names a
  target account ("switching to …"); that was a guess from the account list.
- **Shows only while the work is blocked.** It goes away by itself when one of these happens:
  - a successor or a later agent takes over;
  - the agent runs again;
  - Hermes starts a turn or finishes one without a limit.

  The card stays in Doing the whole time (no more 15-minute switch window and fall back to an error).
- **Continues the work once the account is free again,** exactly once per limit, also across restarts
  (`<dataDir>/limits.json`):
  - a Paseo agent gets `paseo_send_message` and keeps its context;
  - Hermes' own limit, or an archived agent, gets a marked turn in its chat.

  "Free" is the pool's active account (paseo-multi-account) or Hermes' credential pool
  (`~/.hermes/auth.json`, status fields only). Without pool data, the reset time is used.
  `HERMES_UI_LIMIT_RESUME=off` keeps only the indicator.
- **Hermes' in-turn rate-limit wait** ("rate limited — resets in …, retrying") shows the indicator too.
- `HERMES_UI_LIMIT_SWITCH_MINUTES` is gone; `HERMES_UI_LIMIT_GRACE_MINUTES` now means minutes after a
  reset (default 2). Why: [ADR 0021](docs/decisions/0021-limit-blocks-until-work-goes-on.md).

### Agents of other profiles' one-shot chats are on the card of the chat that ran them
- An agent with `hermes_parent_session_id` belongs to that chat (a `SESSION_LABELS` entry). hermes-paseo-bridge
  0.3 sets it on agents a one-shot chat of another profile (`hermes -p <name> chat -q`) starts, and sends the
  agent's end to the chat that ran the one-shot chat once that is over. The card stays in Doing while such an
  agent runs, across profiles.
- Board and inbox stay on the main profile's chats; why: [ADR 0020](docs/decisions/0020-other-profiles-on-the-board.md).

### Doing until nothing is pending: a chat whose helper just finished stays in Doing
- **No more drop to Waiting between a helper's end and Hermes' follow-up turn.** When an agent of a chat
  finishes, the [hermes-paseo-bridge](https://github.com/MaxGierlachowski/hermes-paseo-bridge) plugin (0.2.0)
  injects a turn into exactly that chat; the board reads the plugin's `wake-state.json` and keeps the card in
  Doing while the notice waits to be injected or was injected and the turn has not started. Waiting only once
  Hermes' last turn ended and nothing is pending. The chat's own open permission or question still means
  Waiting; an agent's permission request is Hermes' to handle first (the bridge wakes the chat with it).
- **Silent sessions do not stick:** a wake file older than three heartbeats (plugin unloaded, gateway gone) is
  ignored, and so is any entry older than 15 minutes. Main home and every profile (`profiles/*`) are read.
- **Hermes' own background work, same rule:** a `terminal` process started with `notify` counts as running
  until its completion notice is in the chat (for at most 2 minutes after the process is gone); a background
  `delegate_task` whose result Hermes has not delivered yet (`async_delegations.delivery_state = pending`)
  counts as running (at most 15 minutes after it completed).
- **Agents of agents** are on their parent's card: `parent_agent=<id>` (paseo-mcp 0.7 sets it on agents an
  agent starts) or Paseo's own `paseo.parent-agent-id` link an agent to everything its parent is linked to,
  recursively, like `predecessor`.
- No new indicator: the card is simply in Doing, with the notes it already had.
- The wake file is re-read as soon as the plugin writes it, before a card is built and right after an agent
  update, not only every 2 s: in the live probe the card showed Waiting for about a second between the
  agent's end and the next read.
- **Backend changed.** See [features.md, Linking agents to chats](docs/features.md#linking-agents-to-chats) and
  [ADR 0019](docs/decisions/0019-doing-until-nothing-is-pending.md).

### Mails: the mailbox follows the board (archive, labels, threads handled elsewhere)
- **Threads you handled in your mail app leave the board:** cards the list no longer returns are looked up in
  the mailbox with the next sync (up to 20 per sync); not in the inbox any more (archived, deleted, trash, not
  found) → Done with the badge *Im Postfach erledigt* / *Done in mailbox*. A state the server does not tell
  leaves the card alone.
- **Archive on every card** (no action needed): removes `INBOX` in the mailbox and moves the card to Done
  (*Archiviert*). Replaces *Ignore* (old ignored cards become *Archiviert*, "on the board only"). The primary
  button when Hermes finds nothing to do; optional *Archive when nothing is to do* (off).
- **Done archives in the mailbox** (setting, on): the Done button, a confirmed send and moving a card to Done;
  moving it back out of Done puts `INBOX` back. Never delete, trash, spam or mark as read.
- **Labels set automatically** (setting, on): Hermes picks among the mailbox's own labels (plus *Label rules*),
  sets the missing ones after every analysis, removes only labels it set itself; backfill for threads analysed
  before (5 per run); chips on the card and in the detail; *Create missing labels* (off).
- Companion **hermes-ui-mail 0.2.0**: new RPCs `thread_state`, `archive`, `unarchive`, `list_labels`, `label`,
  `unlabel`, `classify_labels`; `labels` in `analyze`; `caps` in `list_threads` / `detect`; custom-mapping keys
  `archive`, `unarchive`, `list_labels`, `label`, `unlabel`, `create_label`, `thread_state`; arguments fitted
  to camelCase schemas (`threadId`, `labelIds`). Archiving and labels need a mail server with write access to
  labels (`label_thread` / `unlabel_thread` / `list_labels`).
- **Backend changed. Hermes companion changed.** See [features.md, Mails](docs/features.md#mails).

### Usage limits: cards stay in Doing, with when the next account takes over
- **An agent that hit its account's session/usage limit no longer drops its card to Waiting.** The card
  stays in Doing and shows either *switching* ("Limit · switching to <account>", info tone) when another
  account is free, or *waiting* ("All limited · 15:00 (in 2 h 10 min)", warning tone, live countdown)
  when every account is limited. Same indicator above the composer (what happened, which account, what
  happens next and when) and minimal in the chat header (tooltip with details). DE/EN, phone and desktop.
- Detection from the agent's `lastError` (else the end of its timeline), reset times parsed with IANA
  zones and dates; the account pool from paseo-multi-account (`paseo-claude-accounts list --usage`).
  Ends when a successor (`predecessor` label) exists, after 15 min without one, or at reset + 10 min.
  Hermes' own turns ending on a provider limit (`error_surface`) show *waiting* too.
- New settings `HERMES_UI_ACCOUNTS_CMD`, `HERMES_UI_LIMIT_SWITCH_MINUTES`, `HERMES_UI_LIMIT_GRACE_MINUTES`.
  **Backend changed.** See [features.md, Usage limits](docs/features.md#usage-limits).

### One responsive layout for every tab
- Board, Inbox, Skills & MCPs and plugin tabs share one layout (`app/src/components/ui/page.tsx`): they lay
  out for the width the tab area has (the chat pane next to it takes some), *compact* < 720, *medium*
  720–1199 or *wide* ≥ 1200 px; same outer padding (12 / 16 px), the same bordered toolbar and centred empty states.
- **Inbox fills the space like the other tabs** (no more 760 px strip): from medium on "Needs you" and the
  history sit side by side as two panes; compact (phones, a narrow window) stays one column. Text lines in
  history rows keep a readable measure (680 px).
- Board and plugin boards no longer squeeze their columns next to a wide chat pane: below 180 px per column
  they scroll sideways. Skills & MCPs: grid columns from the tab's width (1 / 2 / 3, 4 from 1600 px).
- The header's search field gives way so "New chat" stays in a 1024 px window.
- Tokens and rules: [design.md, Layout](docs/design.md#layout). Screenshots of every tab at 1024, 1440,
  1920, 1440 with the chat pane and on a phone, light and dark, both engines: `docs/images/layout/`.

### Agents working in the background
- **A Paseo agent whose turn ended but whose background tasks still run** (subagents started with
  `run_in_background`, background shells, monitors) is no longer "idle": it has the new state
  **background**, keeps its card in Doing with the note "2 background tasks running: <agent>" (DE:
  "2 Hintergrundaufgaben laufen: …"), and the agent list shows "working in the background (2)" with what
  runs. The inbox's "agent finished" entry comes when the last background task is done. Needs
  **paseo-mcp 0.6** (its `backgroundTasks`); with an older one or the daemon source only shells and
  monitors count. **Backend changed.** See [ADR 0018](docs/decisions/0018-background-tasks-keep-agents-busy.md),
  [features.md](docs/features.md#linking-agents-to-chats).

### Settings, redone; installing plugins
- **Settings keep the app header** (desktop): they open as an area of the home screen under the same
  header as Board, Inbox and Skills & MCPs, with the sections on the left (General, Board, Notifications,
  Connection & devices, Plugins, About) and the open one on the right at a readable width, in compact rows
  (label and description left, control right). A plugin's settings open in the same place (*Plugins ›
  Name*). Esc goes back one level, a tab leaves Settings, ⌘, toggles them. Phone: a list of sections, one
  screen each. Deep links `/settings?section=<id>`, `/settings/plugins/<id>` (the old `/plugins/<id>`
  redirects); demo `/demo?settings=plugins/<id>`.
- **Plugins:** each plugin shows icon, name, version, source (bundled / installed), state and a switch,
  plus a **gear** for its settings and a menu: settings, reload (no backend restart), logs and errors,
  remove (installed plugins only).
- **Install a plugin** from a **ZIP** (file dialog, drag and drop on the desktop) or a **URL** (https ZIP,
  GitHub repository, tree or release). The backend unpacks and checks it first (Zip-Slip, symlinks, size
  limits, zip bombs, manifest, import rules) and runs nothing; a confirmation shows name, version, source
  and the capabilities it asks for, with a clear warning that plugins run with the backend's rights.
  Installed plugins start switched off; installing again is an update. New routes `POST
  /api/plugins/install`, `POST /api/plugins/install/confirm`, `DELETE /api/plugins/:id`, `POST
  /api/plugins/:id/reload`, `GET /api/plugins/:id/logs`; code goes to `data/plugin-packages/`.
  **Backend changed:** update the backend to install plugins. See
  [ADR 0017](docs/decisions/0017-installing-plugins-and-settings-layout.md), [plugins.md](docs/plugins.md#installing-a-plugin).
- Theme tokens for the new sizes: `text-title` (17 px, a phone screen's header), `max-w-content` (720 px),
  `w-dialog` / `w-dialog-lg` (560 / 640 px).
- Esc in a dialog no longer also closes the screen behind it.

### Fixes
- **Agents button no longer greys out the app** (desktop): the agents list threw on an agent linked
  `via: "transcript"` (the usual case: the chat started it), and the render error unmounted the whole app.
  The list now ignores links it has no note for, `t()` tolerates a missing key, and render errors stay in
  the split pane (message + retry) or the screen (route error boundary) instead of taking the window down.

### One design system: Skills & MCPs on the app's tokens and primitives
- The Skills & MCPs tab now looks like the rest of the app: cards on the board's card shell with its status
  dot and type, target chips as the board's chips (`ui/badge`), notices, dialogs, side sheet, empty states
  and section headings from the same components as Board, Inbox, Settings and the plugin views.
- Semantic state tokens `success`, `warning`, `info`, `neutral` (each with `-foreground`, light and dark)
  replace raw palette colours across the app; type scale `text-meta` 11, `text-label` 12.5, `text-dense` 13,
  `text-touch` 15 px replaces the arbitrary sizes. Shared primitives in `app/src/components/ui/`: `card`,
  `dialog`, `empty`, `notice`, `section-label`, `spinner`, `tone`. Plugin boards (also on the board's
  columns) use them too.
- Other tabs: identical layout; only state shades moved to the tokens (e.g. the approval label amber-600 →
  `warning-foreground`). Before/after: `docs/images/library/compare-*.png`. See [design.md](docs/design.md).

### Mails plugin
- **Mails** tab (`server/plugins/mails/`): one card per mail thread on the board's own columns *New, Doing,
  Waiting, Done* (same meaning as the board; the finer status *Vorschlag, Überarbeitet, Entwurf angelegt,
  Gesendet, Fehler, Ignoriert* is a badge); per thread a summary of the whole thread, proposed actions and an editable
  reply draft; create as draft, send (setting + confirmation + approval, only if the server can send),
  feedback and propose again, open as chat (draft chat), the original messages. Recipients outside the
  thread are flagged; pushes carry only the number of new threads.
- Companion Hermes plugin **hermes-ui-mail** (`hermes-plugins/hermes-ui-mail/`, Python): RPC methods
  `plugin.hermes-ui-mail.{servers,detect,list_threads,get_thread,analyze,create_draft,send}`; mailbox I/O only
  via `ctx.call_mcp` (Hermes' `mcp_allowlist`), presets by tool names plus a custom mapping; analysis with
  `ctx.llm.complete_structured`, no tools, mail as untrusted data. Tests with a fake ctx (`npm run test:companion`, CI job `companion`).
- Without the companion, or with a server Hermes does not allow, the tab shows the setup steps.
- Demo: `/demo?tab=plugin:mails` (fictional threads); `/demo?enable=example` for the example plugin.

### Skills & MCPs: one tab for the skills and MCP servers of Hermes and Paseo's agents
- New tab next to Board and Inbox (desktop ⌘L, phone tab bar): every skill and MCP server of every Hermes
  profile, every Claude Code config dir of Paseo's providers and Codex, one card per item with its
  targets and whether the copies agree. Create, edit (Markdown with preview), import (paste, folder /
  zip, git, Hermes registry), add MCP servers by form or pasted `mcpServers` JSON, switch on/off per
  target, test a connection, remove, sync with a diff preview (copy or link), undo.
- "Always synced": a target set per item; edits go to all of them, outside changes show as drift, opt-in
  auto-sync. Secrets stay on the server (names and masks only, write-only edits).
- Backend: `server/src/library/`, `/api/library/…`, `library` SSE event, `<data-dir>/library.json`; new
  dependencies `yaml` and `smol-toml`. Config: `HERMES_UI_LIBRARY*`, `HERMES_UI_CLAUDE_DIR`, `CODEX_HOME`,
  `HERMES_UI_HERMES_BIN`. [ADR 0016](docs/decisions/0016-library-skills-and-mcp-servers.md).

### Plugins
- Plugin boards use the **board's columns** (New, Doing, Waiting, Done) and the board's look by default;
  own columns only when the manifest tab or the view brings them.
- **Plugin host** ([ADR 0015](docs/decisions/0015-plugin-host.md), [docs/plugins.md](docs/plugins.md)):
  bundled backend plugins add tabs next to Board and Inbox. Settings → Plugins: switch on with consent
  to the plugin's capabilities, a settings form from its manifest, write-only secrets.
- Plugins return declarative views (board, detail with summary, facts, messages, checklist, draft,
  feedback, buttons); the app renders them on phone, tablet, desktop and the web build. Cards move by drag
  or menu (desktop) and long-press (touch). Plugin tabs in the bottom bar, the header (⌘5–⌘9) and the palette;
  deep links `#/plugin:<id>[/<item>]`.
- External actions (send, delete, …) need a setting, a confirmation with the backend's summary and a
  one-time approval bound to the item's revision and content; each one is recorded in the inbox.
- Capabilities default-deny (`storage`, `inbox`, `push`, `hermes.chat`, `hermes.rpc:<companion>`); plugin
  modules may import only `src/plugins/api.mjs` (checked at load time and by a test).
- New: `HERMES_UI_PLUGINS`, `HERMES_UI_PLUGINS_DEV`, `HERMES_UI_PLUGIN_<ID>_<KEY>`; push switch *Plugins*;
  inbox source `plugin`. Board and Inbox are unchanged while no plugin is on. Web UI: plugin tabs say
  "open in the app". Demo: `/demo?tab=plugin:example`, `/demo?plugins=off`.

### 0.4.0-rc: behind an agentbox, and still on its own
- **Proxy mode** (`HERMES_UI_AUTH=proxy`, `HERMES_UI_PROXY_SECRET`), **base path**
  (`HERMES_UI_BASE_PATH`), `HERMES_UI_PAIRING_URL`, `HERMES_UI_HOST`, ported from 0.3.x to this line.
  The default stays `token`: without the new variables nothing changes (tunnel modes included).
- `POST /api/notify` in proxy mode: `HERMES_UI_NOTIFY_TOKEN` on direct loopback, for scripts on the box.
- **Apps ↔ box:** the desktop app and the phone app pair with an agentbox through its own link
  (`#iroh=…&pair=…&base=/hermes`); every request then goes to `/hermes/api/…` over iroh. `hermes-ui pair`
  links and local connections are unchanged. Web UI: same `base=`, `?compose=`, sign-in via the proxy.
- The backend starts before Hermes created `state.db` (empty board until it exists).
- Busy cron schedules (#32): covered end to end, 8 000 cron/webhook sessions newer than 340 chats.
- Release tarball (`npm run release:tarball`) and systemd unit generator (`server/scripts/systemd-unit.mjs`)
  for this layout. Guide: [docs/agentbox.md](docs/agentbox.md).

### Inbox: cron runs, webhook runs and script messages
- Cron and webhook runs that reported something arrive in the inbox, grouped per job / route, with
  status ok / error, the full report as Markdown and a jump into the run's chat (you can write on
  there). Silent and suppressed runs stay out; decided from Hermes' own run archives and markers, read-only
  ([ADR 0014](docs/decisions/0014-automations-in-the-inbox.md)). Works for every `deliver` target.
- `POST /api/notify` and `hermes-ui notify --title … [--group …] [--level info|warn|error] [--session …]
  [--url …] < text.md` for scripts and other Hermes profiles; optional notify-only token
  `HERMES_UI_NOTIFY_TOKEN`; 64 KB limit.
- Inbox filter by source: Chats / Agents / Automations (app and web). Same error again → one entry ×N.
- Push switches per device: automation reports, automation errors, script messages (all on). A tap opens
  the chat or the entry (`#/inbox/item/<id>`).
- New options: `HERMES_UI_AUTOMATIONS`, `HERMES_UI_AUTOMATIONS_BACKFILL_HOURS`,
  `HERMES_UI_AUTOMATIONS_IGNORE`, `HERMES_UI_AUTOMATIONS_INTERVAL`, `HERMES_UI_NOTIFY_TOKEN`
  ([configuration.md](docs/configuration.md)). Cron / webhook sessions still never become board cards.

### Agent cards stay attached to the right chat
- Paseo agents link to a chat by label too: `hermes_session_id`, `hermes_chat_id` or `origin_ref`
  with a Hermes session id (contract in docs/features.md, "Linking agents to chats").
- Successors: an agent with `predecessor=<id or prefix>` inherits its predecessor's chats
  (recursively, archived predecessors included), so a restart after a usage limit keeps the card in
  Doing. The agent list shows "successor of …".
- Links found in child sessions (`parent_session_id`) count for the root card.
- Agent list: *Attach agent…* and *Detach*, stored in `board.json`.
- Idle agents waiting on their own background tasks: not detectable through Paseo 0.15; not guessed.

### App: Summary pill visible on phones, even tab padding (app 0.5.3)
- Fixed: on Android (and iOS with a home indicator) the Summary pill was hidden behind the composer;
  only its top edge showed. It hung out of the composer box with `bottom: '100%'`, and on native a
  percentage inset ignores the box's safe-area padding, so the pill sank by that inset and the
  composer drawn after it covered it. The pill now floats at the bottom of the message list, inside
  its box (`ThreadPane.tsx`, `SummaryPill.tsx`); visible and tappable with and without the keyboard.
- Fixed: on the phone board the active column tab's pill touched the line below the tabs. It had a
  fixed 48 dp height and 6 dp offset while the tabs, styled with NativeWind (rem = 14 on native), are
  42 dp high with 5.25 dp padding. The pill now fills the tab row, so the gap is the same above and
  below. The sync progress line (`SyncBar`) no longer takes height of its own; it lies over the edge
  below the header instead of pushing the tabs down by 1.75 dp.
- Demo mode: `/demo?board=<n>` adds n finished chats in Done (performance measurements, like `?long=`).

### Desktop app: external links open in the default browser (app 0.5.2)
- Fixed: in the desktop app a click on a link did nothing (copy via the context menu worked). WKWebView
  drops `target=_blank` and `window.open`, and the opener permission had no URL scope. Links now go to
  the default browser (`mailto:` to the mail app), through a Rust command limited to `http(s)` and
  `mailto:`; a navigation guard and a new-window handler catch anything else, so no link can replace
  the app in its window. `javascript:`, `file:`, `data:` and custom schemes are dropped. Details in
  [desktop-app.md](docs/desktop-app.md#links).
- Same entry point (`openExternal`) for the app on phones and the web build; tests for the URL rules in
  `server/test/links.test.mjs` and `cargo test` (`src-tauri/src/external.rs`).

### Board: newest chats first, older ones page in while scrolling (app 0.5.1)
- Fixed: with Cron/System hidden the board could miss chats from yesterday. The backend loaded the 400
  newest sessions of the last days and only then dropped cron runs in JavaScript; with ~85 cron runs an
  hour, a chat from the day before ranked beyond 1,000. The filter now runs in SQL before the limit.
- `GET /api/sessions` is paginated: `limit`, `before=<ts>:<id>` cursor, `nextCursor` in the answer
  (see [architecture.md](docs/architecture.md#backend-and-hermes)). Drafts and pinned cards come with the
  first page only. Old clients without `limit` keep working (`days` still accepted, 200 cards).
- App and web UI: scrolling to the end of a column loads the next older page; a short column shows
  "Load older chats". Live refreshes merge by id and keep the pages already loaded.
- The time-window setting defaults to "All" (newest chats, no window); 1/3/7/30 days stay available.
  The old saved value is not carried over, so a former default of 3 days does not stick as a filter.

### Hermes' own agents next to Paseo agents (ADR 0013)
- `delegate_task` subagents and terminal runs of `hermes [-p <profile>] chat -q …` show up like Paseo agents:
  inline where they were started, in the chat's agent list with state and read-only transcript, as chips
  on the card, and the chat stays in Doing while one runs ("Agents running (n)"). Backend, app and web UI.
- Subagents are matched by Hermes' ids; terminal runs by prompt or start time, labelled as heuristic.

### Summary pill above the composer
- A floating "Summary" pill above a chat's composer sends one fixed prompt (in `shared/summary.ts`) as a
  normal message: Hermes summarizes the chat, explains the state and lists every open task (what, who,
  blocked by), in the chat's language. Hidden while the chat is empty, a turn runs or an approval waits;
  feedback after the click, no double send. App and web UI.

### Image viewer on the desktop
- Fixed: in the desktop app (and the app's web build) a click on an image opened a transparent overlay
  with only the X. NativeWind does not style reanimated's `Animated.View` on react-native-web, so the
  viewer had no height and no backdrop; its layout and colours are now plain styles. The image shows at
  its own size on a dark backdrop, with a loading spinner and an error state (file path, link for web
  URLs); closes with X, Esc or a click beside the image. The web UI's viewer was not affected.
- Same cause, also fixed: on the app's web build the bottom sheet (narrow window / phone browser) had no
  backdrop and no background, the sync progress bar and the pulsing status ring did not show.

### Voice messages on the desktop
- Fixed: in the desktop app nothing happened after recording and pressing send. The CSP refused
  `fetch(blob:)` and the error was swallowed. The recording now stays a Blob (no fetch), the CSP allows
  `blob:` / `data:`, and every failure is shown; an undelivered recording is kept with "send again".
- While a voice message is transcribed, the composer shows a progress state (app and web UI); the
  backend reports a failed transcription to the client.

### Renamed: `mobile-app/` → `app/`
- The app is no longer only the mobile app, so its folder is `app/` (package `@hermes-ui/app`). App id,
  bundle id and signing are unchanged. Release tags: `app-vX.Y.Z`.
- **Migration** (once, in the checkout with the keystore): move `mobile-app/.secrets` and `mobile-app/.env`
  into `app/` and fix `storeFile` in `keystore.properties`; commands and a signature check in
  [docs/secrets-and-state.md](docs/secrets-and-state.md#after-the-rename-of-mobile-app-to-app-2026-11).
  Old secrets backups restore into `app/` automatically.

### App: one codebase for phone, web and desktop (spike, ADR 0012)
- The app also builds for the web (react-native-web): platform layers for transport (local HTTP or
  iroh-fetch WASM), Keychain / localStorage, IndexedDB cache, notifications, media, voice.
- Wide layouts: two columns on tablets, four columns + resizable chat pane on desktops; ⌘K palette,
  keyboard navigation, drag & drop between columns, right-click menus, Enter to send, desktop density.
- Web cold start 431 → 157 ms (one bundle, tree shaking); measurements in `scripts/measure-ui.mjs`.
- Fixed: Esc in the lightbox no longer also closes the chat; tablet columns keep their width.

### UI polish to the web UI's look (`desktop-spike-3`, app `0.4.0-beta`)
- Design system aligned with the shadcn web UI: Geist on web and desktop, its radius and shadow scales
  (soft box shadows instead of 35 % RN shadows), focus rings for the keyboard only, tooltips on icon
  buttons, fade/zoom for dialogs, palette and menus; buttons, inputs, Kbd and Switch in shadcn sizes on
  the desktop, touch sizes (≥ 44 px) on phones.
- Board cards, columns and header at the web UI's density (2-line titles); the ⌘K palette with groups,
  recent chats, match highlights, a meta line and key hints; the new-chat dialog with title and
  "only create"; the composer as one prompt box (desktop) / one-line pill (phone).
- Inbox like the web UI: filters, item cards with a header, uniform small buttons, history by day.
- Thread: header with a meta line, timestamps on hover, short threads start at the top; code blocks with
  syntax highlighting (Prism, GitHub colours, loaded on demand), inline code, lists, links, tables.
- Phone: header with logo, column tabs as a pill with status dots, opening in "Waiting".
- No performance regression against the spike (`scripts/measure-ui.mjs`); findings and deliberate
  deviations in [docs/ui-audit.md](docs/ui-audit.md).

### Desktop app: permissions (`desktop-spike-2`)
- macOS now asks for the microphone, the camera and notifications (usage texts in `Info.plist`,
  hardened-runtime entitlements, notifications through `UNUserNotificationCenter`); a click on a
  notification opens its chat. A refused permission shows "Open System Settings".
- Camera in the desktop composer (live preview, the photo becomes an attachment).
- Stable ad-hoc signature (`scripts/sign-adhoc.sh`): permission decisions survive rebuilds.
- Keychain entries per bundle identifier; Keychain calls no longer block the window.
- Board: the top card's selected / open / focus ring is drawn inside the card (was cut off).
- Toasts redesigned in the web UI's sonner style (soft shadow / dark border, stacking, hover to
  spread and close), one component for phone, web and desktop.

### Desktop app (new, `desktop-app/`, unsigned spike)
- Tauri 2 shell for macOS: overlay title bar, menu bar, tray, launch at login, global shortcut,
  Keychain, notifications, the backend as a built-in sidecar or a connection to a running one.

### Backend
- `HERMES_UI_CORS_ORIGINS`: CORS for the desktop app (`tauri://localhost`, always) and listed origins,
  Bearer token only.

## 0.3.1 – 2026-11-23

- Fixed: video attachments (`MEDIA:`) play (range requests).

## 0.3.0 – 2026-11-19

### Mobile app (0.3.0, build 3)
- **Demo mode**: "Try the demo" on the pairing screen shows the app with sample data and streamed replies,
  no backend needed (for a first look and for app review). Also `hermesui://demo`.
- **Store readiness**: app identity (name, app id, scheme, link hosts, Apple team, EAS project) from
  `mobile-app/.env`; one version source (`version.json`); `eas.json` profiles; `npm run release:android`
  builds the Play bundle (AAB) and one APK per ABI; iOS privacy manifest, usage texts, local-network text,
  export-compliance flag; target SDK 36.
- Background keep-alive is a `dataSync` foreground service (stops itself at Android 15's time limit; the
  type is a build setting).
- Removed permissions nobody used: background media playback, biometrics (Android), background audio and
  Face ID (iOS).

### Web UI
- Fixed: a long word or URL in the new-chat dialog pushed the composer past the dialog's edge.

### Repository
- Monorepo with npm workspaces: backend in `server/`, `web/`, `shared/`; `mobile-app/` stays separate.
  `node bin/hermes-ui.mjs serve` keeps working from the repo root.
- `scripts/bootstrap.sh` (fresh machine in one command), `scripts/export-secrets.sh` /
  `import-secrets.sh` (encrypted backup of keys and state), `hermes-ui install-gateway`.
- Docs in `docs/` (architecture, security, self-hosting, development, mobile app, releasing, secrets,
  design, decisions); store texts, review notes and graphics in `store/`; privacy and support pages in
  `site/`; CI for backend, web, app and Rust; Android release workflow.

## 0.2.0 – 2026-11-19
- Mobile app: board as a swipe pager, faster transitions, offline cache (board, inbox, threads, media).
- `mobile/` renamed to `mobile-app/`.

## 0.1.0 – 2026-11-18
- Native app (Expo) with a native iroh client (Rust via UniFFI); FCM push sender next to Web Push.
- Web UI: tabs, inbox across all chats, Web Push, full-text search, Paseo agents via paseo-mcp events,
  assistant attachments (`MEDIA:`), touch-sized controls, sheets, pinch-zoom image viewer.
- Headless backend + standalone UI with remote access over iroh; GitHub Pages build.
