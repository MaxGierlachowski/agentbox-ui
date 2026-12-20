# Self-hosting

Agentbox UI runs on the same machine as Hermes Agent. You run the backend there. It serves the web app
itself; a static copy of the web app can also live on any other host. See also [architecture.md](architecture.md) and [security.md](security.md).

## Requirements

- **macOS or Linux.** The backend talks to Hermes over a Unix socket. Prebuilt `iroh-gateway`
  binaries exist for macOS and Linux on arm64 and x64; on other platforms set `IROH_GATEWAY_BIN`.
- **Node.js 24 or newer** (the backend uses `node:sqlite`). The repository pins a version in `.nvmrc`.
- **A running Hermes gateway.** The Hermes desktop app starts one; otherwise run `hermes gateway run`.
  The backend finds it through `$HERMES_HOME/gateway.sock` (default `~/.hermes`).
- **Optional:** Paseo (paseo-mcp ≥ 0.4.0 on the `PATH`, or a reachable daemon); `tailscale` /
  `tailscaled` or `cloudflared` for those remote modes.

The backend must run as the same user as Hermes: the gateway socket checks the Unix user.

## Install and start

```bash
git clone <repository-url> agentbox-ui && cd agentbox-ui
npm install                  # backend and shared code (npm workspaces)
npm --prefix app ci          # the app (its own lockfile); needed to build the web app
npm start                    # builds app/dist-web, then starts the backend on http://127.0.0.1:8787
```

On the first start the backend writes `AGENTBOX_UI_TOKEN` to `.env`. Open <http://127.0.0.1:8787/> and
sign in with it once on the pairing screen; a device cookie keeps you signed in. "Forget connection" in
Settings signs this browser out. The page can be installed as an app (Settings → General → Install app)
and sends Web Push notifications once you switch them on (Settings → Notifications).

`npm start` always rebuilds the web app first (`npm run build`, the app's web export). To start without a build, run `node bin/agentbox-ui.mjs serve`.
The CLI also has `pair`, `install-gateway` and `status` (gateway connection, remote state, paired
devices). The iroh gateway logs to `data/iroh/gateway.log`.

## Configuration

Settings come from CLI flags, then environment variables, then `.env`, then defaults. Copy
`.env.example` to `.env` as a starting point. The full table of variables is in the
[configuration.md](configuration.md). The ones you are most likely to set:

| Variable | Why |
|---|---|
| `AGENTBOX_UI_REMOTE` | `iroh` to reach the backend from a phone or tablet. |
| `AGENTBOX_UI_URL` | Public URL of the web app (a static copy, or the backend's own address behind a proxy); pairing links point there. |
| `AGENTBOX_UI_DATA_DIR` | Where state lives (default `./data`). |
| `HERMES_HOME` | If Hermes does not live in `~/.hermes`. |
| `AGENTBOX_UI_SERVE_UI` | `off` for a headless backend (API only). |
| `AGENTBOX_UI_LANG` | `de` for German server texts (card activity lines); the app follows the browser or the system. |
| `AGENTBOX_UI_PASEO` | `off` if you do not use Paseo. |
| `AGENTBOX_UI_IMAGE_ROOTS` | Extra directories whose images transcripts may show. Keep this narrow. |

## Remote access

The backend never opens a port. A remote mode starts a tunnel as a child process.

| Mode | Use when | What you need |
|---|---|---|
| `iroh` (recommended) | Phone, tablet or another computer, from anywhere | The native app, or the web app on a static host (GitHub Pages works); nothing else |
| `tailscale-funnel` | You want a fixed `https://<host>.<tailnet>.ts.net` address without iroh | A Tailscale account; one login |
| `tailscale-serve` | Access only from devices in your tailnet | Tailscale on every device |
| `cloudflare` | A quick test without any account | `cloudflared`; the URL changes on every start; no SLA and no documented SSE support |

Why iroh is the default: [ADR 0001](decisions/0001-iroh-instead-of-tunnels.md).

### iroh step by step

1. Host the web app somewhere static (see below) and note its URL. The native apps need none.
2. Start the backend:

   ```bash
   AGENTBOX_UI_REMOTE=iroh AGENTBOX_UI_URL=https://<user>.github.io/agentbox-ui/app/ npm start
   ```

   The first start downloads `iroh-gateway` from the iroh-bridge releases and verifies its SHA-256
   (or run `node bin/agentbox-ui.mjs install-gateway` beforehand). The gateway key is created in
   `data/iroh/`; it keeps your endpoint id stable across restarts.
3. Pair a device: run `node bin/agentbox-ui.mjs pair` on the host and scan the QR code with the phone's
   camera; it opens the web app with the pairing link. The code is valid for 10 minutes and works once.
4. For the native app, scan the same QR code from the app's pairing screen. In the desktop app, paste
   the link.

Without `AGENTBOX_UI_URL` the pairing link points at `http://127.0.0.1:8787`, which only works on the
host itself.

### Tailscale

Set `AGENTBOX_UI_REMOTE=tailscale-funnel` (or `tailscale-serve`). The backend runs its own userspace
`tailscaled` with state in `data/tailscale/`. Log in once through the URL it prints, or provide
`TS_AUTHKEY`. `TS_HOSTNAME` sets the machine name (default `agentbox-ui`). Pair devices from the host as
above; they get a device cookie.

## Own iroh relay

By default clients meet the gateway through n0's public iroh relays. They cannot read your traffic
but see endpoint ids, IP addresses and timing. To use your own relay, deploy `iroh-relay` (see the
[iroh-bridge relay guide](https://github.com/irohkit/iroh-bridge/blob/main/deploy/relay/README.md))
and set:

```bash
IROH_RELAY_URL=https://relay.example.com
IROH_RELAY_TOKEN=…   # if your relay requires one
```

The relay URL is part of every new pairing link, so clients pick it up when they pair.

## Hosting the web app statically

The web app holds no data and no secrets. One build runs at any path: it is built with a placeholder
base path, which the backend replaces while serving and `app/scripts/web-base.mjs` replaces in a static
copy ([ADR 0023](decisions/0023-web-app-is-the-expo-export.md)).

- **Served by the backend** (the default, `AGENTBOX_UI_SERVE_UI=on`): `app/dist-web` at `/`, or below
  `AGENTBOX_UI_BASE_PATH` behind a reverse proxy ([agentbox.md](agentbox.md)). Nothing to host.
- **Any static host:** take `agentbox-ui-web-<version>.zip` from a release (built for `/`), or build it:

  ```bash
  npm run build && cp -R app/dist-web /tmp/agentbox-ui-web
  node app/scripts/web-base.mjs /tmp/agentbox-ui-web /agentbox-ui   # the path it will live under ('' for /)
  ```

  Upload the directory and serve it over HTTPS: service workers, Web Push and installation as a PWA
  need a secure context. Let unknown paths fall back to `index.html` if the host can (the service
  worker covers it after the first visit).
- **GitHub Pages from a fork:** fork the repository, then in the fork's settings choose
  Pages → Source → "GitHub Actions". `.github/workflows/pages.yml` runs `scripts/build-pages.mjs` on
  every push to `main` that touches `app/`, `shared/` or `site/`: the landing page at the root, the web
  app at `https://<user>.github.io/<repo>/app/` ([site/README.md](../site/README.md)).

Set `AGENTBOX_UI_URL` to the web app's URL. Building and testing the app itself: [development.md](development.md).

## Autostart

### macOS (LaunchAgent)

```bash
npm run build                                  # once, and after every update: serve does not build the web app
node server/scripts/launchd-plist.mjs --remote iroh > ~/Library/LaunchAgents/io.github.hermes-ui.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.github.hermes-ui.plist
```

The script prints a plist with this machine's paths and passes extra arguments to `agentbox-ui serve`:
the **absolute path of the `node` that runs it** (with nvm, run it with the Node 24 you want; launchd
does not load nvm), the repository root as `WorkingDirectory` (so `.env` and `data/` are found), and the
current `PATH`. It starts at login (`RunAtLoad`), restarts the backend whenever it exits (`KeepAlive`)
and logs to `~/Library/Logs/agentbox-ui.log`. `server/examples/io.github.hermes-ui.plist` shows the shape.

- **One backend per port.** Stop a backend you started by hand first (it also stops its
  `iroh-gateway` child), otherwise the LaunchAgent's copy cannot bind the port and launchd restarts it
  in a loop: `lsof -iTCP:8787 -sTCP:LISTEN` must show nothing before `bootstrap`.
- **Check:** `launchctl print gui/$(id -u)/io.github.hermes-ui | grep -E 'state|pid'`, then
  `node bin/agentbox-ui.mjs status` (remote online, same endpoint id as before, since it lives in `data/`).
- **Restart test / after an update:** `launchctl kickstart -k gui/$(id -u)/io.github.hermes-ui` stops
  and starts it; a crash or `kill` brings it back the same way (after at most `ThrottleInterval`, 10 s
  by default).
- **Remove:** `launchctl bootout gui/$(id -u)/io.github.hermes-ui` (and delete the plist).

`launchctl load` / `unload` still work but are deprecated; `bootstrap` / `bootout` report errors
instead of failing silently.

### Linux (systemd user unit)

`~/.config/systemd/user/agentbox-ui.service`:

```ini
[Unit]
Description=Agentbox UI backend
After=network-online.target

[Service]
WorkingDirectory=%h/agentbox-ui
ExecStart=/usr/bin/env node bin/agentbox-ui.mjs serve --remote iroh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
npm run build                                  # once, and after every update
systemctl --user daemon-reload
systemctl --user enable --now agentbox-ui
loginctl enable-linger "$USER"                 # optional: keep running without a login session
journalctl --user -u agentbox-ui -f              # logs
```

Make sure `node` on the unit's `PATH` is version 24 or newer; otherwise put its absolute path in
`ExecStart`. The backend reads `.env` from the repository root, so the unit needs no secrets.

## Updating

A backend running from a git checkout looks for a new release once a day and puts "Agentbox UI X.Y.Z is
available" into the inbox (`AGENTBOX_UI_UPDATE_CHECK=off` to stop it). One command updates it
([ADR 0039](decisions/0039-updating-a-self-hosted-backend.md)):

```bash
node bin/agentbox-ui.mjs update            # asks, then: fetch the release tag, fast-forward, npm ci, build, restart
node bin/agentbox-ui.mjs update --check    # only report (exit code 10 when a newer release exists)
```

- **Which release:** the newest *published* `vX.Y.Z` on GitHub Releases of `AGENTBOX_UI_UPDATE_REPO` (default
  `MaxGierlachowski/agentbox-ui`); release candidates (`X.Y.Z-rc.N`) only with `--pre` or
  `AGENTBOX_UI_UPDATE_PRERELEASE=on`.
- **Restart:** the LaunchAgent `io.github.hermes-ui` or the systemd user unit `agentbox-ui` ([Autostart](#autostart)),
  if one is running; `--service <name>` for another label or unit, `--no-restart` to restart yourself. A system unit
  (`server/scripts/systemd-unit.mjs`) needs root: `sudo systemctl restart agentbox-ui` afterwards.
- **Refused, nothing changed:** local changes to tracked files (commit or stash them), commits that are not in the
  release (you follow `main` or carry own patches: update by hand, below), a directory that is not a git checkout.
- **Failed install or build:** the checkout goes back to where it was and is rebuilt; the backend keeps running
  the old version.
- Read the release notes for changes marked "**Backend changed.**"; the command prints the link.

**Automatically, every night.** A daily job that runs `update --yes` (macOS LaunchAgent, or a systemd user timer):

```bash
# macOS (04:00 by default; --at HH:MM for another time)
node server/scripts/update-schedule.mjs launchd > ~/Library/LaunchAgents/io.github.hermes-ui.update.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/io.github.hermes-ui.update.plist
# log: ~/Library/Logs/agentbox-ui-update.log · remove: launchctl bootout gui/$(id -u)/io.github.hermes-ui.update

# Linux
node server/scripts/update-schedule.mjs systemd-service > ~/.config/systemd/user/agentbox-ui-update.service
node server/scripts/update-schedule.mjs systemd-timer > ~/.config/systemd/user/agentbox-ui-update.timer
systemctl --user daemon-reload && systemctl --user enable --now agentbox-ui-update.timer
# log: journalctl --user -u agentbox-ui-update
```

Run the script with the Node you run the backend with (it writes that `node`'s absolute path into the job).
Arguments after `--` go to `update`, e.g. `-- --service my-unit`.

**By hand** (a checkout following `main`, or with own commits):

```bash
git pull
npm install && npm --prefix app ci
npm run build
# then restart: launchctl kickstart -k gui/$(id -u)/io.github.hermes-ui   or   systemctl --user restart agentbox-ui
```

An agentbox updates its release tarball itself ([agentbox.md](agentbox.md)); the desktop app updates with a new DMG
([desktop-app.md](desktop-app.md#updates)).

`data/` and `.env` stay as they are, so the iroh endpoint id and all paired devices survive an
update. The `iroh-gateway` version is pinned (`IROH_GATEWAY_VERSION`); a new pin downloads the new
binary on the next start. An open tab of the web app shows "New version available" when the backend
serves a newer build; the service worker of an installed app takes over at once on the next load.

## Backups

Everything that matters lives in `.env` and `data/`. The gateway key in `data/iroh/` is what keeps your
endpoint id; losing it means pairing every device again. What to back up, how to restore it and how
to move to a new machine: [secrets-and-state.md](secrets-and-state.md).
