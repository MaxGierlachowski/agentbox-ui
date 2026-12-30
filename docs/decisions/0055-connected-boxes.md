# 0055 – Connected boxes: questions between two boxes

- Status: accepted, switched off until it is checked
- Date: 2026-12-30

## Context

Two people with a box each want their Aces to ask each other instead of copying questions from one chat into another.
agentbox connects the boxes and carries the messages (its ADR 0028). Here are the questions, what Ace may say, whom they
concern and everything people see. The danger: a box that belongs to somebody else writes texts that Ace reads.

## Decision

- **A question is never an order.** It starts no normal run of Ace, creates no card and changes nothing. Names and texts of
  the other box are shown as text and handed to Ace as marked data.
- **Two helpers without hands.** The one that answers alone sees only the question and the released facts of this connection:
  a Hermes profile of its own, `toolsets: []`, an *empty* working folder, and the question never raw (`@file:` in it would bring
  Ace's memory along, a `/` at the start is a command). The one that drafts for a person reads memory, chats and the board;
  its text leaves the box only when somebody sends it.
- **What Ace may say alone starts empty.** A person releases a sentence at a time, for one connection. A decision always goes
  to a person, and no answer never counts as a yes.
- **Whose question it is.** The person in charge of the connection answers, without them whoever may answer for all cards.
  The one who asked, the person in charge and people with `cards.all` read it. Routes, the live event `boxes` and their rights
  are in `server/src/access.mjs`.
- **Own field, not `open`.** Questions come as `boxes` in `GET /api/inbox`: older apps take everything unknown in `open` for a
  coding agent and break on it.
- **One switch.** Without `AGENTBOX_UI_BOXES=1` (set by agentbox) every route is a 404, and neither `/api/health` nor the live
  `hello` names `boxes`. The app shows only what `hello` names, also the right `boxes.connect` in the roles.

## Where it is

- `shared/peer.ts`: what two boxes say to each other, a copy from agentbox (`scripts/sync-rights.mjs`).
- `shared/boxes.ts`: what the backend tells the app. `app/src/lib/boxes.ts`: the calls and texts.
- `server/src/boxes/`: `index.mjs` (states, rights, limits, reminder, outbox), `ace.mjs` (what Ace does with it), `routes.mjs`,
  `store.mjs` (`data/boxes.json`), `notify.mjs`. Both boxes work out the state of a question themselves. When both end it at the
  same moment, taking back wins over an answer.
- `app/src/lib/demo-boxes.ts`: every state without a box, `/demo?backend=99.0.0&team=1&boxes=suggestion`.

## Consequences

- When the switch goes on, Ace also has to hear who may not connect boxes (`RIGHT_WORDS` in `user-markers.mjs`).
- Whoever has the other box keeps what was sent to it. Taking a fact back only counts for the next question.
