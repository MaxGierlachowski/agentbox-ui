# 0031 – Board tools for chats: a built-in MCP server in every Hermes profile

- Status: accepted (keeps [0020](0020-other-profiles-on-the-board.md), [0022](0022-chat-tab-apart-from-the-board.md), [0026](0026-snooze-and-archive.md), [0028](0028-archive-on-the-board.md); extends [0016](0016-library-skills-and-mcp-servers.md))
- Date: 2026-12-16

> Extended by [0032](0032-system-bot.md): the system bot's own profile `<profile>-ace` gets a discovery file
> that points at the served board, with its own token (`data/system-bot-token`) limited by its autonomy.

## Context

Everything the board does is a REST call of the backend: list cards, read a thread, create and start a card,
write into it, move it, archive, snooze, the Chat tab, agents, the inbox. A Hermes chat could only reach that
with `curl` and the board token from the backend's `.env`: not discoverable, not automatic, and with full
access (pairing, devices, plugin secrets, files). The wish: in any chat, ask Hermes to move tasks to Done,
read another card's thread, or create and start new cards, without setting anything up.

## Decision

1. **A built-in MCP server, `agentbox-ui mcp` (stdio)**, in the backend package (`server/src/mcp-server.mjs`).
   MCP rather than a Hermes plugin: it is the one tool interface Hermes loads per profile, and it needs no
   second copy of the board's logic. Every tool is one or a few calls of the local REST API, so changes take
   the same path as UI actions and reach every open client live over SSE.
2. **Thirteen tools** with descriptions an LLM can use without docs: `board_list` (column, search, archived,
   snoozed, system), `thread_read` (metadata, the latest N messages, paging back, long tool outputs cut),
   `card_create` (prompt, title, model; `draft` = only create), `thread_send`, `thread_interrupt`, `card_move`
   (`new|doing|waiting|done|auto`), `card_archive` (and restore), `card_snooze` (until / minutes / cancel),
   `chat_list`, `chat_start`, `agents_list`, `agent_timeline`, `inbox_read`. The server's MCP instructions
   explain columns, ids and how a chat finds itself.
3. **Mandatory in every Hermes profile.** On start and on every library scan (every
   `AGENTBOX_UI_LIBRARY_INTERVAL` seconds; its own timer when the library is off) the backend writes
   `mcp_servers.agentbox-ui` into the `config.yaml` of the Hermes home and of every `profiles/<name>/` (a
   profile without one gets a `config.yaml` with just this entry). An entry that is missing, set to
   `enabled: false`, or changed in any way is put back. Nothing is written when it is already right (no
   churn, no `.bak`). The library's YAML writer keeps comments and everything else in the file. There is no
   environment variable or setting to switch it off.
4. **Built in and locked in Skills & MCPs.** The library lists it with a *Built in* badge and a note; it has no
   switch, no edit, no sync, no *Always keep in sync*, no remove. The library API refuses those changes with
   403 (adding a server of that name included), not only the UI. *Test connection* works.
5. **Hermes only.** Claude Code and Codex configs (the agents Paseo starts) are never written, and the library
   does not sync it there. Paseo agents do their work inside a card; managing the board stays with Hermes chats.
6. **Its own token, scoped.** `<data dir>/mcp-token` (0600, created on start). It is accepted only on direct
   loopback requests (no forwarding headers: not through a tunnel, a proxy or iroh) and only for the routes
   the tools use (`SCOPE` in `server/src/mcp-access.mjs`). Bodies are text only (no images, audio or files,
   which could name a local path), no test chats. Never: pairing, devices, plugins and their secrets, the
   library, settings, files, notify, answering approvals, deleting. A draft moved to Done is deleted, so that
   move is refused too. Hermes subagent timelines only of agents a chat on this board started.
7. **Profile isolation without fights.** The entry is the same whichever Agentbox UI writes it: node, our CLI,
   and the profile's own home (`AGENTBOX_UI_MCP_HERMES_HOME`, `AGENTBOX_UI_MCP_PROFILE`), never a URL or a
   token. The backend writes `<its HERMES_HOME>/agentbox-ui-mcp.json` (0600: URL, token file path, profile);
   the MCP process reads the file of *its* profile on every call. A profile's chats therefore reach only the
   board of the backend that serves that profile (ADR 0020: one profile per backend). A profile no backend
   serves gets the tools, and every call says so clearly ("no Agentbox UI serves the board of Hermes profile
   …") instead of showing another profile's board. Two backends for two profiles write identical entries.
8. **Loaded without restarting the gateway.** After writing, the backend calls the gateway's `reload.mcp`
   (JSON-RPC, as Hermes' own clients do). Hermes honours `approvals.mcp_reload_confirm`: when it answers
   `confirm_required`, the backend does not force it: the log says how, and the next gateway start loads it.
   (Until 0.23 a note in the inbox said so after every update; nobody could act on it.)
9. **Traceable.** Writes through the token are logged as `mcp: <method> <path>`, a hand-moved column stores
   `by: "mcp"` in `board.json`, the actor of any further log line is `mcp`.

## Why

- **Mandatory (maintainer decision, 2026-12-16):** the tools are how a chat manages Agentbox UI itself; an off switch, a
  stale entry or one disabled by an agent editing `config.yaml` would silently take that away. Restoring on
  every scan also covers profiles created later (the project switcher) within seconds.
- **No URL or token in the entry:** `config.yaml` is read, copied and edited by agents and the library; the
  token stays in the data dir. Entries independent of the backend are what lets several backends (one per
  profile) coexist without overwriting each other every few seconds.
- **Scoped token instead of the board token:** a chat that is talked into misusing the tools can still only do
  what the user can do on the board itself, never pair a device or read a plugin's credentials.
- **The calling session:** a stdio MCP server runs once per gateway and profile and serves all its chats; the
  call carries no session id (checked in Hermes' `tools/mcp_tool.py`). Tools therefore take ids, and the
  instructions tell the chat to read its own from `$HERMES_SESSION_ID` (terminal tool).
- **stdio only, no Streamable-HTTP endpoint:** every client that matters here starts stdio servers; an HTTP
  endpoint would be a second door into the backend with its own auth. Can be added if a remote client needs it.

## Consequences

- Every Hermes chat has 13 more tools in its tool list.
- A user who wants a server named `agentbox-ui` of their own cannot have one in a Hermes profile.
- Two Agentbox UI installs at different paths (or under different node binaries) would rewrite each other's
  command; one install per machine is the supported setup.
- Labels / Hermes projects are not on `main` yet: `card_create` and `board_list` have no label parameter;
  they follow when labels land.
- Moving an install changes the entry's paths: the next start rewrites every profile's entry and asks Hermes to
  reload.
