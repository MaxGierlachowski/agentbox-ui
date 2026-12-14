# 0028 – Archive on the board

- Status: accepted (extends [0026](0026-snooze-and-archive.md)'s archive from the Chat tab to the board; snooze
  as in [0026](0026-snooze-and-archive.md) / [0027](0027-snooze-in-the-chat-tab.md))
- Date: 2026-12-14

## Context

Done only grows: interactive chats go there by hand and stay, cron mirrors and finished runs pile up. Snooze
(ADR 0026) is for cards that come back at a time; a card that is finished should just leave. The Chat tab already
has that: archive an entry, the filter shows it again, new activity brings it back, the Hermes session stays.

## Decision

- **Same archive as the Chat tab.** A board card can be archived the way a feed entry is: the mark is agentbox-ui
  state (`data/board.json` `archived: { id: { at, msgId } }`), Hermes' session is neither changed nor deleted.
  One store class (`Archives`, `server/src/archive.mjs`) keeps the marks of both, like `Snoozes`: a feed entry's
  mark in `quick-chat.json`, a card's in `board.json` (`storeOf`). `QuickChats` lost its own archive methods.
- **Where.** *Archive* on hover or keyboard focus of a card (desktop, the Chat tab row's pattern), the card's
  context menu, the archive button in the thread's header, the long-press sheet on a phone (which now holds
  *Snooze until …* too, for cards and feed entries alike). Drafts are not archived; they are deleted.
- **All of Done at once.** Done's header has *Archive all N*: the cards shown there (not snoozed or archived
  ones, only what is loaded), in one call `POST /api/board/archive { ids }`. No confirmation dialog: the toast
  "N archived" has *Undo* (`POST /api/board/restore { ids }`, one call too).
- **Out of the board's pages.** Archived cards are left out of `GET /api/sessions` in SQL (like Chat-tab sessions),
  so a big archive never thins out a page; the first page carries `archivedCount`. `GET /api/board/archive`
  (latest archived first, keyset cursor; the app loads the newest 200) lists them for the filter.
  `PUT` / `DELETE /api/sessions/:id/archive` archives or restores one; cards carry `archivedAt`; the SSE event
  `board-archive { count }` follows every change (also one through activity), cards come as `session`.
- **The filter.** *Archived (N)* in the board's toolbar (on a phone in the header once there are any), per device
  (`hk_prefs` `showBoardArchived`), off by default. With it on, archived cards show dimmed at the end of their
  column with *Restore*. Column counts and *Archive all* leave them out.
- **Back on new activity**, the rule of ADR 0026 (`wakesOn`): a new message after the one that was last when it was
  archived, once Hermes' turn is over, or something that needs you (an approval, a question, an agent's
  permission). The DB poll pushes the card, `toCard` drops the mark.
- **Archive and snooze exclude each other** (as in ADR 0027): archiving a snoozed card ends the snooze (*Undo*
  snoozes it again), snoozing an archived card restores it.
- **Still reachable.** An inbox entry, a push or a search hit opens an archived card's chat (`GET /api/sessions/:id`
  answers as before); the thread's header shows *Restore*.
- **Board and Chat tab stay apart (ADR 0022).** The board's archive never holds a feed entry and its count never
  counts one; the batch calls skip Chat-tab sessions and drafts.

## Consequences

- Losing `board.json` brings every archived card back (and drops columns and snoozes, as before).
- The filter shows the newest 200 archived cards; older ones are found by search.
- *Archive all* takes the loaded Done cards; with a long Done column, older pages need scrolling first (or a second
  click once they loaded).
- The app keeps archived cards apart from the board's (`boardArchive`); an archive request in flight wins over
  answers sent before it (a thread refresh), so a quick second click restores instead of archiving again.
