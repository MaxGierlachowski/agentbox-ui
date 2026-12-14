# 0026 – Snooze on the board, archive in the Chat tab

- Status: accepted; the exclusion of snooze in the Chat tab is superseded by [0027](0027-snooze-in-the-chat-tab.md);
  archive on the board: [0028](0028-archive-on-the-board.md)
- Date: 2026-12-14

## Context

A card that only needs attention later ("tomorrow at 09:00") stays on the board until then and is in the
way. Gmail solves this with snooze: the mail leaves the inbox and comes back at its time, or earlier when
someone answers. The Chat tab (ADR 0022) has the same problem the other way round: answered quick questions
pile up in the feed, but the sessions must stay (they are Hermes' history, and a thread may go on).

## Decision

**Snooze (board cards, drafts too).**

- A card can be snoozed until a time: quick picks like Gmail's ("later today" 18:00 or in three hours,
  tomorrow 09:00, later this week, next Monday 09:00) or a date and time of your own. The device computes
  the time in its own time zone and sends an absolute time (`PUT /api/sessions/:id/snooze { until }`, unix
  seconds, at most a year ahead); `DELETE` ends it. Where: the card's context menu (right click), the clock
  in the thread header, a long press on a card on the phone. The desktop picks date and time in its own
  small calendar (WKWebView has no `datetime-local`), phones use the platform's picker.
- Stored in `data/board.json` (`snoozed: { id: { until, at, msgId } }`), agentbox-ui state like a manual
  column; Hermes is not told. Cards carry `snoozedUntil`. Snoozed cards come with the first page of
  `GET /api/sessions` (like pinned cards), so the board can count them.
- **Hidden by default.** The board's toolbar has a filter "Snoozed (N)" (on a phone in the header once
  there are any); it is a setting of the device (`hk_prefs`), off by default. With it on, snoozed cards
  show in their column with "until Tue 09:00".
- **Coming back.** One timer for the next due snooze; at start every snooze that fell due while the backend
  was down ends at once. A card that comes back is marked "back" (`returned`, `returnedAt` on the card)
  until it is opened, sorts by the time it came back (so it is on top of its column, after cards that wait
  for an answer) and gets an inbox entry (kind `snooze`) and a push under "done" that open the chat.
- **New activity ends a snooze early**, like a new reply in Gmail: a new message after the one that was the
  last when it was snoozed, once Hermes' turn is over, or anything that needs you now (an approval, a
  question, an agent's permission). A chat that merely keeps running does not: snoozing a busy card waits
  for its answer. No extra inbox entry then; the activity has its own.

**Archive (Chat-tab entries).**

- An entry (message and thread) can be archived: on hover on the desktop, by a long press on a phone, and in
  the open thread's header. A toast offers "Undo". `PUT /api/quick/:id/archive`, `DELETE` restores.
- Stored in `data/quick-chat.json` (`archived: { id: { at, msgId } }`), so every device sees the same
  feed; the Hermes session is neither changed nor deleted. Feed entries carry `archivedAt`; the app filters.
- The feed's toolbar has a filter "Archived (N)", per device and off by default. With it on, archived
  entries show dimmed with "Restore".
- New activity in the thread (same rule as for snooze) brings an archived entry back into the feed.
- ~~Snoozing Chat-tab entries is not done (the API answers 409): the feed has no columns to come back to,
  and an answered question is archived, not postponed.~~ Superseded by [ADR 0027](0027-snooze-in-the-chat-tab.md):
  Chat-tab entries can be snoozed too.

## Consequences

- Both are UI state of this agentbox-ui: other clients of Hermes (Slack, the desktop app) still show these
  sessions. Losing `board.json` / `quick-chat.json` brings every snoozed card and archived entry back.
- The board counts only snoozed cards it has loaded; that is all of them, since they come with the first page.
- The timer is in the backend, so a card comes back on time even when no device is open; with push on, the
  phone is told.
