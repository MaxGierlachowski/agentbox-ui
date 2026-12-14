# 0027 – Snooze in the Chat tab

- Status: accepted (supersedes the "no snooze in the Chat tab" point of [0026](0026-snooze-and-archive.md))
- Date: 2026-12-14

## Context

ADR 0026 left snooze out of the Chat tab: the feed has no columns to come back to, and an answered question
is archived, not postponed. In use, a quick question often needs a follow-up later ("ask again tomorrow
whether the parcel arrived"): archiving loses it, leaving it in the feed keeps it in the way. Gmail's answer
is the same as on the board: snooze it, and it comes back on top.

## Decision

- **Same picker, same picks.** A feed entry is snoozed with the board's component and quick picks (later
  today, tomorrow 09:00, later this week, next week, a date and time of your own). Where: *Snooze* next to
  *Archive* on hover (desktop, a menu under the button), *Snooze until …* in the long-press sheet (phone,
  opening the snooze sheet), the clock in the open thread's header.
- **Stored with the feed.** `data/quick-chat.json` keeps `snoozed: { id: { until, at, msgId } }` and
  `returned: { id: { at, until, reason } }` next to `archived`, so all Chat-tab state is in one file and
  `board.json` stays the board's. The `Snoozes` class (`server/src/snooze.mjs`) runs over both stores with
  **one timer** for the next due snooze of either; `storeOf(id)` puts a feed entry's snooze in quick-chat.json.
  Catching up after a restart, `wakesOn` and the "back" mark's TTL are shared.
- **API.** `PUT /api/quick/:id/snooze { until }`, `DELETE` ends it / drops "back" (only feed entries, else
  404). `PUT /api/sessions/:id/snooze` no longer answers 409 for them; it does the same and also returns the
  feed entry (`item`). Feed entries carry `snoozedUntil` / `returnedAt` (like cards). Snoozed and returned
  entries come with the feed's first page whatever their age, so the filter counts them and one that came back
  is loaded.
- **Hidden by default.** The feed's toolbar has *Snoozed (N)* next to *Archived (N)* (per device, `hk_prefs`
  `showQuickSnoozed`, off by default). With it on, snoozed entries show dimmed with "until Tue 09:00",
  *Unsnooze* and *Reschedule*.
- **Coming back.** At its time (or earlier on new activity, the board's rule: a new message after the one
  that was last once Hermes' turn is over, or something that needs you) the entry is back in the feed, marked
  *Back* until its thread is opened, and sorted by the time it came back: at the feed's newest end, right above
  the composer (the feed's "top", since it reads bottom up like a chat); its time then shows with its day.
  At its time an inbox entry (kind `snooze`, "back in the Chat tab") and a push (`#/chat/<id>`) open the thread
  in the Chat tab.
- **Archive and snooze exclude each other.** Snoozing an archived entry restores it (it comes back at its time,
  not into the archive); archiving a snoozed entry ends the snooze and drops a "back" mark. *Undo* in the toast
  puts back the state before (an archive of a snoozed entry is undone by snoozing it again).
- **Board and feed stay apart (ADR 0022).** A snoozed or returned Chat-tab session is never a board card, also
  not with the board's filter on, and a board card never shows in the feed.

## Consequences

- Losing `quick-chat.json` brings every snoozed feed entry back (and drops the archive), as before for archived
  ones.
- One code path and one timer for both kinds of snooze; the wake handler only differs in the inbox text and the
  push's link.
