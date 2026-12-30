// All configuration in one place: CLI flags > environment > .env file > defaults.
// Nothing here is specific to one machine or user; every path can be overridden.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { envValue } from './env.mjs';
import { DEFAULT_REPO } from './update.mjs';

// The backend package (server/). In a checkout of the repository, ROOT is the repository root: `.env`,
// `data/` and the built UI (`app/dist-web`, the app's web export) live there, next to server/ and app/.
export const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.dirname(PKG);
export const ROOT = fs.existsSync(path.join(repo, 'app', 'package.json')) && fs.existsSync(path.join(repo, 'server', 'package.json')) ? repo : PKG;
const expand = (p) => (p ? p.replace(/^~(?=$|\/)/, os.homedir()) : p);

function readEnvFile(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const [k, v] = a.slice(2).split('=', 2);
    flags[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true');
  }
  return flags;
}

// Variables are named AGENTBOX_UI_*; the older AGENTBOX_UI_* and KANBAN_* names still work (src/env.mjs).

/** '/hermes/' → '/hermes', '/' or '' → ''. Only plain path characters, no '..'. */
export function normalizeBasePath(raw) {
  let p = String(raw || '').trim();
  if (!p || p === '/') return '';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  if (!/^(\/[A-Za-z0-9._~-]+)+$/.test(p) || p.split('/').some((s) => s === '.' || s === '..')) {
    throw new Error(`AGENTBOX_UI_BASE_PATH must be a URL path like /hermes, not "${raw}"`);
  }
  return p;
}

export function loadConfig(argv = []) {
  const flags = parseFlags(argv);
  const envFile = expand(flags['env-file'] || envValue(process.env, 'AGENTBOX_UI_ENV_FILE') || path.join(ROOT, '.env'));
  const fileEnv = readEnvFile(envFile);
  const get = (key, flag, def) => flags[flag] ?? envValue(process.env, key) ?? envValue(fileEnv, key) ?? def;

  // Auth: "token" (standalone, the default: board token, device cookies, pairing) or "proxy" (behind a
  // reverse proxy such as agentbox's Caddy, which authenticates the user and adds X-Agentbox-User plus the
  // shared secret X-Agentbox-Proxy-Secret). See docs/configuration.md "Behind a reverse proxy".
  const auth = get('AGENTBOX_UI_AUTH', 'auth', 'token');
  if (!['token', 'proxy'].includes(auth)) throw new Error(`AGENTBOX_UI_AUTH must be token or proxy, not "${auth}"`);
  // The secret is read from the environment or the env file only, never from a command-line flag.
  const proxySecret = envValue(process.env, 'AGENTBOX_UI_PROXY_SECRET') ?? envValue(fileEnv, 'AGENTBOX_UI_PROXY_SECRET') ?? '';
  if (auth === 'proxy' && proxySecret.length < 16) throw new Error('AGENTBOX_UI_AUTH=proxy needs AGENTBOX_UI_PROXY_SECRET (at least 16 characters)');

  // A box with people: the proxy names the person of every request with their rights (docs/configuration.md "People").
  const members = get('AGENTBOX_UI_MEMBERS', 'members', '') === '1';
  if (members && auth !== 'proxy') throw new Error('AGENTBOX_UI_MEMBERS=1 needs AGENTBOX_UI_AUTH=proxy');

  // Connected boxes (ADR 0055): agentbox sets it on a box that has them switched on.
  // Without people nobody could be in charge of a question.
  const boxes = members && get('AGENTBOX_UI_BOXES', 'boxes', '') === '1';
  // Ace answers them without a person, from released facts alone. Stays off until it was checked with a real model.
  const boxesSelf = get('AGENTBOX_UI_BOXES_SELF', 'boxes-self', '') === '1';

  // Unknown modes are reported by the remote itself (status "error"), as before.
  let remote = get('AGENTBOX_UI_REMOTE', 'remote', 'off');
  if (auth === 'proxy' && remote !== 'off') {
    // Remote access belongs to the proxy in front of us; a built-in gateway or tunnel would bypass it.
    console.warn(`AGENTBOX_UI_AUTH=proxy: ignoring AGENTBOX_UI_REMOTE=${remote}, built-in remote access stays off`);
    remote = 'off';
  }

  const host = get('AGENTBOX_UI_HOST', 'host', '127.0.0.1');
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error(`AGENTBOX_UI_HOST must be a loopback address (127.0.0.1, ::1 or localhost), not "${host}"`);

  // In proxy mode there is no token login, so no token is generated (and nothing is written to the env file).
  let token = auth === 'proxy' ? '' : get('AGENTBOX_UI_TOKEN', 'token', '');
  if (!token && auth !== 'proxy') {
    token = crypto.randomBytes(24).toString('base64url');
    fs.appendFileSync(envFile, `AGENTBOX_UI_TOKEN=${token}\n`, { mode: 0o600 });
    console.log(`Generated AGENTBOX_UI_TOKEN in ${envFile}`);
  }

  const dataDir = expand(get('AGENTBOX_UI_DATA_DIR', 'data-dir', path.join(ROOT, 'data')));
  const hermesHome = expand(get('HERMES_HOME', 'hermes-home', path.join(os.homedir(), '.hermes')));
  return {
    envFile,
    token,
    // Optional second token that may only call POST /api/notify (scripts, other Hermes profiles). Empty = off.
    notifyToken: get('AGENTBOX_UI_NOTIFY_TOKEN', 'notify-token', ''),
    auth,
    proxySecret,
    members,
    boxes,
    boxesSelf,
    boxUrl: get('AGENTBOX_UI_BOX_URL', 'box-url', 'http://127.0.0.1:7777').replace(/\/$/, ''),
    // Loopback only: remote access goes through the iroh gateway, a tunnel or a reverse proxy, never an open port.
    host,
    // URL prefix the browser sees (e.g. /hermes behind a proxy that strips it); '' = served at the root.
    basePath: normalizeBasePath(get('AGENTBOX_UI_BASE_PATH', 'base-path', '')),
    // Who may mint pairing codes (ADR 0048): "devices" (default: every paired device and the host) or "host"
    // (only requests on the host itself, the rule before 0.22).
    pairing: (() => {
      const v = String(get('AGENTBOX_UI_PAIRING', 'pairing', 'devices')).trim().toLowerCase();
      if (!['devices', 'host'].includes(v)) throw new Error(`AGENTBOX_UI_PAIRING must be devices or host, not "${v}"`);
      return v;
    })(),
    // Proxy mode: where the "Pair device" button sends the user (the proxy's own device pairing page).
    pairingUrl: get('AGENTBOX_UI_PAIRING_URL', 'pairing-url', ''),
    port: Number(get('AGENTBOX_UI_PORT', 'port', 8787)),
    dataDir,
    hermesHome,
    lang: get('AGENTBOX_UI_LANG', 'lang', 'en'),
    // Extra directories whose images transcripts may show (path-delimiter separated, e.g. "~/Pictures:~/notes").
    // Always allowed: Hermes' image cache, plus what a plugin's agent source adds (ADR 0033).
    imageRoots: (get('AGENTBOX_UI_IMAGE_ROOTS', 'image-roots', '') || '').split(path.delimiter).map((x) => expand(x.trim())).filter(Boolean),
    // Files a chat mentions (file chips, preview, download): directories they may come from
    // (path-delimiter separated; default: the home directory, hidden directories excluded) and size limits.
    // See docs/security.md "Files in chats".
    files: {
      roots: (get('AGENTBOX_UI_FILE_ROOTS', 'file-roots', '') || '').split(path.delimiter).map((x) => expand(x.trim())).filter(Boolean),
      maxPreviewMb: Number(get('AGENTBOX_UI_FILE_PREVIEW_MB', 'file-preview-mb', 25)) || 25,
      maxDownloadMb: Number(get('AGENTBOX_UI_FILE_DOWNLOAD_MB', 'file-download-mb', 200)) || 200,
    },
    // A message typed while the session's turn is running (src/outbox.mjs, docs/features.md "Mid-turn input"):
    // 'steer' (default) joins the running turn via Hermes' session.steer, after its current tool batch; a
    // rejected steer (not running any more, a managed worker, unsupported) falls back to 'queue' so nothing
    // is lost. 'queue' always waits in Hermes' FIFO (session.steer is never called), the pre-0.17 behaviour.
    midTurnInput: (() => {
      const v = get('AGENTBOX_UI_MID_TURN_INPUT', 'mid-turn-input', 'steer');
      if (!['steer', 'queue'].includes(v)) throw new Error(`AGENTBOX_UI_MID_TURN_INPUT must be steer or queue, not "${v}"`);
      return v;
    })(),
    // How long a session.steer call may take before giving up on an answer (server.mjs sendPrompt).
    // Longer than a plain gateway call's 30s default: a steer that times out must NOT fall back to
    // prompt.submit (Hermes may still apply the steer a moment later, so resubmitting would duplicate the
    // message) — the outbox entry is marked 'unknown' instead and resolved later by its reconcile-by-transcript
    // match (src/outbox.mjs), which does not depend on this timeout at all.
    steerTimeoutMs: Number(get('AGENTBOX_UI_STEER_TIMEOUT_MS', 'steer-timeout-ms', 45000)) || 45000,
    // Usage-limit indicator (src/agent-limit.mjs, docs/features.md "Usage limits"). resume: continue blocked work
    // once its account is free again ("off": only the indicator). grace: minutes after a reset before that.
    limits: {
      resume: get('AGENTBOX_UI_LIMIT_RESUME', 'limit-resume', 'on') !== 'off',
      grace: Math.max(0, Number(get('AGENTBOX_UI_LIMIT_GRACE_MINUTES', 'limit-grace-minutes', 2)) || 0) * 60,
    },
    // UI: serve the built UI from this backend ("on") or run headless ("off").
    ui: get('AGENTBOX_UI_SERVE_UI', 'ui', 'on') !== 'off',
    uiDir: expand(get('AGENTBOX_UI_DIR', 'ui-dir', path.join(ROOT, 'app', 'dist-web'))),
    // Public URL of the static UI (e.g. GitHub Pages) used in iroh pairing links. Empty = local UI only.
    uiUrl: (get('AGENTBOX_UI_URL', 'ui-url', '') || '').replace(/\/$/, ''),
    // Extra origins (comma separated) whose pages may call the API with the token, e.g. a dev server
    // of the universal app. The desktop app (tauri://localhost) is always allowed. Bearer only: no cookies.
    corsOrigins: (get('AGENTBOX_UI_CORS_ORIGINS', 'cors-origins', '') || '').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean),
    remote, // off | iroh | tailscale-funnel | tailscale-serve | cloudflare (always off in proxy mode)
    iroh: {
      bin: expand(get('IROH_GATEWAY_BIN', 'iroh-gateway-bin', '')),
      version: get('IROH_GATEWAY_VERSION', 'iroh-gateway-version', 'v0.6.3'),
      relayUrl: get('IROH_RELAY_URL', 'iroh-relay', ''),
      relayToken: get('IROH_RELAY_TOKEN', 'iroh-relay-token', ''),
      adminPort: Number(get('IROH_ADMIN_PORT', 'iroh-admin-port', 0)) || null,
    },
    // Web Push: VAPID subject (mailto: or https: URL; defaults to the UI URL). Push itself needs no config.
    push: {
      enabled: get('AGENTBOX_UI_PUSH', 'push', 'on') !== 'off',
      subject: get('AGENTBOX_UI_PUSH_SUBJECT', 'push-subject', ''),
      // Native app push (Android, FCM): path to the Firebase service-account JSON. Empty = off.
      fcmServiceAccount: expand(get('AGENTBOX_UI_FCM_SERVICE_ACCOUNT', 'fcm-service-account', '')),
    },
    inbox: {
      maxDays: Number(get('AGENTBOX_UI_INBOX_DAYS', 'inbox-days', 30)),
      maxItems: Number(get('AGENTBOX_UI_INBOX_MAX', 'inbox-max', 1000)),
    },
    // Cron and webhook runs that reported something, into the inbox (src/automations.mjs, ADR 0014).
    automations: {
      enabled: get('AGENTBOX_UI_AUTOMATIONS', 'automations', 'on') !== 'off',
      // First start only: also pick up the runs of the last N hours (default 0 = from now on).
      backfillHours: Math.max(0, Number(get('AGENTBOX_UI_AUTOMATIONS_BACKFILL_HOURS', 'automations-backfill-hours', 0)) || 0),
      // Job names, job ids or webhook routes to leave out (comma separated, case-insensitive).
      ignore: (get('AGENTBOX_UI_AUTOMATIONS_IGNORE', 'automations-ignore', '') || '').split(',').map((x) => x.trim()).filter(Boolean),
      intervalS: Math.max(5, Number(get('AGENTBOX_UI_AUTOMATIONS_INTERVAL', 'automations-interval', 15)) || 15),
    },
    // Library tab: skills and MCP servers of Hermes and of the coding agents on this machine (src/library/, ADR 0016).
    library: {
      enabled: get('AGENTBOX_UI_LIBRARY', 'library', 'on') !== 'off',
      // How often outside changes (agents writing skills, hand edits) are looked for, in seconds.
      intervalS: Math.max(2, Number(get('AGENTBOX_UI_LIBRARY_INTERVAL', 'library-interval', 10)) || 10),
      // The hermes CLI ("Test connection" of Hermes servers, the skills registry); "off" = never call it.
      hermesBin: (() => { const b = get('AGENTBOX_UI_HERMES_BIN', 'hermes-bin', 'hermes'); return b === 'off' ? '' : expand(b); })(),
      env: {
        AGENTBOX_UI_LIBRARY_TARGETS: get('AGENTBOX_UI_LIBRARY_TARGETS', 'library-targets', ''),
        AGENTBOX_UI_CLAUDE_DIR: get('AGENTBOX_UI_CLAUDE_DIR', 'claude-dir', ''),
        CODEX_HOME: get('CODEX_HOME', 'codex-home', ''),
      },
    },
    // List prices for Settings → Usage, loaded once a day from models.dev or OpenRouter (src/prices.mjs).
    prices: get('AGENTBOX_UI_PRICES', 'prices', 'on') !== 'off',
    // Ace's suggestions of the first two weeks (src/ace-suggestions.mjs): how long a day is, in seconds. Shorter only to try them.
    suggestDayS: Math.max(5, Number(get('AGENTBOX_UI_SUGGEST_DAY', 'suggest-day', 86400)) || 86400),
    // Plugins (ADR 0015): bundled in server/plugins/<id>/, switched on and configured in Settings → Plugins.
    // off = no plugin is loaded and /api/plugins answers with an empty list. dev = also list dev plugins (example).
    plugins: {
      enabled: get('AGENTBOX_UI_PLUGINS', 'plugins', 'on') !== 'off',
      dev: get('AGENTBOX_UI_PLUGINS_DEV', 'plugins-dev', 'off') === 'on',
      // A plugin's server address from a URL setting (net:setting:<key>, ADR 0029) may be plain http to localhost /
      // 127.0.0.1 / [::1]: for a provider running on this machine (a local test instance). Off = https only.
      httpLocalhost: get('AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST', 'plugins-http-localhost', 'off') === 'on',
    },
    // Updates of a git checkout (src/update.mjs, ADR 0039): a daily check that puts "version X is available" into
    // the inbox, and the repository whose GitHub Releases `agentbox-ui update` follows. prerelease: rc versions too.
    update: {
      check: get('AGENTBOX_UI_UPDATE_CHECK', 'update-check', 'on') !== 'off',
      repo: get('AGENTBOX_UI_UPDATE_REPO', 'update-repo', DEFAULT_REPO),
      prerelease: get('AGENTBOX_UI_UPDATE_PRERELEASE', 'update-prerelease', 'off') === 'on',
    },
    tailscale: { authKey: get('TS_AUTHKEY', 'ts-authkey', ''), hostname: get('TS_HOSTNAME', 'ts-hostname', 'hermes-ui') },
    // Heute's "running now / blocked" row (HermesAdmin.kanbanActive, GET /api/kanban/active): which Hermes
    // Kanban tasks it may name. '' (default) = every running/blocked task, as before -- a single-user or
    // dev install where every card is the viewer's own work. Set to a Hermes Kanban `tenant` value (see
    // `hermes kanban create --tenant`, hermes_cli/tools/kanban_tools.py _TASK_SUMMARY_FIELDS) to restrict
    // the row to only tasks tagged with that tenant -- e.g. an assistant whose own internal/ops work runs
    // as untagged cards the human never needs to see, and only the tasks that are actually for them carry
    // the tenant tag.
    kanban: { activeTenant: get('AGENTBOX_UI_KANBAN_TENANT', 'kanban-tenant', '') },
    // Any other key, for a bundled plugin's settings that fall back to the environment (ADR 0033): '' when unset.
    setting: (key, flag) => String(get(key, flag, '') ?? ''),
  };
}
