# 0032 – The system bot "Mat": hears every event, has its own learning profile, acts with undo

- Status: accepted, extended by [0034](0034-mat-conversations-and-self-improvement.md), amended by [0035](0035-mat-least-privilege-own-memory.md) (his profile: read-only data sources, own memory and skills) (extends [0031](0031-board-tools-for-chats.md); keeps [0020](0020-other-profiles-on-the-board.md), [0022](0022-chat-tab-apart-from-the-board.md), [0026](0026-snooze-and-archive.md), [0028](0028-archive-on-the-board.md))
- Date: 2026-12-17

## Context

The board, the chats, the Paseo agents and the inbox each tell you what happened, but nobody connects the
dots: a card that is finished still sits in Doing, an agent waits for a permission nobody saw, a cron run
reports the same harmless thing every night, a card has waited for a week. An earlier attempt (a branch
never merged) let automation runs post into the Chat tab with a marker line in their reply
(`[chat:critical …]`), a `POST /api/quick/promote` endpoint, a `promote` CLI and a separate cleanup service.
That put the decision into every single job prompt and covered only cron and webhooks.

The wish: one assistant that hears everything, decides by itself whether you need to know, does the small
things itself, says what it did, can always be undone, and gets better from your reactions. Visible as a
person with a name (default **Mat**); internally neutral (`system-bot`).

## Decision

1. **One event bus** (`server/src/events.mjs`). Every source publishes into it: column changes of a card
   (with who did it: user, `mcp`, `system-bot`), finished or stuck chat turns, Paseo agents (done, error,
   usage limit, permission), every inbox entry (cron, webhook, `notify`, plugins, an expired snooze), and a
   sweep for cards waiting longer than `idleHours`. An event has a kind (`column`, `turn`, `agent`, `inbox`,
   `idle`), a key (`card:<id>` or `<source>:<group>`), title and text (clipped).
2. **Mat's queue** (`server/src/system-bot.mjs`), in the backend, not in the model:
   - **Triage:** off → nothing; its own sessions, posts and actions → dropped (*loop protection*: Mat never
     reacts to itself; events it caused carry actor `system-bot`); a kind switched off → dropped.
   - **Debounce and bundling:** events of one key wait `debounceSeconds` (45) and go out as one run.
   - **Signature:** column, last message, agent states, open requests and the event contents; unchanged
     since the last run → no model call (*unchanged* in the log).
   - **Serial:** one run at a time. The queue is persisted (`data/system-bot.json`) and survives a restart;
     entries older than 6 h are dropped instead of run (*stale*).
3. **Its own Hermes profile per served profile**, `<profile>-mat` (e.g. `default-mat`), created through the
   gateway (`profiles.create`, cloned from the served profile's config and credentials, own SOUL introducing
   it as Mat, own memory and skills). Runs are hidden gateway sessions in that profile, so they never show in
   the served profile's state.db, never become cards, never appear in the Chat-tab feed as sessions and never
   in the inbox. If the profile cannot be created the bot runs in **fallback mode** (sessions in the served
   profile, excluded from the board by id; Settings say why; retried hourly).
4. **Board tools via ADR 0031, isolation kept.** The bot profile gets the same built-in MCP entry; its
   discovery file (`<bot home>/agentbox-ui-mcp.json`) points at the served board, with its own token
   (`data/system-bot-token`) and the served profile's name. It reaches exactly the board it works for, no
   other profile's.
5. **The decision is JSON** the backend validates (`parseDecision`):

   ```json
   {"involve": "silent|report|ask", "message": "…", "cardId": "…",
    "proposal": {"action": "move|archive|snooze", "column": "done", "minutes": 180} | null,
    "learn": ["…"], "confidence": 0-100, "reason": "…"}
   ```

   *silent* = only the log; *report* = it did something and says so; *ask* = you decide. Fenced or bare
   JSON; the last `{"involve" …}` object wins; confidence 0–1 is read as a fraction; anything invalid is
   *bad-answer* in the log and nothing else happens.
6. **It acts itself, under guardrails.** Writes go through the MCP tools with the bot token. The backend
   checks every request (`botAllowed` in `server/src/system-bot-access.mjs`) against the **autonomy**:
   *cautious* = read only (it can only ask); *normal* (default) = move, archive, snooze, create drafts;
   *full* = also start cards, write into threads, stop turns, start chats. Never, at any level: deleting,
   pairing, devices, plugins, library, files, `notify`, push or settings (403, logged as *refused*). Its
   prompt adds: nothing external, no secrets, payments or production writes without asking. Approval
   requests in its own runs are denied automatically and logged; it does not answer clarify prompts with
   anything but "decide yourself".
7. **Every action logged with undo.** Each allowed write is recorded on response (`actor: system-bot`,
   kind, card, before-state). Moves, archive / restore and snooze / wake up can be undone from its post or
   Settings (back to the state before); sending, stopping, drafts and new cards are logged but not undoable. Moves are column overrides with `by: 'system-bot'`. **Low confidence** (below
   `minConfidence`, 70 %): its actions of that run are undone at once and the post becomes a question with
   the same proposal.
8. **Chat tab, only when needed.** A post (`sysbot:<uuid>`) shows under its name and tile with a
   *System-Bot* / *Frage* badge, what it did, the card (opens it) and buttons: **Undo** on a report;
   **proposal / Keep / Later** (Later = snoozed 3 h) on a question. A reply in its thread is a conversation
   with Mat in his profile ([0034](0034-mat-conversations-and-self-improvement.md)), never a board card. Limits before a post: daily budget
   (`budgetPerDay`, beyond that only the log), a pause per key (`pauseMinutes`, questions pass), no repeat
   of the same message within `dedupeDays`, quiet hours mute the push only. Push category *systemBot*.
9. **Learning from feedback.** Undo, a reply, *Yes*, *Keep*, *Later* and a manual move of a card it moved
   become feedback events; a short feedback run (always silent) turns them into rules.
   Rules (its own and yours) are listed and editable in Settings and go into every prompt. Since
   [0034](0034-mat-conversations-and-self-improvement.md) Hermes' background review also runs after his
   conversations and feedback runs and writes his memory and skills, shown and editable in Settings.
10. **Settings → Mat** (`GET`/`PUT /api/settings`, `server/src/settings.mjs`, `data/settings.json`): on/off
    (**default off**), name (one place, default "Mat"), its model and the default model for new chats,
    autonomy, the event kinds, idle hours, budget, debounce, pause, dedupe, minimum confidence, quiet hours;
    profile status, rules, memory, the action log with undo and the run log (last ~100).

## Consequences

- Nothing changes until Mat is switched on. Off, the event bus still runs but offers nothing.
- The backend writes one more Hermes profile per served profile (through the gateway, never by touching
  Hermes' files directly) and `data/settings.json`, `data/system-bot.json`, `data/system-bot-token`.
- In fallback mode MCP writes of the bot cannot be told apart from a chat's (`by: 'mcp'`); its own action
  log still has them.
- The profile's other tools (its skills, other MCP servers it was cloned with) are bounded by its prompt and
  the auto-denied approvals, not by the backend. The board is the only place the backend enforces limits.
  *Superseded by [0035](0035-mat-least-privilege-own-memory.md): only granted read tools, outward toolsets off,
  his own memory and skills.*
- If another backend serves the same bot profile, the last one to start owns its discovery file.

## Alternatives considered

- **Marker posts from job prompts and a promote endpoint (the old branch):** every job would need to know
  the rules; nothing for board, chats or agents; discarded together with `/api/quick/promote` and the CLI.
- **Rules in code instead of a model:** cannot judge whether a finished agent means the card is done.
- **Running in the served profile:** its runs would land in the user's state.db and memory; kept only as
  the fallback.
- **The model posts freely:** limits in a prompt are advice; budget, pause, dedupe and autonomy are enforced
  by the backend.

## Later

- Phase 2: learning from ignored posts (no reaction within a day), a daily digest post, per-key autonomy, rules with scope (a project, a cron group), tools for
  plugins (e.g. drafting a mail reply). (Replies in his own thread: done in [0034](0034-mat-conversations-and-self-improvement.md).)
