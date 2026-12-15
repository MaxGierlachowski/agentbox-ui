# 0030 – Plugins hear what happens to the chats they opened

- Status: accepted (extends [0015](0015-plugin-host.md)'s `hermes.chat`; keeps [0022](0022-chat-tab-apart-from-the-board.md))
- Date: 2026-12-15

## Context

`ctx.hermes.chat` ([ADR 0015](0015-plugin-host.md)) opens a prefilled draft in New Task and returns its id; from
then on the plugin knows nothing about it. A ticket plugin (Plane) has to keep its tracker up to date with the
work: the item goes to *In Progress* when the user starts the chat, gets a short summary comment when Hermes
finishes an answer, and goes to the done state when the user moves the chat to Done. Polling the board from a
plugin is not possible (no API for it) and would leak every chat of the user to every plugin.

## Decision

1. **Capability `hermes.chat.events`** (requires `hermes.chat`) and an optional hook
   `chatChanged(ctx, event)`. A plugin hears only about chats **it opened itself** with `ctx.hermes.chat`;
   the host records the owner when the chat is created (`data/plugins/chats.json`, at most 1000, oldest first
   out). Without the capability, or without the hook, nothing is delivered.
2. **Events** (`event.event`):
   - `started`: the user sent the draft; it is a Hermes session now (`sessionId`).
   - `turn`: the chat was busy and is idle again (Hermes finished an answer; busy as on the board: running,
     pending approvals or questions, busy agents, a usage limit). Carries `lastAssistantText` (the last
     assistant message, at most 20 000 characters) and `finishedAt`.
   - `column`: the chat moved to another board column (`column`: `new`, `doing`, `waiting`, `done`).
   - `archived`: archived or restored on the board (`archived`).
   - `deleted`: the draft was discarded (the chat id is forgotten afterwards).
   Every event carries `{ chatId, sessionId, event, column, running, archived, title? }`. `chatId` is what
   `ctx.hermes.chat` returned (the draft id); `sessionId` the session once started.
3. **Derived from the cards the backend pushes anyway.** Whenever a board card of an owned chat is pushed,
   the host compares it with the last state it saw (column, busy, archived) and emits one event (archived
   before turn before column). The last state seen is persisted, so a backend restart does not lose or repeat
   a finished turn; a chat seen for the first time (opened before this version) emits nothing.
4. **Delivery is at least once, the plugin makes it idempotent.** A hook may run again for the same turn
   (two pushes in a row, a restart between push and save). Plane keys its summary comment by chat and answer
   text (`turn:<chatId>:<hash>`, also sent as the comment's `external_id`, which Plane rejects twice with 409).
5. **Plugin chats stay board chats.** A plugin's chat is a draft in New Task and then a normal board card; it
   never becomes a Chat-tab entry ([ADR 0022](0022-chat-tab-apart-from-the-board.md)), and events are derived
   from board cards only.
6. **What a plugin may do with an event** is what it may do anyway: write to its own hosts, `ctx.hermes.complete`
   (for Plane: the summary comment, with the answer as untrusted input), inbox entries. Each automatic write
   leaves an inbox entry, grouped under the plugin's name.

## Consequences

- Plugins can mirror the state of a chat to an outside system without seeing other chats.
- The board's push path calls into the plugin host for owned chats only (a map lookup for every other card).
- The answer text of a plugin's own chat reaches that plugin (that is the point); the consent dialog says so
  ("follow how its own chats go on: started, column, answer finished").

## Alternatives considered

- **A board API for plugins (list sessions, read messages):** far more than a ticket plugin needs, and it
  would expose every chat.
- **Hermes-side hooks (a Hermes plugin):** would tie the plugin to a companion in Hermes and miss the board's
  own state (columns, archive).
- **Polling `findChat`:** tells whether a chat exists, not whether a turn finished.
