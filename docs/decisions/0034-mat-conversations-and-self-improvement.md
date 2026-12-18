# 0034 – Talking to Mat, and Mat improving himself through Hermes' background review

- Status: accepted, amended by [0035](0035-mat-least-privilege-own-memory.md) (extends [0032](0032-system-bot.md); keeps [0022](0022-chat-tab-apart-from-the-board.md))
- Date: 2026-12-17

## Context

With [0032](0032-system-bot.md), a reply to one of Mat's posts became a normal Chat-tab chat in your own
profile. The post was its context, but Mat himself was gone: he did not answer, could not act on what you
said, and only learned through a short feedback run that wrote a rule into our own list. Hermes already has
a way for an agent to get better from its conversations, the **background review**. We read the agent
source (read only):

- `agent/turn_finalizer.py` (`_mirror_turn_to_memory`) starts a review after a turn when the turn is due
  for a memory review (every `memory.nudge_interval` user turns, default 10) or a skill review (every
  `skills.creation_nudge_interval` tool iterations, default 10, needs the `skill_manage` tool). It skips
  the review only when the turn sets `skip_background_review`. Hidden gateway sessions do not.
- `auxiliary.background_review.enabled` defaults to on. Only safe workers and finite turns switch it off.
- Writes from the review go straight to `memories/MEMORY.md` (entries separated by `§`) and to
  `skills/<name>/SKILL.md`. With `memory.write_approval` or `skills.write_approval` on, they are staged for
  a human instead. Both are off by default.
- Skills the review writes are recorded in `skills/.usage.json` with `created_by: "agent"`. A patch bumps
  `patch_count` and `last_patched_at`. Switched-off skills are listed in `skills.disabled` in `config.yaml`.
- A review can be started on purpose: the gateway's `slash.exec` with `/refine <focus>` calls
  `_spawn_background_review(explicit=True, …)`. It bypasses the interval and the enabled switch, and
  refuses while the session's turn is still running.

## Decision

1. **A reply is a conversation with Mat.** The first reply to a post opens a hidden gateway session in
   Mat's profile (`<profile>-mat`, his token and board tools). The first turn holds the post, its event,
   the card, the decision with reason and confidence, the actions taken, his autonomy and the rules, then
   your text. Follow-up replies go into the same session (`[Agentbox UI · reply to Mat]` plus your text).
   If the gateway lost the session, a new one starts with the conversation so far. The conversation is
   kept per post in `data/system-bot.json` (`convos`, at most 100 with 200 messages each). It is never a
   board card and never a chat in your profile.
2. **He answers under his name and can act.** His answer shows in the post's thread as a note from Mat.
   Actions he takes there go through the same token, autonomy, guardrails, action log and undo as his
   decision runs. A conversation turn waits for a running decision run, so each action belongs to exactly
   one run and one post. While he answers, the thread and the Chat-tab row say "Mat antwortet …". A second
   reply during that time is refused (409).
3. **"Als normalen Chat fortsetzen" stays, as a choice.** A toggle above the composer hands the post over
   to a normal Chat-tab chat in your profile, as before, with the conversation so far as context. It is
   never the default. Attachments only go with the handoff.
4. **Self-improvement is Hermes' own.** Once Mat is on, the backend writes these keys into
   `<profile>-mat/config.yaml`, idempotently, keeping comments, never in the served profile:
   `memory.memory_enabled: true`, `memory.nudge_interval: 2`, `memory.write_approval: false`,
   `skills.creation_nudge_interval: 6`, `skills.write_approval: false`,
   `auxiliary.background_review.enabled: true`. The short intervals fit a bot with few, short turns. The
   write gates are off because the review runs headless; you see and undo the result in Settings.
5. **A review after every conversation turn and every feedback run.** After Mat answered and after a
   feedback run (undo, Yes, Keep, Later, your own move after his), the backend calls `/refine` on that
   session with a focus: when to involve you, which actions you want done without asking, what you
   corrected. A busy session is retried up to four times. Each review is a log entry (`review`).
6. **Rules stay the explicit layer.** The rule list (his and yours) still goes into every prompt and is
   what you edit directly. Memory and skills are what he works out himself.
7. **Settings → Mat shows what he learned:** *Skills von Mat* lists the skills his reviews created or
   patched (readable text, switch on or off through `skills.disabled`, remove = moved to
   `skills/.archive/`), plus the count of skills cloned from your profile. *Gedächtnis* lists the entries
   of his `MEMORY.md`, each removable. Routes: `GET`/`PUT`/`DELETE /api/system-bot/skills/:name`,
   `DELETE /api/system-bot/memory/:id` (owner token only).

## Consequences

- Each conversation turn costs a second, short model call for the review, in Mat's model.
- A running Hermes agent in his profile keeps its memory in memory and may write `MEMORY.md` back over a
  removal made in Settings. Remove again if it comes back, or add a rule.
- In the fallback mode (no own profile) conversations still run, but no config is written and Settings
  shows no skills or memory.
- The proof test (`server/test/system-bot-run.test.mjs`, "learning") stands in a fake review for the
  real one: reply "don't ask, just move it to Done" → session in `default-mat` → review writes memory and
  a skill → the next similar event is reported, not asked.

## Later

- Show the review's own summary in the log; staging writes for approval in Settings instead of turning
  the write gates off.
- Let Mat start a conversation himself (a follow-up question after a day).
