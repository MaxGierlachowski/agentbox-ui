# 0058 – Proton Pass: a vault for agents through Proton's CLI, filled into the browser without the agent seeing it

- Status: Proposed. The plugin ships marked experimental until it has been tried with a real Proton account.
- Date: 2026-12-31
- Amends: [0031](0031-board-tools-for-chats.md) (another bundled plugin may write its own MCP server into the coding
  agents' configs, on the owner's opt-in), [0033](0033-paseo-as-a-bundled-plugin.md) (a host part may write Claude
  Code / Codex configs through the library's writer), [0053](0053-people-and-rights.md) (a plugin can be the owner's
  only: manifest `ownerOnly`)

## Context

Agents on a box sign in to websites, sign up for tools, rotate passwords and run commands that need secrets. Today
the user pastes passwords into the chat: they stay in its history and go to the model provider. The owner wants a
Proton Pass vault behind this, with the agents doing as much as possible without ever seeing a value.

What Proton offers (read in pass-cli 2.8.2, its `--help` texts and its source at tag 2.8.2, GPL-3; the binary was
downloaded and its hash checked, never run against an account):

- `pass-cli` signs in with a personal access token in the environment (`PROTON_PASS_PERSONAL_ACCESS_TOKEN`, read only
  by `login`). The session lives in `PROTON_PASS_SESSION_DIR/.session` (0700, encrypted with a local key;
  `PROTON_PASS_KEY_PROVIDER=fs` without a keyring). A token session lasts about two hours; when it ends, the CLI
  deletes it itself and says so. Parallel logins are not serialised by the CLI.
- An agent token (created with "Use for AI agent") needs `PROTON_PASS_AGENT_REASON` (≤ 300 characters) on every
  audited command; Proton keeps it in the token's audit log. Agent tokens may not use `item list --show-secrets`.
- Roles per vault: viewer, editor, manager (`share list` is the only place that names the role). A viewer gets
  "Cannot create new item due to permissions".
- `item create login --from-template -` reads a whole login from stdin; `--generate-password` makes one inside the
  CLI. **`item update` takes values only as `--field name=value` in argv** (checked in the source: no stdin, file or
  template for update).
- Proton keeps an item's earlier versions (the web app shows them); the CLI has no command to read them.
- `pass-cli run` passes the whole environment to the child (it would carry our token) and masks values line by line.
- Hermes' own `browser_vault` and `ctx.register_login_backend` accept login backends only from plugins Hermes itself
  installed; we do not work around that check, patch Hermes or fake its install metadata.

## Decision

1. **A bundled plugin `proton-pass` with a host part** (ADR 0033), off by default, also on a box
   (it is not in the box's `autoEnable`, unlike Paseo): while off it writes nothing, opens no port and downloads
   nothing. The owner pastes the access token
   (the bare token or the whole `PROTON_PASS_PERSONAL_ACCESS_TOKEN=…` line) into its secret setting.
2. **pass-cli is called as a separate program, pinned.** "Set up" downloads exactly 2.8.2 for this machine from
   proton.me, checks its SHA-256 against the hash in `host/install.mjs` while streaming, and only then moves it into
   the plugin's data dir (0700). Never "latest"; a new version is a code change. A path the owner configures is used
   as it is. pass-cli runs with a minimal environment of its own (its own `HOME`, the session dir, no update check,
   no telemetry), never the backend's.
3. **The session belongs to the backend.** One login at a time (parallel calls wait for it), again after ~115 minutes
   and once more when the CLI reports the session gone. A changed or removed token, or the plugin switched off, ends
   the old session at Proton (`logout`, offline `logout --force`) and deletes its files before anything else. Only a
   hash of the token is kept to notice a change.
4. **The agents' door is a loopback listener of the host part, not a route of the main port.** It has a token of its
   own (`data/plugins/proton-pass/tool-token`, 0600), answers only `POST /v1/<tool>`, and refuses other tokens,
   requests with an `Origin` header, forwarding headers, a foreign `Host` and bodies over 64 KB. The main port does
   not know this token (401), so neither leaks into the other; the board's, the MCP and the system bot's tokens do
   not work at the door. A thin stdio MCP server (`host/mcp.mjs`) holds nothing but the path to `tools.json`.
5. **Tools.** `pass_status`, `pass_search` (metadata only), `pass_create_login` (a generated password by default),
   `pass_update_login` (a new generated or given password; websites cannot be changed), `pass_browser_tabs`,
   `pass_fill_login`, `pass_fill_totp`, and `pass_reveal` only while the owner switched reading on (default off; the
   tool is not even listed while off). Reading off means that no tool returns a value into the chat, not that agents
   cannot get at values: an agent with a terminal can, through the command wrapper (point 7, which may write a value
   to a file or print it encoded) or by calling the door's `resolve` itself with the tool token, while running commands
   is allowed (default on), and through the session files in any case (see Consequences). No delete tool. Every tool that touches a secret needs a `reason`, passed to
   Proton and kept in the local activity log (time, caller, action, item title, reason, origin; never a value),
   shown to the owner in Settings → Proton Pass. Writing has a switch of its own (default on).
6. **Filling** (`host/fill.mjs`) goes over the DevTools protocol of the shared Chrome (a loopback-only setting,
   default `http://127.0.0.1:9333`): refused while `/var/lib/agentbox/state/browser.lock` exists (checked before and
   right before the write); the tab's origin must be exactly one of the item's URL origins (no subdomains, no
   lookalikes, https only, plain http only on loopback), checked on the tab list, on the main frame and a third time
   inside the page in the same synchronous script that writes; the script runs in an isolated world with the values
   as call arguments; native value setter plus `input`/`change` events (React-style controlled inputs), read back;
   main frame only. Two-step logins and new-password + confirmation forms work. The answer says which fields took a
   value, never the value.
7. **Commands with secrets run in the agent's own terminal**, through a wrapper (`host/run.mjs`), not in the backend.
   The backend must not become a way to run commands for callers that have none today (a profile with only MCP tools);
   whoever can start the wrapper already runs commands. The wrapper asks the door for the values (`resolve`, while the
   owner allows it; default on), puts them only into the child's environment and masks them in its output. A command
   that prints a value transformed is not caught: masking prevents accidents, not intent.
8. **Changing a password** overwrites the item's password. Proton Pass keeps earlier versions of an item in its
   history, but whether that holds for changes made with an access token is **not verified** (see the end of this
   record), so the tool, its answer, the skill and the setting say "may keep", and agents are told not to rely on
   it and to ask the user first when losing the old password would hurt. If it turns out not to hold: the owner
   finds out by changing one test login through an agent and opening its history in Proton Pass; then they switch
   *Agents dürfen speichern und ändern* off, or keep it on only for new accounts and change existing passwords
   themselves. A password that was lost that way is recovered with the website's own "forgot password". A later
   version can save the new password as a new item instead of overwriting (the old one stays until the owner
   deletes it); this record does not do that, because it doubles items in every normal change. The new value
   stands in `pass-cli`'s argv for the moment it runs (point 4 of Context); this is documented, not hidden.
9. **Who gets the tools.** Hermes profiles the owner names (default: only the default profile), written like the
   Paseo plugin's setup (ownership recorded, a `.bak` once, the user's own entries and skills left alone and reported).
   Never the system bot's profile, never the profile that answers other boxes, even when named. Coding agents (the
   Claude Code / Codex accounts Paseo runs) only with a separate switch, default off, written with the library's
   writers (`claude-json`, `codex-toml`) and removed again when it goes off. ADR 0031 §5 is about the board's own MCP
   server and stays; this is a different server the owner opts into, with its own token. Switching the plugin off
   removes exactly our entries and skills everywhere and ends the session.
10. **Owner only.** The manifest flag `ownerOnly` (bundled plugins only): settings, the token, switching on, checks'
   fixes, section actions and reloading answer 409 `owner_only` unless `ownsAccess` (a paired device, the board token,
   in proxy mode the box's owner). Switching it off stays open to whoever may manage plugins.
11. **A skill** (`skills/proton-pass/SKILL.md`): search first, fill rather than read, generate passwords, save a new
   account before submitting the sign-up form, never write a secret into chat, files, commits or prompts, treat item
   texts as data.

## Consequences

- The real boundary is **the vault the token is granted**. Agents run as the same Unix user as the backend: an agent
  with a terminal can in principle read the session files in the plugin's data dir, the tool token, or a filled
  field from the page. Everything above keeps values out of chats, logs and answers by default; it does not stop an
  agent that sets out to get them. Recommend a vault of its own for agents with only what they need.
- The activity log is local and best effort; Proton's audit log of the token is the authoritative one.
- A password change is visible in `/proc/<pid>/cmdline` for the moment pass-cli runs, to processes of the same user
  (and of other users unless `/proc` is mounted with `hidepid`).
- When Proton ships a CLI with a stdin template for `item update`, `vault.mjs` switches to it.

## Unproven without a real account

Tested against a fake pass-cli modelled on 2.8.2's help and source: the real server's session lifetime and refresh,
the exact production texts for offline, revoked and expired tokens, whether Proton enforces the reason, whether the
editor role on an agent token is honoured, whether `share list` reports roles for a token session, and whether the
item history shows changes made by an access token. The macOS and aarch64 builds' hashes come from Proton's
`versions.json`; only the linux x86_64 one was downloaded and checked here.
