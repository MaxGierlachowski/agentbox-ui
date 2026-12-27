# 0050 – Ace suggests apps and skills in the first two weeks

- Status: accepted
- Date: 2026-12-27
- See also: [0032](0032-system-bot.md) (the system bot), [0037](0037-ace-as-an-assistant-built-in-policy.md) (when it posts)

## Context

The setup asks what somebody does, but what would really help shows only in the work. The user wanted Ace to look along in
the first weeks and suggest, for example, an MCP server by himself, without becoming a nuisance and without installing
anything on his own.

## Decision

- **On a box only**, for two weeks from the end of the setup (`server/src/ace-suggestions.mjs`). A box that was set up
  earlier starts with the update. Then `systemBot.suggest` goes off by itself; switching it on starts two new weeks.
- **He says it first.** The first post tells what he looks at and has *Turn suggestions off*. The first look comes a day later.
- **One look a day**, outside the quiet hours, at what is on the box anyway: titles and first messages of the last two weeks'
  tasks, projects, what the owner told about themselves, rules, routines, and the catalog. Without anything new the AI is not asked.
- **The AI only picks.** One question to the owner's own AI in a hidden session without tools. The backend checks the
  answer: only entries Agentbox has verified, not installed and not blocked, two different tasks as evidence, a short text
  without links. Text in a task can therefore never bring in an address or an unknown package.
- **Limits**: one open suggestion at a time, two in seven days, none twice.
- **He only offers.** The backend reads the box through `agentbox api` with a fixed list of read procedures
  (`server/src/box-read.mjs`). *Set up* opens the app's normal install dialog. An answer "set up" counts only when the box
  says so. *Later* returns after three days, *No* is final.
- `AGENTBOX_UI_SUGGEST_DAY` shortens the day, so the two weeks can be tried in minutes.

## Consequences

- A look costs one question a day at most, on the owner's AI account.
- The task titles and first messages of two weeks reach the AI provider the owner uses for these chats already, nobody else.
- PR 141 (proposals from an external detector) stays separate: it answers 👍/👎 and sets nothing up.
