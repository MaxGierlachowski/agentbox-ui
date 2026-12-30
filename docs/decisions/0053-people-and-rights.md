# 0053 – The people of a box: rights, whose a card is, who did what

- Status: accepted
- Date: 2026-12-30

## Context

An agentbox can have several people with roles. agentbox knows who they are, signs them in and holds roles and rights
(its ADR 0025). This backend serves the board, chats, inbox and push, so it has to decide for every request and every
live event whether it is for this person, and to remember who created, wrote and answered what. Without a box there is
still one person, and nothing may change for them.

## Decision

- **Who is asking.** With `AGENTBOX_UI_MEMBERS=1` (proxy mode only) every request needs `X-Agentbox-Actor`, set by
  agentbox: id, name, role, rights, projects, device. Missing or broken means `401`. The tokens of the agent's own tools
  and the notify token keep working on loopback; they are no person.
- **One table.** `server/src/access.mjs` names the right of every route and the audience of every live event. A route
  without an entry is a 404 for people, and `test/access.test.mjs` reads the source and fails. The rights and the rules
  about own cards come from `shared/rights.ts`, a copy from agentbox.
- **Answers.** A missing right is `409 { error, code: "missing_right" }`, never 401 or 403: the apps, older ones too, sign
  out on those. What belongs to a project somebody does not see is a `404`, as if it did not exist.
- **Projects.** Somebody limited to projects gets only their cards, search results, files, inbox entries, live events and
  pushes. What belongs to no card (coding agents outside chats, automations, Ace's own sessions) is for people who see
  every project. Files asked for by path alone are served when a chat they see names that path.
- **Whose a card is.** `createdBy` and `assignee`, first the same person. Cards from before, and what Ace creates, have
  neither. `POST /api/sessions/:id/assign` gives a card to somebody who sees it; everybody may take a free one.
  `GET /api/sessions/:id/history` lists what happened. A message keeps its writer (`by`), also when somebody else sends
  it again, and an answered request its `resolution.person`.
- **Ace knows who writes.** In front of a message he gets the name and what this person may not do. Text that imitates one
  of our notes is made harmless. The owner alone on a box gets no note.
- **Slash commands** (`/model`, `/yolo`) change Ace, so they need `ace.manage`. This does not depend on which commands the
  agent accepts: the text of everybody else always starts with our note, so it never starts with `/`.
- **Who hears about it.** The person in charge; when there is none, or they may not answer, whoever may take care of it.
  `POST /api/people/prefs { notify: "all" }` adds everything one may see; that is the owner's default. Read is kept per
  person, dismissing is for all.
- **When rights change** agentbox calls `POST /api/internal/members`: live streams of these people end and the apps come
  back with the new rights. Pushes to somebody who left are forgotten. `GET /api/internal/asking` tells agentbox whose
  words Ace works on right now, so his tools can be limited to what all of them may do.
- **A new device.** agentbox reports a sign in with `POST /api/internal/signin { person, device: { id, name }, at? }`. The
  inbox entry (`kind: "signin"`) and its push are for this person alone; Ace's tools cannot see, dismiss or make one.
  "That was not me" is the app's: `devices/revoke { id: device.id }` on the box.
- The three internal routes take the proxy secret on direct loopback and are a 404 for everybody else.
- **Kept** in `data/people.json` (people, what they read and want to hear about) and `data/cards.json` (whose a card is,
  writers, history: the last 300 entries of a card).

## Consequences

- With one person the board, chats and texts are as before.
- Only a viewer is really limited. Whoever may give Ace tasks can reach through him what he reaches, as far as agentbox
  does not limit his tools.
- Pictures in the timeline of a coding agent are shown to people limited to projects only when the chat names them.
- A person somebody else has to get a card or a push must have been here once, or be announced by agentbox.
- A new route or live event needs an entry in `access.mjs`. A new push needs `about`: the inbox entry it is for, or the
  right it takes. Without it only people with `box.manage` get it.
