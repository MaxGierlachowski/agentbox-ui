# 0038 – Projects and labels: Hermes Projects split the board, a label hands a card to a bot profile

- Status: accepted (replaces the label and profile model proposed in PR 26)
- Date: 2026-12-19

## Context

The board was one list. Owners work on several unrelated things (an open source project, a side business) and on
different kinds of work inside one of them (frontend, backend). PR 26 proposed labels on cards and a profile
switcher; its 2026-12-04 review had the two inverted (switcher = Hermes profiles, labels = Hermes Projects).

What Hermes v0.23.4 offers, checked in its source:

- **Projects** are per profile (`$HERMES_HOME/projects.db`): a name and folders. A session belongs to a project by
  its working directory (`projects_db.project_for_path`, equal or below a folder, the longest folder wins). The
  gateway has `projects.list|get|create|update|archive`, and `session.create` takes `cwd`.
- **Profiles** are separate assistants (own SOUL, skills, model, memory).
- **Delegation provider plugins** (`delegation.backend`): a route may name a `profile`; the child then runs as that
  profile while its transcript stays in the parent session.

## Decision

Two concepts, nothing else.

1. **Project** = a Hermes Project of the served (main) profile. The switcher at the top left swaps the whole board.
   Every project shares the main assistant's SOUL and memory. A chat started in a project runs in its folder
   (`session.create { cwd, cwd_explicit }`), so Hermes itself knows the project. `default` is everything outside the
   project folders. New projects get `~/projects/<slug>` unless a folder is given. Archiving goes through Hermes
   (restorable there); its chats fall back to `default`.
2. **Label** = exactly one per card, defined per project in Agentbox UI (`board.json`: `labels`, `cardLabels`).
   A label may name a **bot**: another Hermes profile with its own SOUL and skills.
3. **Handoff:** the card stays with the main assistant (ADR 0020 holds). For a card whose label has a bot, the first
   message after the label is set carries a short note: read the task, then call `delegate_task` with
   `profile: <bot>` and give it the goal, files, decisions and what done looks like; review and answer here. Once per
   label and bot (`labelSent`); the UI shows it as one meta line.
4. `delegate_task` gets its `profile` parameter from the **agentbox-labels** delegation backend
   (`server/hermes-plugin/agentbox-labels`). The backend copies it to `<HERMES_HOME>/plugins`, enables it with
   `hermes plugins enable` (Hermes' own admission checks; retried when config.yaml changed under it) and only then
   sets `delegation.backend` and the label profiles in config.yaml, because Hermes fails closed on a backend that is
   not loaded. A backend the user chose is left alone and reported in Settings. Nothing is changed while no label
   has a bot.

## Consequences

- The board, its filters and the session list (`GET /api/sessions?project=`) are per project; the project and the
  label filter are kept per device.
- A Hermes without projects answers the writes with "method not found" (501 here); the UI then shows one board.
- An older backend answers `GET /api/projects` with 404: no switcher, no labels.
- Labels of an archived project stay until it is restored or they are deleted.
- New API: `GET|POST /api/projects`, `PATCH|DELETE /api/projects/:id`, `POST /api/labels`,
  `PATCH|DELETE /api/labels/:id`, `PUT /api/sessions/:id/label`, SSE `places`; cards carry `project` and `label`.
