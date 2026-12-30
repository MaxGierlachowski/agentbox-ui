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
  The chat of either helper is deleted once it answered (`session.mutate`, operation `delete`): the question and what
  Ace noted about it would otherwise be in the download of the box. What a crash left behind goes at the next start.
- **What Ace may say alone starts empty.** A person releases a sentence at a time, for one connection. A decision always goes
  to a person, and no answer never counts as a yes.
- **Whose question it is.** The person in charge of the connection answers, without them whoever may answer for all cards.
  The one who asked, the person in charge and people with `cards.all` read it. Routes, the live event `boxes` and their rights
  are in `server/src/access.mjs`.
- **Own field, not `open`.** Questions come as `boxes` in `GET /api/inbox`: older apps take everything unknown in `open` for a
  coding agent and break on it.
- **One switch.** Without `AGENTBOX_UI_BOXES=1` (set by agentbox) every route is a 404, and neither `/api/health` nor the live
  `hello` names `boxes`. The app shows only what `hello` names, also the right `boxes.connect` in the roles.

- **Alone only from facts, and checked.** What the helper that knows nothing says goes out only when it names its facts, has
  no number, address or consent that is not in them, and the question asks for no yes. Else the person gets a suggestion. This
  is off (`AGENTBOX_UI_BOXES_SELF=1`) until it was checked with a real model: until then a released fact only helps the draft.
  The live `hello` names it as `boxesSelf`, and the app words what is released by it (`releaseTexts` in `app/src/lib/boxes.ts`).
- **Ace asks with two tools of his own**, `box_ask` and `box_list` (`/api/boxes/ace`), never through the routes of people. With
  "cautious" never, with "normal" only when the user said so last, with "full" alone. His background runs ask once in a run and
  once more after an answer. `reply_to` goes on in an open question, for when the other side asks back.
- **An answer goes on where it was asked**: as a marked note in the card, which is woken, or as a run of the background Ace.
  A card that is archived, in Done or gone is not woken; the answer is in the chat of the two boxes either way.

## Where it is

- `server/src/boxes/`: `index.mjs` the questions, `ace.mjs` Ace's part, `self-answer.mjs` and `draft.mjs` what his two helpers are
  asked and what of it counts, `helpers.mjs` their sessions. The profile that knows nothing is `<profile>-boxes`.

- `shared/peer.ts`: what two boxes say to each other, a copy from agentbox (`scripts/sync-rights.mjs`).
- `shared/boxes.ts`: what the backend tells the app. `app/src/lib/boxes.ts`: the calls and texts.
- `server/src/boxes/`: `index.mjs` (states, rights, limits, reminder, outbox), `ace.mjs` (what Ace does with it), `routes.mjs`,
  `store.mjs` (`data/boxes.json`), `notify.mjs`. Both boxes work out the state of a question themselves. When both end it at the
  same moment, taking back wins over an answer.
- `app/src/lib/box-questions.ts`: what the app keeps of it (no runtime imports, tested with `node --test`); `box-actions.ts` loads
  and sends. `app/src/components/boxes/`: the chat with a box (`BoxChat`), one question (`BoxThread`, route `question/[id]`), the
  block to answer (`BoxAnswer`, the same in thread and inbox), what cards and the inbox show. A push opens
  `#/boxes/<connection>/<question>`.
- `app/src/lib/demo-boxes.ts`: every state without a box, `/demo?backend=99.0.0&team=1&boxes=suggestion`.

## Consequences

- Where boxes are on, Ace also hears who may not connect them (`limitsText` in `user-markers.mjs`).
- Whoever has the other box keeps what was sent to it. Taking a fact back only counts for the next question.
