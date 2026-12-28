# 0051 – A project can hold several repositories

- Status: accepted (extends [0038](0038-projects-and-labels.md))
- Date: 2026-12-28

## Context

Every cloned repository became a project of its own. Many products are more than one repository (app and server, or
Agentbox and Agentbox UI), and their cards were spread over several boards. A Hermes Project already holds several folders,
and a chat belongs to the project whose folder it runs in.

## Decision

- **Join** (`POST /api/projects/:id/join { project }`): the folders of the other project are added to this one, then the
  other one is archived. Its chats follow by their folder. Its labels move too; one with the same name becomes that one.
  Drafts and Ace's default project follow.
- **Split** (`POST /api/projects/:id/split { folder }`): the folder becomes a project named after it. The last folder stays.
  Labels stay with the project that is left.
- **Where chats start** does not change: in the first folder. A chat of a project with several folders gets a note with all of
  them in front of its first message, and again after they changed (`projectNote`, `projectSent` in `board.json`). The
  thread hides it, and the title is made from the user's own words (`title_preview`). A slash command never gets it.
- **While cloning**, `repos/clone` of the box takes `projects: [{ name, repos }]`, so the grouping holds when the app is
  closed meanwhile.
- The app offers all this only when the backend sends `folders`. The agent's tools cannot join or split.

## Consequences

- Projects with one folder behave as before.
- A coding agent still works in one repository at a time; the assistant decides which, or starts one for each.
- An archived project keeps its folders in Hermes. Restoring it there would put them into two projects.
