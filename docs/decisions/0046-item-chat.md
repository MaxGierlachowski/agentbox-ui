# 0046 – A plugin item's own chat (Mails: one chat per thread)

- Status: accepted
- Date: 2026-12-23
- Builds on: [0015](0015-plugin-host.md) (plugin host), [0030](0030-plugin-chat-lifecycle.md) (chats a plugin opened),
  [0045](0045-detail-open-modes.md) (how a detail opens)

## Context

Mails (0.5) handed a thread to Hermes with *Mit Hermes erledigen*: a prefilled chat in New Task on the board, linked
from the card. The work then happened somewhere else: the mail on one side, a board chat with a long pasted prompt on
the other, the draft in the mail not following what was agreed in the chat. A feedback box with *Neu generieren* was
a second, weaker way to talk to Hermes about the same mail.

The thread's detail should be the place where the work happens: the context (summary, actions, draft, messages) and a
chat with Hermes about exactly this mail, in one view.

## Decision

**A generic host feature, not a Mails special case.** A plugin with the new capability `hermes.chat.embedded` can
return a `chat` section in an item's detail. The host keeps one chat per item (`plugin:item` → session id in
`data/plugins/chats.json`, next to the chats of ADR 0030) and routes messages through
`POST /api/plugins/:id/items/:item/chat`. The capability is new (not part of `hermes.chat`) because it is a different
promise: `hermes.chat` was granted as "start visible Hermes chats"; these chats are hidden and run on the user's
message without a draft step. Existing installs therefore ask again (the plugin waits in `consent` after the update).

**The chat is a real, hidden Hermes session.** `session.create` with `hidden: true` (the gateway's canonical sessions
contract) keeps it out of every list the backend builds from the store (board, search, archive, Ace's views), so
there is no second filter to forget. Messages go through the backend's normal send path, so streaming, files, voice,
stop, approvals and questions, the inbox and push work as in every chat, with no weaker approvals. Its card is
broadcast as SSE `item-chat` (not `session`): older clients ignore it and never put it on the board. Board tools (the
tool token of chats and Ace) get 404 for it and do not see its inbox entries. Inbox entries and pushes carry the item
(`itemChat`, `plugin`, `pluginItem`, `#/plugin:<id>/<item>`); a push names the plugin, never the item.

**What Hermes is told: composed by the plugin.** `chatCompose(ctx, { item, text, go, input, first })` returns what
the user sees (`display`: their words, "Go: 2 Aktionen") and what Hermes gets besides (`context`). The message
carries both, the context between `<<<agentbox-context … agentbox-context>>>`; the thread shows only `display`, the
context folded under it. Mails sends the rules, the summary, the actions with ticks and feedback, the current draft
and the thread (untrusted, between its markers) first, and later only what changed since (a hand-edited draft, ticks,
feedback, a new message in the thread).

**How Hermes changes the draft: an update block, not a tool.** An answer may end with one fenced
` ```agentbox-update ` JSON block (`{"draft": {…}, "actions": [{ "id", "status", "note" }]}`). The backend parses it
after the turn (`shared/item-chat.ts`), strips it from what clients show (also while it streams) and hands the parsed
blocks to the plugin's `chatChanged` (`updates`). Mails checks every field (strings only, a To with an address, known
action ids and statuses), applies the draft as a new version marked *Von Hermes geändert* with *Rückgängig*, and
shows a note when a block could not be read; a broken block changes nothing.

We chose the block over a narrow tool (e.g. an MCP tool `mail_update_draft`) because:
- it needs nothing in Hermes: no tool registration per profile, no MCP server to keep in sync, no tool call that could
  run in a different session than the chat it belongs to;
- it arrives exactly once per turn with the answer, which is the moment the user reads it; a tool could change the
  draft in the middle of a turn while the user edits it;
- it is plain text: a model that cannot or will not write it just answers, and a malformed block is an error we show,
  not a failed tool call that derails the turn;
- it cannot do more than the plugin allows: the plugin applies only fields it knows, and sending stays a user action
  (Hermes is told never to send, forward, delete, trash or mark as spam; the block has no such field).

**Edits survive.** The client keeps every unsent edit of an item (draft fields, ticks, feedback, typed text) with the
server value it started from (`app/src/lib/item-edits.ts`), per item while the app runs. A new revision keeps an edit
when the server's value of that field is unchanged, settles it when the server now has it, and shows a conflict (*Neue
übernehmen* / *Meine behalten*) when the server changed the same field. Nothing is overwritten silently. This applies
to every plugin detail, not only to items with a chat.

**Layout.** With a `chat` section the detail is: header (title, subtitle, the `quick` buttons), the other sections as
a context area that folds to one line (`summary`), and the chat with its composer pinned to the bottom. Open at first;
Go or the first message folds it; after that the user's choice counts (per item, while the app runs). With a chat the
context area takes at most half the height and scrolls, so the chat is never squeezed; on a phone it folds while the
keyboard is up.

**Card state.** The plugin hears `started` / `message` / `turn` with `running`: Mails shows the card in *Doing* while
Hermes works in the chat and *Waiting* (*Hermes hat geantwortet*) when it is the user's turn, never Done by itself.

**Older data.** A thread with a board chat from *Mit Hermes erledigen* keeps it, linked as *Früherer Chat auf dem
Board*; its own chat starts empty. The old actions stay for older clients.

## Consequences

- A new message in an item's chat runs Hermes with tools at once (no draft step). The mail is still marked untrusted
  inside the context, and approvals are the same as in any chat; this is why the capability asks again.
- The hidden flag and the update block depend on the real gateway honouring `hidden` and on models writing the block;
  both need checking against a real Hermes after deploy (listed in the release notes of this change).
- `chatCompose` adds a hook; plugins without it are unchanged. Plane does not use it.
