# Configuration

All settings of the backend. A template with every variable: [`.env.example`](../.env.example).
Related: [self-hosting.md](self-hosting.md) · [security.md](security.md) · [architecture.md](architecture.md).


Settings come from CLI flags, then environment variables, then `.env`, then the defaults. The former `KANBAN_*` names (from when the project was called hermes-kanban) still work as aliases, and `hermes-kanban` is still accepted as the CLI name.

| Env var | Flag | Default | Purpose |
|---|---|---|---|
| `AGENTBOX_UI_PORT` | `--port` | `8787` | Local port. |
| `AGENTBOX_UI_HOST` | `--host` | `127.0.0.1` | Address to bind. Loopback only (`127.0.0.1`, `::1`, `localhost`); anything else is refused. |
| `AGENTBOX_UI_TOKEN` | `--token` | generated | Login token (`AGENTBOX_UI_AUTH=token`): the web app's sign-in on the backend's own page, the desktop app's "Backend on this machine". |
| `AGENTBOX_UI_AUTH` | `--auth` | `token` | `token`: board token, device cookies and pairing (standalone). `proxy`: a reverse proxy such as an agentbox signs users in ([agentbox.md](agentbox.md)). |
| `AGENTBOX_UI_PROXY_SECRET` | – (env or `.env` only) | – | Proxy mode: the shared secret the proxy sends as `X-Agentbox-Proxy-Secret`. At least 16 characters; never a flag. |
| `AGENTBOX_UI_BOXES_SELF` | – (env or `.env` only) | off | `1`: Ace answers other boxes from released facts without a person ([ADR 0055](decisions/0055-connected-boxes.md)). Off, he only suggests. |
| `AGENTBOX_UI_BOXES` | – (env or `.env` only) | off | `1`, only together with `AGENTBOX_UI_MEMBERS=1`: this box can be connected with others ([ADR 0055](decisions/0055-connected-boxes.md)). agentbox sets it. Off, `/api/boxes*` answers 404 and the app shows nothing of it. |
| `AGENTBOX_UI_BOX_URL` | `--box-url` | `http://127.0.0.1:7777` | Where agentbox listens on this machine: questions to other boxes go out through it. Only for tests and two boxes on one machine. |
| `AGENTBOX_UI_MEMBERS` | – (env or `.env` only) | off | `1`: the box has several people. Every request must name one in `X-Agentbox-Actor`, and their rights count ([ADR 0053](decisions/0053-people-and-rights.md)). Proxy mode only. |
| `AGENTBOX_UI_BASE_PATH` | `--base-path` | – | URL prefix the browser sees, e.g. `/hermes`. Requests may arrive with the prefix stripped (Caddy `handle_path`) or kept. The backend writes it into the web app it serves (`index.html` and the bundles). |
| `AGENTBOX_UI_PAIRING` | `--pairing` | `devices` | Who may create pairing codes: `devices` (every paired device and the host, Settings → Devices) or `host` (only requests on the host itself). Renaming and removing devices stay open to paired devices. [ADR 0048](decisions/0048-device-management-from-paired-devices.md) |
| `AGENTBOX_UI_PAIRING_URL` | `--pairing-url` | – | Proxy mode: the page the "Pair device" button opens (e.g. `/devices/?pair=1`), instead of minting codes here. |
| `AGENTBOX_UI_SERVE_UI` | `--ui` | `on` | `off` = headless, API only. |
| `AGENTBOX_UI_DIR` | `--ui-dir` | `app/dist-web` | The web app to serve (the app's web export, `npm run build`). |
| `AGENTBOX_UI_URL` | `--ui-url` | – | Public URL of the web app (e.g. `https://<user>.github.io/agentbox-ui/app/`), used in iroh pairing links. |
| `AGENTBOX_UI_CORS_ORIGINS` | `--cors-origins` | – | Extra origins (comma separated) whose pages may call the API with the token (Bearer, no cookies). The desktop app's `tauri://localhost` is always allowed. |
| `AGENTBOX_UI_REMOTE` | `--remote` | `off` | `off` \| `iroh` \| `tailscale-funnel` \| `tailscale-serve` \| `cloudflare`. Always `off` in proxy mode. |
| `AGENTBOX_UI_LANG` | `--lang` | `en` | Language of server-generated texts (`en`, `de`). The app follows the language of the browser or the system. |
| `AGENTBOX_UI_DATA_DIR` | `--data-dir` | `./data` | Everything Agentbox keeps: `board.json` (columns, drafts, links, snoozes, archive), `quick-chat.json` (Chat tab, archive, snoozes), `inbox.json`, `automations.json`, `media/`, paired devices, tunnel state, VAPID keys and push subscriptions. Moving it moves the board. |
| `AGENTBOX_UI_IMAGE_ROOTS` | `--image-roots` | – | Extra directories (separated by `:`) whose images transcripts may show. Always allowed: Hermes' image cache; while the Paseo plugin is on also `PASEO_HOME` and Paseo's `paseo-attachments-*` temp dirs. |
| `AGENTBOX_UI_FILE_ROOTS` | `--file-roots` | home directory | Directories (separated by `:`) whose files chats may open in the preview and download, hidden directories excluded. MEDIA attachments are allowed outside them. Rules and denylist: [security.md](security.md#files-in-chats). |
| `AGENTBOX_UI_FILE_PREVIEW_MB` | `--file-preview-mb` | `25` | Largest image, audio or PDF shown inline in the file preview. |
| `AGENTBOX_UI_FILE_DOWNLOAD_MB` | `--file-download-mb` | `200` | Largest file (and video) served for download. |
| `PASEO_HOME` | `--paseo-home` | `~/.paseo` | Paseo plugin (default of its setting): Paseo home, allowed as an image root. |
| `HERMES_HOME` | `--hermes-home` | `~/.hermes` | Hermes data dir: `state.db`, `gateway.sock`. The board stays empty until `state.db` exists. |
| `AGENTBOX_UI_PASEO` | `--paseo` | – | `off` keeps the bundled Paseo plugin off on this backend even when it is switched on in Settings → Plugins. The plugin itself is off by default, except on a box ([features.md, Paseo](features.md#paseo)). |
| `AGENTBOX_UI_PASEO_SOURCE` | `--paseo-source` | `auto` | Paseo plugin (default of its setting *source*): `mcp` (paseo-mcp ≥ 0.4.0 events), `daemon` (direct connection) or `auto` (mcp when available, otherwise daemon). |
| `PASEO_MCP_COMMAND` | `--paseo-mcp-command` | `paseo-mcp` if it is on `PATH` | stdio command for paseo-mcp. The event subscription runs with `PASEO_MCP_READONLY=1`; only an answer to a permission from the inbox starts a second, short-lived client without it. |
| `PASEO_MCP_URL`, `PASEO_MCP_TOKEN` | `--paseo-mcp-url`, `--paseo-mcp-token` | – | Paseo plugin's Streamable HTTP endpoint instead of stdio. Use a token with the `read` scope. |
| `PASEO_MCP_WRITE_TOKEN` | `--paseo-mcp-write-token` | – | HTTP only: a token allowed to call `paseo_respond_permission`. |
| `AGENTBOX_UI_PASEO_RESPOND` | `--paseo-respond` | `on` | `off` = the inbox shows Paseo permissions but cannot answer them. |
| `AGENTBOX_UI_PUSH` | `--push` | `on` | `off` disables Web Push. |
| `AGENTBOX_UI_PUSH_SUBJECT` | `--push-subject` | `AGENTBOX_UI_URL` if https | VAPID subject (`mailto:` or `https:`); Apple rejects anything else. |
| `AGENTBOX_UI_FCM_SERVICE_ACCOUNT` | `--fcm-service-account` | – | Firebase service-account JSON: push to the native Android app through FCM, next to Web Push. See [app.md](app.md). |
| `AGENTBOX_UI_INBOX_DAYS`, `AGENTBOX_UI_INBOX_MAX` | `--inbox-days`, `--inbox-max` | `30`, `1000` | How long / how many inbox entries are kept. |
| `AGENTBOX_UI_AUTOMATIONS` | `--automations` | `on` | `off` = no cron / webhook runs in the inbox ([ADR 0014](decisions/0014-automations-in-the-inbox.md)). |
| `AGENTBOX_UI_AUTOMATIONS_BACKFILL_HOURS` | `--automations-backfill-hours` | `0` | First start only: also add the runs of the last N hours. Later starts continue where the last one stopped. |
| `AGENTBOX_UI_AUTOMATIONS_IGNORE` | `--automations-ignore` | – | Job names, job ids or webhook routes (comma separated, case-insensitive) that never go into the inbox. |
| `AGENTBOX_UI_AUTOMATIONS_INTERVAL` | `--automations-interval` | `15` | Seconds between scans of `$HERMES_HOME/cron/output` and the webhook sessions (minimum 5). |
| `AGENTBOX_UI_LIBRARY` | `--library` | `on` | `off` = no Skills & MCPs tab (the API answers 404). See [Library](#library-skills--mcps). |
| `AGENTBOX_UI_ACCOUNTS_CMD` | `--accounts-cmd` | `paseo-claude-accounts` if on PATH | paseo-multi-account's CLI for the account pool of the usage-limit indicator (a path to its `.mjs` works); `off` = from the limit message alone. See [features.md, Usage limits](features.md#usage-limits). |
| `AGENTBOX_UI_LIMIT_RESUME` | `--limit-resume` | `on` | Continue blocked work once its account is free again (a Paseo agent via `paseo_send_message`, else a turn of its chat; once per limit). `off` = indicator only. [ADR 0021](decisions/0021-limit-blocks-until-work-goes-on.md). |
| `AGENTBOX_UI_LIMIT_GRACE_MINUTES` | `--limit-grace-minutes` | `2` | Minutes after a reset time before the work counts as free again. |
| `AGENTBOX_UI_MID_TURN_INPUT` | `--mid-turn-input` | `steer` | A message sent while the session's turn is running. `steer`: joins the running turn via Hermes' `session.steer`, after its current tool batch; a rejected steer (not running any more, a managed worker, unsupported) falls back to `queue`. A slash command (`/...`) is always `queue`, never steered. `queue`: always waits in Hermes' FIFO, the next turn. See [features.md, Mid-turn input](features.md#mid-turn-input). |
| `AGENTBOX_UI_STEER_TIMEOUT_MS` | `--steer-timeout-ms` | `45000` | How long a `session.steer` call may take before giving up on an answer. A steer that times out is never retried as `prompt.submit` (Hermes may still apply it a moment later, which would duplicate the message) — it is marked `unknown` and resolved later once the transcript shows what happened. |
| `AGENTBOX_UI_LIBRARY_TARGETS` | `--library-targets` | – | Extra library targets, separated by `:`: `kind=path[=label]` with kind `hermes`, `claude` or `codex`. |
| `AGENTBOX_UI_LIBRARY_INTERVAL` | `--library-interval` | `10` | Seconds between scans for outside changes to skills and MCP configs (minimum 2). |
| `AGENTBOX_UI_CLAUDE_DIR` | `--claude-dir` | `~/.claude` | The default Claude Code config dir (user MCPs then in `<dir>/.claude.json` instead of `~/.claude.json`). |
| `CODEX_HOME` | `--codex-home` | `~/.codex` | Codex home (a library target when it exists). |
| `AGENTBOX_UI_HERMES_BIN` | `--hermes-bin` | `hermes` | The Hermes CLI, for *Test connection* of Hermes servers and the skills registry. `off` = never call it. |
| `AGENTBOX_UI_PRICES` | `--prices` | `on` | List prices of models for Settings → Usage, loaded once a day from models.dev, else from OpenRouter; the last ones stay in `data/prices.json`. The request carries nothing about this backend. `off` = no request, the figures are Hermes' own estimates. |
| `AGENTBOX_UI_SUGGEST_DAY` | `--suggest-day` | `86400` | How long a day is for Ace's suggestions of the first two weeks, in seconds (at least 5). Shorter only to try them ([ADR 0050](decisions/0050-ace-suggests-in-the-first-two-weeks.md)) |
| `AGENTBOX_UI_PLUGINS` | `--plugins` | `on` | `off` = no plugin is loaded and `/api/plugins` answers with an empty list ([plugins.md](plugins.md)). Which plugins are on and their settings live in `data/plugins/config.json`, set in Settings → Plugins. |
| `AGENTBOX_UI_PLUGINS_DEV` | `--plugins-dev` | `off` | `on` = also list developer plugins (the example plugin). |
| `AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST` | `--plugins-http-localhost` | `off` | `on` = a plugin may reach a server entered in its settings over plain http, but only on `localhost`, `127.0.0.1` or `[::1]` (a local test instance, e.g. Plane in Docker). Everything else stays https-only ([ADR 0029](decisions/0029-network-host-from-a-setting.md)). |
| `AGENTBOX_UI_PLUGIN_<ID>_<KEY>` | – | – | A plugin's secret setting from the environment (wins over the one saved in Settings), e.g. `AGENTBOX_UI_PLUGIN_EXAMPLE_TOKEN`. |
| `AGENTBOX_UI_UPDATE_CHECK` | `--update-check` | `on` | Daily check for a new release; puts one inbox entry per newer release. Only for a git checkout and not in proxy mode ([self-hosting.md](self-hosting.md#updating)). `off` = no requests to GitHub. |
| `AGENTBOX_UI_UPDATE_REPO` | `--update-repo` | `MaxGierlachowski/agentbox-ui` | `owner/name` whose GitHub Releases the check and `agentbox-ui update` follow (a fork that publishes its own releases). |
| `AGENTBOX_UI_UPDATE_PRERELEASE` | `--update-prerelease` | `off` | `on` = release candidates (`vX.Y.Z-rc.N`) count as updates too. |
| `AGENTBOX_UI_NOTIFY_TOKEN` | `--notify-token` | – | Optional second token that may only call `POST /api/notify` (scripts, other Hermes profiles). `agentbox-ui notify` prefers it. In proxy mode it is the only way for scripts, and only on direct loopback. |
| `PASEO_DAEMON_URL` | `--paseo-url` | from `PASEO_MCP_CONFIG`, else `ws://127.0.0.1:6767/ws` | Paseo daemon. |
| `PASEO_MCP_CONFIG` | `--paseo-mcp-config` | `~/.config/paseo-mcp/config.json` | Where the daemon URL is read from. |
| `PASEO_OPS_FILE` | `--paseo-ops-file` | `$HERMES_HOME/ops-loop/paseo.json` | Optional agent goal / phase file. |
| `IROH_GATEWAY_BIN` | `--iroh-gateway-bin` | auto-download | Path to an `iroh-gateway` binary. |
| `IROH_RELAY_URL` / `IROH_RELAY_TOKEN` | `--iroh-relay` | n0 public relays | Your own [iroh-relay](https://github.com/irohkit/iroh-bridge/blob/main/deploy/relay/README.md). |
| `TS_AUTHKEY`, `TS_HOSTNAME` | `--ts-authkey` | – / `agentbox-ui` | Tailscale modes. |
| `CLOUDFLARED_BIN`, `TAILSCALE_BIN`, `TAILSCALED_BIN` | – | from `PATH` | Tunnel binaries. |

The `PASEO_*`, `AGENTBOX_UI_PASEO_*` and `AGENTBOX_UI_ACCOUNTS_CMD` variables are read only by the Paseo plugin, as the defaults of its settings (a value saved in Settings → Plugins → Paseo wins); with the plugin off they do nothing.

## Library (Skills & MCPs)

The library tab finds its targets itself ([ADR 0016](decisions/0016-library-skills-and-mcp-servers.md)):

| Target | Found at | Skills | MCP servers |
|---|---|---|---|
| Hermes (id `hermes`) | `HERMES_HOME` (default `~/.hermes`) | `skills/[<category>/]<name>/SKILL.md`, off: `skills.disabled` | `mcp_servers:` in `config.yaml` |
| Hermes profile (`hermes:<name>`) | `<home>/profiles/<name>/` | same | same |
| Claude Code (`claude`) | `AGENTBOX_UI_CLAUDE_DIR` or `~/.claude` | `<dir>/skills/<name>/SKILL.md` | `mcpServers` in `~/.claude.json` |
| Claude per Paseo provider (`claude:<provider>`) | `agents.providers.<id>.env.CLAUDE_CONFIG_DIR` in `PASEO_HOME/config.json`, for providers with `extends: "claude"` | `<dir>/skills/` | `mcpServers` in `<dir>/.claude.json` |
| Codex (`codex`) | `CODEX_HOME` or `~/.codex`, if it exists | `skills/` | `[mcp_servers.*]` in `config.toml` |
| Extra | `AGENTBOX_UI_LIBRARY_TARGETS=claude=/srv/claude-ci=CI:hermes=/opt/hermes-lab` | by kind | by kind |

Disabled Paseo providers are listed as optional targets (not preselected). A target whose folder is not
writable is read-only in the UI. What Agentbox keeps for the library, in `AGENTBOX_UI_DATA_DIR`:

- `library.json` (`0600`): per item the target set ("always synced"), the hash of the last edit, copy or link, auto-sync.
- `library/disabled-mcp.json` (`0600`): Claude servers switched off (Claude Code has no off switch), with their values.
- `library/disabled/<target>/`: Claude and Codex skills switched off.
- `library/trash/`: removed or replaced skill folders (for undo; delete it whenever you like).

## Board tools for chats (built-in MCP server)

Nothing to configure, and nothing to switch off ([ADR 0031](decisions/0031-board-tools-for-chats.md)). What
the backend writes:

- `mcp_servers.agentbox-ui` in `config.yaml` of `HERMES_HOME` and of every `<home>/profiles/<name>/` (a
  profile directory without `config.yaml` gets one with just this entry):
  `command: <node>`, `args: [<install>/server/bin/agentbox-ui.mjs, mcp]`,
  `env: { AGENTBOX_UI_MCP_HERMES_HOME: <profile home>, AGENTBOX_UI_MCP_PROFILE: <name> }`. Checked on start
  and on every library scan (`AGENTBOX_UI_LIBRARY_INTERVAL`, default 10 s); put back when missing, off or
  changed.
- `<HERMES_HOME>/agentbox-ui-mcp.json` (`0600`): the backend's local URL, the token file and the profile; only
  for the profile this backend serves. The MCP process of a profile reads it on every call.
- `AGENTBOX_UI_DATA_DIR/mcp-token` (`0600`): the MCP server's token. Loopback only and limited to the tools'
  routes; it is not the board token and never appears in `config.yaml`. Delete it to rotate (a new one is
  made on the next start).

Claude Code and Codex configs are never written. The entry is locked in the library tab.

## Projects and labels

Nothing to configure ([ADR 0038](decisions/0038-projects-and-labels.md)). Projects live in Hermes
(`<HERMES_HOME>/projects.db`, written through the gateway); new project folders go to `~/projects/<slug>`. Labels
live in `board.json` (`labels`, `cardLabels`, `labelSent`). Once a label names a bot, the backend writes to the
served profile:

- `<HERMES_HOME>/plugins/agentbox-labels/` (`plugin.yaml`, `__init__.py`), enabled with
  `hermes plugins enable agentbox-labels` (`plugins.enabled` in `config.yaml`).
- `delegation.backend: agentbox-labels` and `delegation.backends.agentbox-labels.profiles` (the bot profiles and
  their labels) in `config.yaml`. A `delegation.backend` other than `default` is never replaced. Remove both
  keys and disable the plugin to undo it; the backend wires it again only while a label has a bot.

## The system bot "Ace"

Runtime settings, not environment variables: **Settings → Ace** in the app, stored in
`AGENTBOX_UI_DATA_DIR/settings.json` (`GET`/`PUT /api/settings`; [ADR 0032](decisions/0032-system-bot.md)).

| Setting | Default | Meaning |
|---|---|---|
| `systemBot.enabled` | `false` | Ace on or off |
| `systemBot.name` | `Ace` | visible name (Chat tab, Settings, push) |
| `systemBot.autonomy` | `normal` | `cautious` (only ask), `normal` (move, archive, snooze, drafts), `full` (also start, write, stop) |
| `systemBot.events` | all on | `column`, `turn`, `agent`, `inbox`, `idle` |
| `systemBot.idleHours` | `24` | a waiting card counts as left lying after this |
| `systemBot.debounceSeconds` | `45` | events of one card are bundled for this long |
| `systemBot.budgetPerDay` | `10` | posts per day; beyond that only the log |
| `systemBot.pauseMinutes` | `10` | pause per card after a post (questions pass) |
| `systemBot.dedupeDays` | `7` | the same message is not posted again within this |
| `systemBot.minConfidence` | `70` | below it (percent) his actions are undone and he asks |
| `systemBot.quietHours` | `22:00`–`07:00` | posts without push; `null` = none |
| `systemBot.suggest` | `true` | on a box: looks for two weeks what would help and suggests it, then goes off by itself ([ADR 0050](decisions/0050-ace-suggests-in-the-first-two-weeks.md)) |
| `systemBot.project` | `null` | project (id) of what Ace creates without naming one; `null` = Default ([ADR 0043](decisions/0043-ace-asks-a-hidden-helper.md)) |
| `systemBot.consult.perDay` | `10` | questions to other agents per day; `0` switches them off |
| `systemBot.consult.parallel` | `2` | questions open at the same time |
| `systemBot.consult.timeoutMinutes` | `10` | longest run time of a helper; waiting for your approval does not count |
| `systemBot.consult.cooldownHours` | `24` | the same question to the same profile again only after this |
| `systemBot.consult.answerChars` | `6000` | longer answers are cut |
| `models.systemBot` | gateway default | his model (`{provider, model}`) |
| `models.chat` | gateway default | model of new chats without a pick of their own |

What the backend writes once Ace is on: the Hermes profile `<profile>-ace` (through the gateway's
`profiles.create`, cloned from the served profile), its `agentbox-ui-mcp.json` (the served board's URL, the
token file `system-bot-token`, the served profile), plus `settings.json`, `system-bot.json` and
`system-bot-token` in the data dir.

How long an approval of a helper waits is Hermes' own `approvals.timeout` (seconds, default 300) in the `config.yaml` of the
profile that is asked. Agentbox never changes it.

Once Ace asks another profile, the backend also writes into **that** profile
([ADR 0043](decisions/0043-ace-asks-a-hidden-helper.md)): `plugins/agentbox-consult/`, enabled with
`hermes plugins enable agentbox-consult` and loaded without a gateway restart, and one policy file per question in
`agentbox-ui-consult/`. To undo it set `systemBot.consult.perDay` to `0`, run
`hermes -p <profile> plugins disable agentbox-consult` and delete the plugin folder. Keep the policy files as long as
the helpers' sessions exist: they keep those sessions closed.

So that he improves himself ([ADR 0034](decisions/0034-ace-conversations-and-self-improvement.md)), the
backend also sets these keys in `<profile>-ace/config.yaml` (once per start, idempotent, comments kept;
the served profile is never touched):

| Key | Value | Why |
|---|---|---|
| `memory.memory_enabled` | `true` | his memory is on |
| `memory.nudge_interval` | `2` | memory review every 2nd user turn (Hermes default 10) |
| `memory.write_approval` | `false` | the headless review may write; you remove entries in Settings |
| `skills.creation_nudge_interval` | `6` | skill review after 6 tool iterations (default 10) |
| `skills.write_approval` | `false` | as above, for skills |
| `auxiliary.background_review.enabled` | `true` | the review runs after turns |

After each conversation turn and feedback run the backend also starts a review explicitly (`/refine`
through the gateway). Routes for Settings: `GET`/`PUT {enabled}`/`DELETE /api/system-bot/skills/:name`,
`DELETE /api/system-bot/memory/:id`.

## Remote modes compared

| Mode | Account needed | App on the phone | Stable address | Notes |
|---|---|---|---|---|
| **`iroh`** (recommended) | none | no; the web app runs iroh in the browser (WASM), the phone apps natively | yes: the endpoint id plus the web app's URL | End-to-end encrypted, browsers through a relay (n0's public relays or your own), the phone apps directly where they can. The gateway allow-lists paired devices. For browsers the web app has to be hosted somewhere static once (GitHub Pages works). |
| `tailscale-funnel` | Tailscale (free) | no | yes: `https://<host>.<tailnet>.ts.net` | Runs its own userspace `tailscaled` (state in the data dir). Public URL, protected by device cookies. |
| `tailscale-serve` | Tailscale | Tailscale app | yes | Reachable only inside the tailnet. |
| `cloudflare` (fallback) | none | no | no: a new `trycloudflare.com` URL on every start | Quick tunnels have no SLA, and Cloudflare documents no SSE support for them. Kept as a fallback only. |

In every mode the backend stays on `127.0.0.1`:

- New devices are paired from any paired device (Settings → Devices) or the host (`agentbox-ui pair`);
  `AGENTBOX_UI_PAIRING=host` keeps it to the host.
- Failed logins are rate-limited.
- iroh requests are authorised by the gateway-verified `X-Iroh-Remote-Id`. It is trusted only from the local gateway child, and tokens and cookies are ignored for these requests.

## Autostart (macOS)

```bash
node server/scripts/launchd-plist.mjs --remote iroh > ~/Library/LaunchAgents/io.github.hermes-ui.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.github.hermes-ui.plist
```

`server/examples/io.github.hermes-ui.plist` shows the shape of the plist. Checks, restart and removal:
[self-hosting.md](self-hosting.md#macos-launchagent).

## Voice

Under Settings → General → Voice → **Read aloud**, choose **Agentbox** to use the provider
and voice configured under `tts` in Hermes. No extra executable or credentials are needed.
The backend checks for the speech route over the existing gateway connection without sending
text. This checks route support only. Provider setup and audio compatibility are tested on playback.

For each excerpt the app requests a saved assistant reply by message ID and excerpt number.
The backend checks access, looks up the text, skips code and link destinations, and sends
the excerpt to `POST /api/audio/speak`. It returns the decoded audio with caching disabled.
Web and desktop may fetch one excerpt ahead. If the first one cannot play, the app tries a
matching local browser voice. The phone app plays one temporary audio file at a time and
deletes it on completion or stop. Without Hermes, only local browser voices are available.

**Always Agentbox** uses the speech-to-text service configured in Hermes, such as Whisper.
The backend checks `stt_available` through the gateway before offering this choice.
Web and desktop transcribe in parts when live audio is available. Otherwise they send
snapshots. On stop, the client sends the remaining audio or the complete recording for
short takes and on phones. The result goes into the editable message field.

Both choices stay on this client across accounts. Check each account's provider settings.
A local provider can process text or recordings on the host. A cloud provider may receive
the excerpts or audio and may charge for use. The browser or device recognizer can also
use its own online service.
