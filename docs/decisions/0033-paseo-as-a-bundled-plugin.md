# 0033 – Paseo as a bundled plugin: agent sources, host parts and the Hermes setup

- Status: accepted (extends [0015](0015-plugin-host.md), [0016](0016-library-skills-and-mcp-servers.md), [0019](0019-doing-until-nothing-is-pending.md), [0021](0021-limit-blocks-until-work-goes-on.md), [0031](0031-board-tools-for-chats.md); 0032 is the system bot "Ace")
- Date: 2026-12-17

## Context

Paseo support was built into the backend: a daemon connection at every start, Paseo routes, card fields
named `paseo`, inbox kinds `paseo-*`, a push switch, library targets read from Paseo's config, and the word
"Paseo" across the app. Most people run Hermes without Paseo, so Agentbox UI has to work without it, and
nothing of Paseo should show or run there. Where Paseo is installed, Hermes should also know how to use it:
paseo-mcp in every profile, the hermes-paseo-bridge (wake notices instead of polling) and a skill telling it
to hand coding work to Paseo agents. That was manual setup per profile until now.

The existing plugin sandbox (ADR 0015, 0024) cannot carry this: Paseo support reads Hermes' database, keeps a
WebSocket to the daemon, runs paseo-mcp, writes Hermes configs and adds to the board's cards. Loosening the
sandbox for installed plugins was ruled out.

## Decision

1. **Paseo is the bundled plugin `paseo` (`server/plugins/paseo/`), off by default**, for new installs and
   for updates alike. Off, the backend loads no Paseo module and no Paseo package (`@getpaseo/client` is an
   optional dependency imported only when the daemon is first reached), opens no connection, answers
   `/api/paseo/*` with 404, and no card, inbox entry, push setting, library target or MCP tool description
   names Paseo. Hermes' own subagents (`hermes-agents.mjs`, `hermes-children.mjs`) stay in the core.
2. **Host parts.** A bundled plugin may have a privileged part next to its sandboxed `server.mjs`: manifest
   `"host": "host/<file>.mjs"` (the `host/` folder is not linted), capabilities `host.agents`, `host.limits`,
   `host.library`, `host.hermes`, and an optional `consentNote` (what switching it on changes, shown in the
   consent dialog). Only plugins shipped with Agentbox UI may have one: `validateManifest(…, { privileged })`
   refuses `host`, `host.*` and `consentNote` in installed packages, and the core never starts a host part of
   an installed one. The sandbox of installed plugins is unchanged; they get no new rights.
3. **The core calls `hostPart.start(api)` when the plugin starts** and gets `{ stop(reason), checks(), fix() }`.
   `api` is the plugin's own context (settings with environment fallback, secrets, status, log, `granted`)
   plus the extension points, each refused without its capability:
   - `agents.register(source)` (host.agents): an **agent source** (`server/src/agent-sources.mjs`): the
     agents of a chat, timelines, permissions, open inbox items, inline thread items, the transcript scan on
     every poll, follow-up turns on their way (wake), image roots. Its id must be the plugin's.
   - its `limits` part (host.limits): limit text, account pool, continuing an agent (ADR 0021).
   - `library.register({ providers })` (host.library): extra Claude config dirs in Skills & MCPs.
   - `routes.alias(…)` (host.agents): older paths answered as the generic routes while the plugin is on.
   - `hermes.reloadMcp()` (host.hermes): ask Hermes to load changed MCP servers.
   - inbox, notify, cards, store (read-only queries with bound parameters), board links, i18n language.
   `stop('disabled')` means the user switched it off; a restart, reload, settings change or backend
   shutdown passes another reason, so setup that should outlive restarts is undone only when switched off.
4. **Generic wire contract.** Cards carry `agents` / `agentNote`; thread rows role `agent`; inbox entries
   `source: 'agent'` with `provider` / `providerLabel`, kinds `agent-done|agent-error|agent-limit`; push
   setting `agents`; routes `/api/sessions/:id/agents`, `/api/agents`, `/api/agents/:id/timeline`,
   `/api/agents/:id/permissions/:rid`; `agentSources` in the inbox, the push settings and an `agents` SSE event.
   Provider labels come from the server; the app has no plugin code and shows "Agent" UI with those labels.
   Old data migrates on load (`paseo`/`paseo-*` inbox entries, the `paseo` push switch, limit keys keep their
   `paseo:` prefix). Entries of a source that is not registered are hidden, not deleted.
5. **Compatibility while on:** `/api/paseo/agents`, `/api/paseo/agents/:id/timeline`,
   `/api/paseo/agents/:id/permissions/:rid` and `/api/sessions/:id/paseo` are aliases the plugin registers
   (with the old `connected` field). Old app builds lose the card chips (`paseo` field) until updated.
6. **Runtime switch, no restart.** Switching on registers the source and starts the connection; switching off
   unregisters it, pushes every card it touched, the inbox and the library, and closes the connection.
   `AGENTBOX_UI_PASEO=off` keeps it off on a backend whatever the switch says (status "setup" with the reason).
7. **Settings with environment fallback.** The former variables (`PASEO_DAEMON_URL`, `PASEO_MCP_*`,
   `AGENTBOX_UI_PASEO_SOURCE`, `AGENTBOX_UI_PASEO_RESPOND`, `AGENTBOX_UI_ACCOUNTS_CMD`, `PASEO_HOME`,
   `PASEO_OPS_FILE`) are the defaults of the plugin's settings; a value saved in Settings wins.

### Hermes setup (host.hermes)

8. **While on, every chosen Hermes profile is set up** like the board tools (ADR 0031): on start and every
   15 s (profiles created later included, bot profiles without their own backend too), idempotent, through
   the YAML document API so comments stay, Hermes configs only (never the Claude Code / Codex configs of
   Paseo's agents):
   - `mcp_servers.paseo`: paseo-mcp's stdio launcher (the setting, `PASEO_MCP_COMMAND`, the launcher the
     Paseo plugin paseo-mcp keeps at `~/.local/bin/paseo-mcp`, or `paseo-mcp` on PATH; no fixed paths in the
     code) with `PASEO_HOME` in its env; then `reload.mcp`.
   - hermes-paseo-bridge: `hermes plugins install MaxGierlachowski/hermes-paseo-bridge --enable`
     (`HERMES_HOME=<profile>`), in the background with a 15 min backoff after a failure, plus
     `plugins.entries.hermes-paseo-bridge.allow_gateway_injection: true`. Hermes activates enabled plugins
     live; if a gateway still needs a restart, the check says so.
   - the skill `paseo-orchestration` (versioned in `server/plugins/paseo/skills/`), copied to
     `<profile>/skills/`: delegate coding, repo, browser, console and long tasks to Paseo agents; PROMPT.md +
     one-liner; `paseo_create_agent` with `cwd`, `worktree_branch`, `labels.origin_ref = $HERMES_SESSION_ID`;
     wait for the bridge's wake notice instead of polling; `paseo_read_timeline`, `paseo_send_message`
     (`steer` / `interrupt`), `paseo_respond_permission`, `paseo_archive_agent`; accounts via
     `paseo_list_accounts` (paseo-multi-account).
9. **Ownership.** What the plugin writes is recorded in `<data>/plugins/paseo/managed.json` (the exact MCP
   entry, the bridge it installed, the flag it set, the skill's content hash), not as markers in Hermes'
   files. `config.yaml.bak` is written once per profile before the first change. Entries that were there
   before (set up by hand) are adopted and reported as "yours", never changed or removed; an own entry or
   skill changed by hand becomes the user's. Switched off, or a profile deselected (setting `profiles`,
   default all), it removes exactly its own entries (`hermes plugins remove` for a bridge it installed) and
   logs what it kept.
10. **Checks.** The settings page lists each building block with its state and, where it can do it itself, a
   "Set up" button (`POST /api/plugins/:id/checks/:check/:action`, generic): Paseo daemon reachable,
   paseo-mcp and paseo-multi-account loaded in Paseo (accounts counted; "Set up" runs
   `paseo plugin install github:MaxGierlachowski/<repo>`), and per profile MCP entry, bridge and skill.

## Consequences

- Agentbox UI runs with no trace of Paseo by default; tests prove it with Paseo's client counted as not
  installed (`test/paseo-plugin.test.mjs`).
- Another coding-agent runner (Codex directly, …) is a new bundled plugin with an agent source, without
  touching the core or the app.
- Updating an existing install switches Paseo support off until the user (or Hermes, `PUT /api/plugins/paseo`
  with consent) switches it on; the CHANGELOG says so. The agentbox installer switches it on when it installs
  Paseo (issue in MaxGierlachowski/agentbox).
- A host part runs with the backend's rights. That is acceptable only because it ships with Agentbox UI and
  is reviewed with it; the boundary for third-party code remains the sandbox.
- The system bot (ADR 0032) sees agent events through the inbox entries of agent sources: with the plugin off
  it sees Hermes events only.
