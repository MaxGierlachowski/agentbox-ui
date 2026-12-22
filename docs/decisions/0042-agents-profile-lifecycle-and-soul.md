# 0042 – Settings → Agents: create, rename, delete Hermes profiles and edit their SOUL

- Status: accepted
- Date: 2026-12-22
- Amends: [0040](0040-agents-settings-profile-model-defaults.md) (its point 5, "out of scope"), [0037](0037-ace-as-an-assistant-built-in-policy.md) (hermes-admin gains the profile operations)

## Context

Settings → Agents (ADR 0040) lists the Hermes profiles and sets their default model. Creating a profile,
renaming or deleting one, or changing what it is (`SOUL.md`) still meant the terminal: `hermes profile …` and an
editor. Hermes' CLI does all of it and knows what hangs on a profile's name (sessions, routing keys, the memory
provider, the gateway service, the wrapper script, bot-mode group chats), so the UI should drive that CLI and not
move directories itself.

## Decision

1. **Through hermes-admin, Hermes' CLI with fixed argv, run in the Hermes root** (`HERMES_HOME=<root>`), names
   checked against Hermes' id rule (`^[a-z0-9][a-z0-9_-]{0,63}$`, nothing that reads as a flag or a path):
   - create: `hermes profile create <name> --no-alias [--description=<line>]`, then the model as in ADR 0040
     (a failing model is reported, the profile stays). No wrapper script outside the Hermes home.
   - describe: `hermes profile describe <name> --text=<line>` (the `=` form: a line starting with `-` is no flag).
     Hermes cannot clear a description, so an empty one is refused and undo exists only when there was one.
   - rename: `hermes profile rename <old> <new>`; Hermes migrates its own state (step 6 of its rename). Bot labels
     that name the profile (this backend's state) follow; the delegation wiring is redone.
   - delete: `hermes profile export <name> -o <data>/profile-backups/<name>-<UTC stamp>.tar.gz` (0600), then
     `hermes profile delete <name> -y`; a failed or empty export deletes nothing. Bot labels naming the profile are
     unlinked and linked again if it is restored.
   - restore (undo of a delete, or later from *Backups gelöschter Profile*): `hermes profile import <archive>
     --name <name>`, only for an archive from that folder and a free name.
2. **SOUL.md is a file write, not a CLI call** (Hermes has no command for it): the path is `<profile home>/SOUL.md`
   with the home from the profile list and the real path checked to stay in it (a symlink out is refused), plain
   text up to 64 KB, written via temp file + rename with the old mode. The editor sends the text it loaded as
   `base`; a file changed since is refused (409), and so is an undo after a later edit.
3. **What stays:** the served profile, Ace's and the root profile (`default`) are never renamed or deleted here;
   Ace's SOUL is read-only (his built-in rules are managed, ADR 0037; his own settings are in Settings → Ace).
   People only: the routes answer 403 to the tools' token. Bot profiles stay off the board (ADR 0020).
4. **Every write answers with the change and its undo** (`{ change: { kind, before, after, undo, backup? } }` plus
   the rows); the section shows the last change with *Rückgängig*, a SOUL save also as a line diff. The backend
   logs each write with who did it.
5. Routes: `POST /api/hermes/profiles`, `PATCH|DELETE /api/hermes/profiles/:name`, `GET|PUT …/:name/soul`,
   `GET …/:name/contents` (sessions, memory files, skills, cron jobs, labels: what the delete dialog names),
   `POST …/:name/restore`, `GET /api/hermes/profiles/backups`.

## Consequences

- The delete dialog says what goes; nothing is deleted without a backup. The backup has **no credentials**
  (`.env`, `auth.json`: Hermes' export leaves them out); a profile with its own logins needs them again after a
  restore. Backups are kept until removed by hand.
- `hermes profile import` and `rename` create a wrapper script `~/.local/bin/<name>` (Hermes' behaviour; create
  here passes `--no-alias`). Hermes' delete removes it again.
- Tests use a fake Hermes CLI that acts on a temp Hermes root and logs every call; the argv shapes were checked
  against the real CLI in a throw-away `HERMES_HOME`, never in the live one.
