# 0037 – Ace as an assistant: built-in policy, actions on posts, local Hermes administration

- Status: accepted (amends [0032](0032-system-bot.md), [0034](0034-ace-conversations-and-self-improvement.md),
  [0035](0035-ace-least-privilege-own-memory.md), [0007](0007-done-only-by-user.md))
- Date: 2026-12-18 (addendum 0.12.1 the same day, addendum 0.17.4 on 2026-12-21, addendum 0.20.1 on 2026-12-23, below)

## Context

Up to 0.11.2 Ace posted too much and helped too little. Real use showed the same patterns again and again:
status posts nobody needs ("CI green, merged", "deployed, no action needed"), lists copied from digests
without checking what is already in progress, posts about things the user had already answered in the card,
questions about approvals the user had given in plain words, and posts clipped at 500 characters without a
way to see the rest. Posts had only "yes / keep / later" about one card. Fixing a broken scheduled job
(delivery target not connected) needed the user at the terminal.

The user added stopgap rules to Ace's rule list to work around this. Rules in the list can be edited or deleted,
and they are worded for one setup, so the next setup starts from zero again.

## Decision

### 1. Non-negotiable defaults, built in

Seven rules (nine since 0.17.4, ten since 0.20.1, the later ones from the addenda) ship with Agentbox UI for every setup (`server/src/ace-policy.mjs`, `BUILTIN_RULES`), written
generically:

| id | Rule |
|---|---|
| `post-policy` | Post only when the user must decide or act, for a concrete proposal with actions, or for a major customer-visible release. Status and FYI are never a post. |
| `freshness` | Before posting, read the card's newest messages and the agent state; an open post is withdrawn when the card resolves. |
| `format` | 1–2 lines of context, then 1–3 concrete action buttons; own answer, later (3 h), no (learn). |
| `aggregate` | Never relay report lists; check what is in progress, compress the rest into one post with at most 3 proposals. |
| `root` | The user is root: an explicit approval or instruction counts; relay and execute it; never demand proof. |
| `admin` | Ace may administer Hermes and Agentbox UI locally (logged, undoable); external writes stay off. |
| `sources` | Data sources are read-only; use them to verify outcomes before posting. |
| `relay` | Relay the user's words verbatim (addendum 0.12.1). |
| `optional-done` | A verified finished card with only optional follow-ups left goes to Done; ask about the optional step in the same run, the decline keeps Done (addendum 0.17.4). |
| `done-archive` | A verified finished Chat-tab entry (no columns) is archived by Ace himself, never posted; not while its agent or a job runs, a question is open or the user wrote in the last 30 min (addendum 0.20.1). |

They live in three places, and the backend **re-asserts all three on every start and before every run**
(`assertBuiltins`, the ADR 0031 pattern used for the `agentbox-ui` MCP entry):

- **In code:** `judge()` decides after the model. An `act` decision is logged, not posted; a message that reads as
  FYI/status (English and German patterns) becomes silent; a proposal without actions becomes silent; runs
  answering feedback never post. The log entry says why (`downgraded`). The model cannot talk its way past this.
- **In Ace's SOUL.md:** a managed block between `<!-- agentbox-ui:built-in … -->` markers, rewritten on start
  (`withSoulBlock`); the rest of the SOUL stays the user's.
- **In the bundled skill `ace-basics`:** regenerated from `BUILTIN_RULES` on start, removed from
  `skills.disabled` if the user turned it off; switching it off or deleting it answers 409.

Settings → Ace shows them as the locked group **"Grundregeln (eingebaut)"**. The user's own rules ("Deine
Regeln") stay an editable layer on top and are put into every prompt after the built-in ones.

**Migration (0.12.0, once, `rulesMigration`):** user rules whose exact text matches one of six known stopgap
rules (matched by sha256, so no wording from one setup is in the code) are removed, because the built-in policy
covers them. Every other rule is kept. One log line `migrated` says how many.

### 2. Posts: actions, full text, withdraw, learn

- A decision carries up to 3 `actions` (`start`, `send`, `create`, `move`, `archive`, `snooze`, `cron_*`), each with
  a label that says what happens. The post shows them as buttons; tapping one runs it as the user (`by` = the
  user) and records it with undo.
- The message is kept whole (up to 4000 characters, plus `details`); the app collapses after 4 lines with
  "Mehr anzeigen". Nothing is cut silently.
- "Eigene Antwort" opens the thread (the ADR 0034 conversation). "Später" snoozes for 3 h. "Nein" drops the post
  and adds a mute rule with a `match` (event types, source, words), so a similar event stays silent; it appears
  in "Deine Regeln" with "stumm" and can be deleted. A reply like "so etwas brauchst du mir nicht melden" does
  the same.
- **Freshness:** before posting about a card the backend checks whether the user wrote there, the agent goes on,
  or the card is done or archived since the event; then nothing is posted (`resolved`). An open post is
  **withdrawn** (archived, state `withdrawn`, logged) when the same happens later; "Wiederherstellen" undoes it.
  A post the user answered is never withdrawn.
- **Archived once answered:** after a button that answers the post (an action, "Nein", undo of a report) the post
  goes to the archive, unless something in its thread is still open (Ace is answering, or his last answer ends
  with a question). The toast "Erledigt und archiviert" has *Rückgängig*; a reply in its thread brings it back.
- Low confidence turns intended actions into a proposal instead of acting.

#### Script proposals

A script can request a decision without granting Ace authority to run an external action. Its one to three
buttons record plain answers. Later and archival work as above. No records negative feedback and permanently
suppresses that exact key. There is no source event to match, so a broader mute could hide unrelated decisions.
A written reply opens the script question's normal chat. The script can see that the user continued there,
but cannot read the conversation through the result endpoint. Only the script can act on its result.

### 3. Authority: the user is root

The prompt and the SOUL say it. The access check follows: with autonomy `normal`, writes that need the user's
word (start a draft, send into a chat, create, change Hermes) are allowed in a run that answers the user
(`userAsked`); sending into an agent's chat is also allowed when it relays the user's own words found in that
card (`relay`: the agent asked, the user answered there). Ace does not ask for proof.

### 4. Local Hermes administration

Ace gets `hermes_*` tools on his MCP (only for the bot token): cron jobs (list, pause, resume, edit delivery or
schedule, remove), config get/set/unset, plugins on/off, MCP server entries on/off, for the served profile and
his own. The backend runs the Hermes CLI with a fixed argv and `HERMES_HOME` (`server/src/hermes-admin.mjs`,
never a shell). Every change is recorded with `before → after` and an undo (a removed cron job is re-created;
it gets a new id).

Why the CLI and not Hermes' own cron toolset: the toolset is per session and gated by approvals that Ace's
sessions decline; the CLI is what the user would type, keeps Hermes' validation, and lets the backend log and
undo every change in one place.

Locked keys: credentials (anything that looks like a secret), and Ace's own guardrails (`approvals`,
`agent.disabled_toolsets`, `mcp_servers`, `toolsets`, `terminal`, write approval; `security` and
`approvals.mode` of the served profile). Gated by autonomy: `cautious` never, `normal` on the user's word or a
button, `full` also on its own for clearly broken things. External writes stay off in every mode.

### 5. Data sources: overrides and defaults

On top of the conservative classification (ADR 0035): per tool **Ausschließen** and **"Trotzdem erlauben
(lesend)"** (with a warning), and per server **"Server ist read-only konfiguriert – alle Tools erlauben"**.
Secrets and destructive tools are never allowed, not even by the switch or an override. **"Empfohlen"**
grants the read tools of every known server in one step, after showing the counts.

Hermes gates every tool that is not annotated `readOnlyHint: true` behind an approval, and Ace's sessions decline
approvals. A grant therefore sets `trust: full` on the server entry unless every granted tool is annotated;
`tools.include` stays the boundary. Grants from before 0.12 are migrated on start.
*Correction (2026-12-23):* Hermes 1.0.8 gates every tool of an `untrusted` server, annotated or not, so a grant of
only annotated tools is refused too. Since then a new grant is `full` unless the user chose *Mit Rückfrage*; older
grants keep their tier until the user clicks. See ADR 0035, addendum 2026-12-23.

### 6. Replay harness

`scripts/ace-replay.mjs` replays generic situations (`server/test/fixtures/ace-replay.json`) against a real model
in Ace's profile in **dry-run** (no tools, hidden sessions, deleted afterwards) and checks the outcome
(`server/src/ace-replay.mjs`). The same evaluation runs offline in the tests.

## Consequences

- Fewer posts; each one has something to tap. The log keeps the silent decisions and says why.
- The defaults hold for every setup and survive edits of the profile files; changing them is a code change.
- Ace can fix local Hermes problems without the terminal, with undo. The CLI's output format is a dependency;
  `hermes-admin.mjs` reads `cron/jobs.json` directly for state and uses the CLI only for writes.
- The FYI patterns are heuristics: a real question phrased like a status line would be silenced. The log shows
  it (`downgraded`), and an `ask` with actions is not affected.
- ~~Not built yet: administration of Agentbox UI's own settings and plugins through Ace, and of the served
  profile's skills.~~ Built in 0.12.1 (addendum, 4).

## Addendum 0.12.1 (2026-12-18): follow-ups from live use

Live use of 0.12.0 showed six gaps. All the fixes are built-in product behaviour, the same in every setup.

### 1. The budget never blocks a question

0.12.0 counted every post against `budgetPerDay`, so older posts used it up and two real questions were dropped
with outcome `budget`: an external send that needed the user's go, and a decision about a feature flag. The
settings text promised "Fragen kommen immer durch".

- Only `propose` and `release` count (`BUDGET_KINDS`), and only they are refused for the budget. An `ask` is
  never refused for the budget. Dedupe and mute rules still apply to it. Quiet hours mute the push only, as before.
- A refused proposal is **held back** (`pending` in `system-bot.json`, at most 30). It is posted as soon as the
  budget allows: the timer wakes at the next local midnight, and raising the budget flushes at once. Before
  posting, the same checks as for a fresh post run again (freshness, mute rules, dedupe). A held-back post older
  than 7 days is dropped. Every drop is logged with the message, so nothing is lost silently.
- Settings shows held-back posts with "Jetzt zeigen" (posts it now, the user's call, no budget) and "Verwerfen".
- The user's budget value is not migrated.

### 2. Learned rules cannot contradict the built-in rules

Ace had learned "the agent holds back the prod deploy pending another person's approval even when told to go
to prod; no need to re-ask" (against `root`) and a rule about one feature flag (noise).

- `learnRule` checks every rule from a run's `learn` before keeping it. First `checkLearnedRule` (heuristics,
  `ace-policy.mjs`): contradictions of `root`, `post-policy`, `admin` and `sources`, and case-specific rules (ids,
  ticket keys, a named card, flag, ticket or job, "this card"). Then the model judge (`ruleJudgePrompt`) in a
  session of Ace's profile **without tools**. A judge that does not answer leaves a rule that passed the
  heuristics in place, marked `unchecked`.
- Rejected rules go into the log (`rule-rejected`) and into `rejected` (the last 20, shown as "Abgelehnte
  Regeln"). Kept rules store their `origin` (event key, title, run or feedback).
- Once (`learnedCheck: 0.12.1`), the rules Ace learned earlier go through the heuristics. User rules are never
  checked: the user is root.
- Settings removes a single rule with one click (`DELETE /api/system-bot/rules/:id`).

### 3. Relay the user's words verbatim

Ace had relayed "go all the way to production" as "partner manager approved, proceed to production".

- New built-in rule `relay`: quote the user's words, never add approvals, names, reasons or facts.
- `relayCheck(text, userTexts, { quote })`: a message that claims an approval (English and German patterns)
  fails when none of the user's own messages contains one. With `quote`, it must contain one of the user's
  messages or sentences word for word.
- Where it applies:
  - **Decisions:** a `send` action that fails is replaced by `The user said: "<their last words>"`, or dropped
    when there are none. The log says `relayFixed`.
  - **The bot token's route:** a message into a card is refused with the reason, so the model can quote and try
    again. When the message is allowed only as a relay (autonomy `normal`, no conversation), the quote is
    required.
  - **The replay evaluator:** cases marked `relay: "verbatim"`.

### 4. Ace administers Agentbox UI

`server/src/agentbox-admin.mjs` follows the model of `hermes-admin.mjs`. The tools (`agentbox_settings`,
`agentbox_plugin`, `agentbox_skill`) are listed and reachable for the bot token only (`BOT_SCOPE`), so
`botAllowed` gates them by autonomy like `hermes_*`. Each change goes into Ace's action log with before → after
and an undo.

- **Settings:** any runtime setting except Ace's own (`systemBot.*`, `models.systemBot`). Today that is
  `models.chat`.
- **Plugins:** through the plugin host's own `PUT /api/plugins/:id`. Ace can switch a plugin on or off and change
  non-secret settings. Secrets are refused, and consent to capabilities is never sent, so a plugin that needs
  consent stays off until the user agrees.
- **Skills of the served profile:** through the library (`setSkillEnabled`, `updateSkill`, `deleteSkill`).
  - An edit stores the previous text of the files it changes.
  - A delete first copies the skill to `<data dir>/system-bot-backups/`, and undo re-creates it from there. The
    library's own undo expires after 15 minutes, which is too short for Ace's log.

### 5. Built-in rules in the UI language

`BUILTIN_RULES` carries `title`/`textDe` (German) and `titleEn`/`text` (English). Both are maintained in the repo.
The app shows the rules in the UI language. The prompt, the SOUL block and `ace-basics` stay English.

### 6. Dry runs without tools

The replay script and the rule judge create their sessions with `toolsets: []`. In Hermes, an explicitly empty
list means zero toolsets and no MCP merge (`gateway/session_policy.py` `_resolve_toolsets`,
`hermes_cli/tools_config.py` `_get_platform_tools`). So these sessions have no board tools, no MCP servers and no
terminal. Normal runs still use the profile's tools. A tool call that still shows up in a replay fails the case.

### Consequences

- A busy day can no longer hide a question. Proposals arrive late instead of not at all.
- Learning costs one extra model call per new rule, and only when the rule passes the heuristics.
- The heuristics are conservative. A generic rule worded like a specific one ("the job nightly_backup …") is
  rejected, and the user can still add it as their own rule.
- The relay check can refuse an honest paraphrase from Ace in a pure relay. That is on purpose: the quote is the
  point.

## Addendum 0.17.4 (2026-12-21): done is done

### Context

A card's task was finished and verified (fix merged, deployed, checked). The agent's last turn ended with "Only
the optional increase of X is still open. Not needed for stability; I only do it on your go." The card went to
Waiting (ADR 0019: the turn ended, nothing pending). Ace decided `ask` with two `send` buttons, "Do X" and "Not
needed, leave it". Neither moved the card: "Not needed" sent a message into the card, which ends Done
(ADR 0007), so the card never reached Done although its task was done.

### Decision

- **New built-in rule `optional-done`** (`BUILTIN_RULES`, so also in every prompt, the SOUL block, `ace-basics`
  and Settings): when a card's task is verified done (thread, agent state, read-only data sources) and only
  optional follow-ups are left (phrased as optional, "only on your go", "nice to have", not needed for the goal),
  Ace moves the card to Done himself (autonomy `normal` and `full`; `cautious` proposes the move) and, in the same
  run, asks about the optional step in one post: one action does it (`send` to the agent), one declines it as a
  `move` to `done`, never as a `send`. A follow-up the goal needs is not optional: the card stays, Ace asks.
- **No new field in the decision format.** A decline is the `move` action every version already parses, so
  older answers and older apps keep working. A "send and then move" (`column` on `send`) was considered and left
  out: the message itself ends Done, so the card would show Doing for the agent's reply and depend on timing.
- **The backend holds the line** (`SystemBot#decide`). A run that moved its card to Done (a `move` to `done`
  recorded under the run, not undone by low confidence) marks its post `closedDone`:
  - **Decline kept in Done:** a `send` to that card whose label or text starts by saying no ("Not needed",
    "No, leave it", "Nein, lass es", `declinesStep`) becomes a `move` to `done` with the same label
    (`keepDoneChoices`). The log says so in the reason. Instructions that merely contain "no need to …" are not
    declines.
  - **Freshness and withdraw:** "the card is done" does not resolve or withdraw a `closedDone` post (`fresh`
    gets `keepDone`, `withdrawResolved` judges each open post on its own). The user writing in the card, the
    agent going on or an archive still do. Older posts about the same card are still withdrawn when it is Done.
- **Buttons:** "Not needed" runs the move as the user (the card stays in Done, nothing is sent). "Do X" sends
  the instruction; the card leaves Done for the reply turn, as for any message (ADR 0007). Both close the post.
  Undo on the post moves the card back.
- **Replay:** cases 11 (`closes: true`) and 12 (`closes: false`). Case 11 passes only with the move to Done, a
  question with an action for the optional step and a decline that keeps Done; case 12 fails when the card is
  moved to Done.

### Consequences

- Finished work leaves Waiting without the user, while the optional step is still one tap away.
- The decline detection is a heuristic on the start of the button. A decline worded otherwise stays a message,
  and the card reopens as before 0.17.4; the replay case shows it.
- With `cautious` the user still moves the card, through the proposed action.

## Addendum 0.20.1 (2026-12-23): finished Chat-tab entries are archived

### Context

With autonomy `full`, Ace judged a Chat-tab entry correctly as done and still did nothing. His log: "Task fully
verified done … no action needed (card_move unsupported for chat-tab entries)". `optional-done` knows one way to
finish, the move to Done. Chat-tab entries have no columns (ADR 0022), so that way does not exist for them, and no
rule said that the archive (ADR 0026) is their Done, although `card_archive` works for them from autonomy `normal`
on. The user had to add a rule of their own as a stopgap.

### Decision

- **New built-in rule `done-archive`** (`BUILTIN_RULES`, right after `optional-done`, so in every prompt, the SOUL
  block, `ace-basics` and Settings). A separate rule instead of a wider `optional-done`: the outcome differs (an
  archive and no post, against a move plus a question), it has gates of its own, and `optional-done` stays
  unchanged for board cards. The rule: a Chat-tab entry (`chatTab: true` in the run's context) whose task is
  verified done, with only optional steps or jobs and checks left that deliver their result to the inbox
  themselves, is archived by Ace with `card_archive` (autonomy `normal` and `full`: an `act`, logged with undo,
  never a post; `cautious`: a proposal with the action `archive`).
- **Gates:** not while one of the entry's own agents or background jobs still runs, a question or approval to the
  user is open in it, or the user wrote in it within the last 30 minutes. They are part of the rule text; the
  backend does not enforce them (the token may archive at `normal`, as before). An archive is undoable from Ace's log,
  and new activity in the entry brings it back.
- **Board cards are not archived by this rule.** They go to Done (`optional-done`); the board's own archive rules
  (ADR 0026, 0028) stay as they are.
- **Access:** no change needed. `card_archive` calls `PUT /api/sessions/:id/archive`, which takes Chat-tab entries
  too and is allowed for the bot token at `normal` and `full` (`system-bot-access.mjs`, now covered by a test).
- **Replay:** cases 15-19 (`archives`, and `autonomy` per case). 15: a finished entry with `agent.done` is archived
  as an `act` (the live "silent" answer fails); 16: the same at `cautious` is a proposal; 17-19 (its agent still
  runs, a question is open, the user wrote 6 minutes ago): any archive or move fails.

### Consequences

- Finished chats leave the Chat tab without the user and without a post; the log keeps the archive with undo.
- The gates rely on the model reading the context (`running`, `agents`, `openRequests`, `userSaidLast`). A
  wrongly archived entry comes back with its next activity or through undo.
