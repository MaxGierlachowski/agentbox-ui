# 0035 – Ace's profile: read-only data sources, his own memory and skills, his model in his profile

- Status: accepted; 0.11.2 changes in [0036](0036-ace-runs-in-his-profile-over-the-gateway.md) (tool lists in every state, USER.md emptied) (amends [0032](0032-system-bot.md) decision 3 and its consequences, and [0034](0034-ace-conversations-and-self-improvement.md) decision 7)
- Date: 2026-12-18

## Context

0.11.0 created Ace's Hermes profile (`<profile>-ace`) with Hermes' `profiles.create … clone_config`. That copies
`config.yaml` with **every** `mcp_servers` entry of the served profile, `.env`, `memories/MEMORY.md` and `USER.md`,
all skills with `skills/.usage.json` and the curator ledger. Three things went wrong:

1. **Too many tools.** Ace runs unattended on every event, with the write approval gates off (0034). His profile
   had every MCP server of the user, production databases and back-office write tools included, and Hermes'
   terminal, browser and file tools. The backend's autonomy gate covers only the board routes.
2. **Not his memory.** He started with the user's memory and the user's skills. Skills the user's own reviews had
   created carry `created_by: "agent"` in `.usage.json`, so Settings → Ace listed them as created by Ace.
3. **The model setting did nothing durable.** `settings.models.systemBot` was only passed per run; the profile's
   `model.default` stayed what was cloned, and a model set in the profile by hand was not shown.

At the same time, Ace decides better when he can check facts (is the deploy green, is the ticket closed).
So read access to data sources is wanted, but never write access.

Hermes (read only, `~/.hermes/hermes-agent`): `mcp_servers.<name>.tools.include` is a whitelist (exact names or
fnmatch globs, `[]` = none), `enabled: false` switches a server off, and `trust: untrusted` makes Hermes ask before
every tool not annotated `readOnlyHint: true` (tools/mcp_tool_handlers.py). An approval mode `off` skips that
prompt, so `approvals.mode` has to be `manual`. `agent.disabled_toolsets` removes toolsets from gateway sessions
(tui_gateway/agent_factory.py). The served profile keeps every listed tool with its annotations in
`<home>/cache/mcp_schema_cache.json`. `.no-bundled-skills` in a profile root stops `hermes update` from seeding
the bundled skills into it.

## Decision

### A. Least privilege: read-only data sources, outward toolsets off

1. **MCP servers.** `agentbox-ui` (board tools) is always on. Every other server of the served profile is **off**
   in Ace's profile (`enabled: false`) unless the user grants it.
2. **Settings → Ace → Datenquellen** lists the served profile's MCP servers with two levels: *Aus* (default) and
   *Nur lesen*. There is no "full" level. *Nur lesen* first shows the tool list: the read tools (each can be
   unticked) and the tools that stay out, with the reason. Only the confirmation saves. Taking a source away
   saves at once.
3. **A grant** writes a fresh copy of the served profile's entry (its current command, env, url) with
   `tools.include` = the confirmed read tools and `trust: untrusted`. The backend checks the list again and refuses
   any tool that is not a read tool (400). The served profile's own `tools.include` / `exclude` still apply, so
   Ace never gets more than the user's profile has. Grants are recorded in `<bot home>/agentbox-ui-bot.json`.
4. **What counts as a read tool** (`classifyTool`, `server/src/system-bot-sources.mjs`), in this order:
   1. never a tool whose name touches secrets (`secret`, `credential`, `password`, `token`, `api_key`, `vault`, …),
      whatever its annotations say;
   2. never `destructiveHint: true`;
   3. `readOnlyHint: true` → read;
   4. a name with a write verb (create, update, delete, send, post, set, run, publish, …) → not read;
   5. a read-only scope (the server's name, or the proxy prefix of a tool such as `Db-Production-Read__…`,
      contains "read" / "readonly" and no "write") → read, execution tools included;
   6. `readOnlyHint: false` → not read;
   7. names that run code or queries (`execute`, `exec`, `sql`, `eval`, `shell`, `script`, …) → not read;
   8. a read verb (`get`, `list`, `search`, `read`, `query`, `describe`, `find`, `fetch`, `show`, `view`, `count`,
      `lookup`, `inspect`) → read;
   9. anything else → not read.

   Tool lists come from Hermes' schema cache of the served profile. For a server with no cache entry, *Tools
   laden* runs the library's MCP handshake once (with annotations), or `hermes mcp test` as a fallback (names
   only).
5. **On every backend start** (`reduceBotMcp`) the bot's `config.yaml` is reduced to the grants: a server that is
   on without a grant goes off, an include list is cut to the granted tools, a granted server gets
   `trust: untrusted`. Nothing is ever switched on there. Every change is logged.
6. **Hermes toolsets off** in Ace's profile (`agent.disabled_toolsets`; added to what is there, never removed):
   `terminal`, `file`, `browser`, `computer_use`, `code_execution`, `delegation`, `cronjob`, `web`, `search`,
   `x_search`, `image_gen`, `video_gen`, `video`, `tts`, `connections`, `kanban`, `discord`, `discord_admin`,
   `feishu_doc`, `feishu_drive`. **He keeps** `memory`, `skills` (`skill_manage` writes only inside his profile),
   `session_search`, `todo`, `clarify` (answered by the backend), `vision` and his MCP servers. `file` goes
   because `read_file` comes bundled with `write_file` and `patch`; what he needs to read reaches him through the
   board tools and the granted sources. `approvals.mode: manual` (never `off`), so Hermes' trust prompt for a
   non-read tool is raised and the backend declines it.
7. **The prompt** of every run and the first turn of a conversation name the granted sources and their tools
   ("read-only; use them to check facts"), or say that none are granted.
8. **The library leaves bot profiles out** of its targets (a profile with `agentbox-ui-bot.json`, or a discovery
   file naming a bot). An "always synced" MCP server or skill can no longer write the user's full entry back
   into Ace's profile.

9. **OAuth logins are the user's** (added after 0.16.2). Hermes keeps an MCP server's OAuth login per profile in
   `<home>/mcp-tokens/<name>.json` (+ `.client.json`, `.meta.json`, `.cimd-off`), and a clone copies none of it.
   For every granted server with `auth: oauth`, Ace's files are symlinks to the served profile's (`shareLogins`),
   made on a grant, on every backend start and before every run; they go when the grant goes. Hermes writes
   through a symlink (`atomic_replace` resolves it) and takes its refresh lock `<name>.json.refresh.lock` through a
   link too, so both profiles refresh one single-use refresh token under one lock. Copies would fork it and burn
   one side's login. A server the user has not signed in to shows "Nicht angemeldet" in Datenquellen.

### B. His own memory and skills

1. **New profile.** Hermes still clones the served profile (model, credentials, `.env`). Right after, the backend
   resets it (`resetFromClone`, fresh): `MEMORY.md` and `USER.md` emptied, every skill removed except
   `hermes-agent` (Hermes re-seeds it anyway) and the bundled **`ace-basics`** (how Ace works, short),
   `.usage.json` emptied, curator ledger removed, `.no-bundled-skills` written.
2. **Rule for skills:** none of the user's skills by default. A "share my skills" option is left for later (see
   below). Skills Ace's own review creates later count as *angelegt*; inherited ones Ace patched count as
   *geerbt, angepasst*; `ace-basics` as *mitgeliefert*; the rest is only counted, as inherited.
3. **Migration of a 0.11.0 profile, once** (on backend start, recorded in `agentbox-ui-bot.json`
   `migration.version: "0.11.1"`):
   - backup: `memories/`, `skills/.usage.json` and the ledger to `<profile>/backup-0.11.1/`, `config.yaml` to
     `config.yaml.pre-0.11.1` (written once);
   - memory: entries identical to the served profile's removed (`MEMORY.md` and `USER.md`); Ace's own kept;
   - skills: a usage record with the same `created_at` as the served profile's came from the clone. Kept are
     `hermes-agent`, `ace-basics`, the skills Ace created (records that are not the clone's) and inherited skills
     he patched since (newer `last_patched_at` and different content). Every other skill moves to
     `backup-0.11.1/skills/`;
   - `.usage.json`: the clone's records dropped; kept inherited records lose `created_by` and are remembered as
     inherited (`inheritedUsage`, with their patch count), so they are never shown as created;
   - MCP servers: reduced as in A.5. A profile someone has already switched off by hand stays off.
   Settings → Ace shows a dismissible line after the migration (not after a fresh profile).

### C. His model lives in his profile

*Modell von Ace* writes `model.default` and `model.provider` into his `config.yaml`. When the provider changes,
`base_url` and `api_mode` are dropped, as `hermes model` does. *Standard* copies the served profile's `model`
section. Settings read it back from the profile (single source of truth), so a hand edit shows. In his own
profile no model is passed per run; the per-run model is only the fallback mode's. A model chosen before the
profile exists is written into it when it is created.

## Consequences

- Ace's profile no longer reaches the user's other systems unless the user grants a source, and then only through
  read tools. Writes through MCP cannot happen even with a wrong annotation: `trust: untrusted` plus declined
  approvals, plus the include list.
- The reduction runs on every start. A server switched on by hand in Ace's `config.yaml` without a grant goes
  off again, and the log says so.
- Ace starts without the user's memory and skills, so he knows less at first. He learns from his own
  conversations and feedback (0034), and the granted sources give him facts.
- 0032's consequence ("the profile's other tools … are bounded by its prompt and the auto-denied approvals, not
  by the backend") no longer holds: the backend writes the bounds into his profile.
- A source whose tools are all unannotated and named neutrally may show no read tool at all. It cannot be
  granted until the server annotates its tools.

## Alternatives considered

- **A fresh profile instead of a clone:** no model and no credentials; the clone plus the reset is simpler and
  keeps Hermes' own create path.
- **`skills.external_dirs` pointing at the user's skills** ("share my skills"): `skill_manage` finds and patches
  skills there, so Ace's review could change the user's skills. Not done.
- **Grants stored in Agentbox UI's settings only:** two sources of truth. The grant record sits next to the
  config it bounds, in the bot's profile.
- **A "full" level:** never; Ace runs unattended.

## Later

- An opt-in "share my skills" as a read-only snapshot copy, and a short neutral `USER.md` from the served
  profile on opt-in.
- Grants per tool glob (for servers that add tools often).

## Addendum (2026-12-23): the trust tier per data source; "Automatisch" is `full`

### Context

A grant writes Hermes' trust tier into the server entry (`mcp_servers.<n>.trust`). Since 0.12.0 (ADR 0037 §5)
the backend computed it: `untrusted` when every granted tool is annotated `readOnlyHint: true`, else `full`. That
assumed Hermes lets annotated read-only tools pass on an `untrusted` server. Hermes 1.0.8 does not: its trust gate
(`tools/mcp/policy.py`, `_trust_gate_check`) gates every tool of a server whose tier is not `full` and ignores
`readOnlyHint` there. Ace's sessions decline approvals, so the best-annotated sources were refused on every call,
while mixed ones got `full` and worked. The user could neither see nor change the tier.

### Decision

1. **"Automatisch" is `full`.** A grant the user confirms (*Freigeben*, *Empfohlen*) gets the user's choice for
   that source, else `full`, whatever the annotations. Under `full` Hermes runs the granted read tools without
   asking; `tools.include` is the boundary, not the tier. The annotation rule survives only as `legacyTier`, for
   grants from before 0.12.0 that stored no tier (below).
2. **Settings → Ace → Datenquellen → *Vertrauen in Hermes*** per granted source: *Automatisch (Ohne Rückfrage)*,
   *Ohne Rückfrage* (`full`) or *Mit Rückfrage* (`untrusted`). The row shows the tier in effect; an `untrusted`
   source says plainly that Ace's calls are refused (badge *Aufrufe abgelehnt*). Switching to `full` asks first
   and says what it means: the granted read tools run without asking, nothing beyond them. *Mit Rückfrage* needs
   no confirmation. The grant confirmation (the tool list with *Freigeben*) and *Empfohlen* say in one sentence
   that the granted read tools then run without asking.
3. **No silent migration.** A grant from before without a choice keeps the tier it has: on update, on every start
   (`reduceBotMcp`, which also keeps giving pre-0.12 grants without a stored tier what `legacyTier` says) and when
   an override only regrants it (`setOverrides` → `setDataSource({ keepTier: true })`). It becomes `full` only by
   the user's click: a trust choice (*Automatisch* included), *Freigeben* again or *Empfohlen*. Until then the UI
   shows it as refused, "aus einer älteren Freigabe", with no choice selected; *Automatisch* plus the confirmation
   fixes it.
4. **Stored in the bot state** next to the user's other per-source choices: `trust: { <server>: { level, at } }`
   in `<bot home>/agentbox-ui-bot.json`; `grants[n].trust` is the tier written. An explicit choice wins
   everywhere: regrants, overrides, *Empfohlen*, off → on and the reduction on start (a hand edit is put back).
   A granted, enabled server gets a new choice in its profile entry at once, with the same
   `systemBot.resume('profile')` and MCP reload as other source changes; on an ungranted source it is kept for the
   next grant.
5. **The boundary stays.** The tier changes nothing else: `tools.include` holds only the confirmed read tools,
   secrets and destructive tools stay out, an ungranted or disabled server stays off. `PUT
   /api/system-bot/sources/<n>/trust` takes exactly `{ trust: 'full' | 'untrusted' | null }` (anything else 400;
   `null` = *Automatisch* = `full`), an unknown server is 404, `agentbox-ui` 400.
6. **Only the user.** The route sits in the people-only `/api/system-bot` block (bot and MCP tool tokens: 403).
   Ace's Hermes administration cannot write it: `mcp_servers` of his own profile is locked (`OWN_LOCKED` in
   `hermes-admin.mjs`), and a grant drops the served profile's own `trust` key, so a change there does not reach
   his profile.

### Consequences

- New grants work in Ace's sessions whatever the server annotates; what he may call is still only the confirmed
  read tools.
- Old all-annotated grants stay refused until the user clicks once; the UI says so instead of hiding it.
