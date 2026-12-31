// The plugin host's core: registry, manifest checks, capabilities (default deny), settings and secrets,
// the ctx handed to plugins, the approval flow for external actions and the /api/plugins routes as a
// plain function (method, path, body) → { status, body }. No Node imports: host.mjs wires it to files,
// crypto, the gateway, inbox and push; the app's demo mode wires it to memory (app/src/lib/demo-plugins.ts).
// ADR 0015, docs/plugins.md.

import { PluginError, VIEW_VERSION, PLUGIN_API_VERSION, BOARD_COLUMNS } from './api.mjs';
import { createOAuth, baseUrlOf, isHost, parseRedirect, urlHost, validateOAuth } from './oauth.mjs';

const ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
const CAP_RE = /^(storage|inbox|push|oauth|hermes\.chat|hermes\.chat\.events|hermes\.chat\.embedded|hermes\.llm|hermes\.rpc:[a-z0-9_-]{1,64}|net:[a-z0-9.-]{3,253}|net:setting:[a-zA-Z]\w{0,39}|host\.(?:agents|limits|library|hermes))$/;
// host.*: extension points of the host itself (an agent source, a limit source, library targets), reached by the
// privileged host part of a BUNDLED plugin (manifest `host`, ADR 0033). An installed package can never declare
// them, so no plugin from outside the repository gets these rights, with or without consent.
// Settings sections of host parts (ADR 0041): ids, and the declarative view cut to what the app renders.
const SECTION_ID = /^[a-z][\w-]{0,40}$/;
const TONES = ['default', 'info', 'success', 'warning', 'danger', 'muted'];
const str = (v, n) => (v == null ? undefined : String(v).slice(0, n));
const tone = (v) => (TONES.includes(v) ? v : 'default');
function cleanControl(c) {
  if (!c || typeof c !== 'object' || !SECTION_ID.test(String(c.action || 'text'))) return undefined;
  if (c.kind === 'switch') return { kind: 'switch', value: !!c.value, action: String(c.action), ...(c.disabled ? { disabled: true } : {}) };
  if (c.kind === 'select') {
    return {
      kind: 'select', value: c.value == null ? null : String(c.value).slice(0, 200), action: String(c.action),
      ...(c.placeholder ? { placeholder: str(c.placeholder, 80) } : {}), ...(c.disabled ? { disabled: true } : {}),
      options: (Array.isArray(c.options) ? c.options : []).slice(0, 200).map((o) => ({ value: String(o.value).slice(0, 200), label: String(o.label ?? o.value).slice(0, 120), ...(o.group ? { group: str(o.group, 60) } : {}), ...(o.hint ? { hint: str(o.hint, 80) } : {}) })),
      ...(c.custom ? { custom: { label: String(c.custom.label || 'Custom …').slice(0, 60), ...(c.custom.placeholder ? { placeholder: str(c.custom.placeholder, 80) } : {}), ...(c.custom.labelPlaceholder ? { labelPlaceholder: str(c.custom.labelPlaceholder, 80) } : {}) } } : {}),
    };
  }
  if (c.kind === 'button') return { kind: 'button', label: String(c.label || c.action).slice(0, 40), action: String(c.action), ...(c.tone === 'danger' ? { tone: 'danger' } : {}) };
  if (c.kind === 'text') return { kind: 'text', value: String(c.value ?? '').slice(0, 300), ...(c.mono ? { mono: true } : {}) };
  if (c.kind === 'qr') {
    // A link to scan (ADR 0054): only http(s), whole or not at all (a cut link pairs nothing), modules of a real QR size.
    const value = String(c.value ?? '');
    const size = Number(c.qr?.size);
    const bits = String(c.qr?.bits ?? '');
    if (value.length > 4000 || !/^https?:\/\/\S+$/.test(value)) return undefined;
    if (!Number.isInteger(size) || size < 21 || size > 177 || !/^[A-Za-z0-9+/]+={0,2}$/.test(bits) || bits.length !== Math.ceil((size * size) / 3) * 4) return undefined;
    return { kind: 'qr', value, qr: { size, bits } };
  }
  return undefined;
}
function cleanSection(v) {
  const groups = (Array.isArray(v?.groups) ? v.groups : []).slice(0, 30).map((g, gi) => ({
    id: String(g.id ?? gi).slice(0, 60), ...(g.title ? { title: str(g.title, 80) } : {}), ...(g.description ? { description: str(g.description, 400) } : {}),
    rows: (Array.isArray(g.rows) ? g.rows : []).slice(0, 60).map((r, ri) => {
      const control = cleanControl(r.control);
      const input = r.input && typeof r.input === 'object' ? Object.fromEntries(Object.entries(r.input).slice(0, 10).filter(([, x]) => ['string', 'number', 'boolean'].includes(typeof x)).map(([k, x]) => [k.slice(0, 40), typeof x === 'string' ? x.slice(0, 200) : x])) : null;
      return {
        id: String(r.id ?? ri).slice(0, 80), label: String(r.label ?? '').slice(0, 120), ...(r.description ? { description: str(r.description, 400) } : {}),
        ...(r.badge?.text ? { badge: { text: str(r.badge.text, 30), tone: tone(r.badge.tone) } } : {}), ...(control ? { control } : {}), ...(input ? { input } : {}),
      };
    }),
  }));
  const n = v?.notice;
  const notice = n?.title ? { tone: tone(n.tone), title: str(n.title, 160), ...(n.text ? { text: str(n.text, 600) } : {}), ...(n.button?.action && SECTION_ID.test(n.button.action) ? { button: { label: str(n.button.label, 40), action: String(n.button.action) } } : {}) } : undefined;
  return { ...(notice ? { notice } : {}), ...(v?.loading === true ? { loading: true } : {}), groups };
}

export const HOST_CAPS = ['host.agents', 'host.limits', 'host.library', 'host.hermes'];
const isHostCap = (c) => String(c).startsWith('host.');
const HOST_MODULE_RE = /^host\/[\w-]+\.mjs$/;
// net:setting:<key>: the host comes from a URL setting; the consent is bound to that concrete host (ADR 0029).
const DYN = 'net:setting:';
const isDyn = (c) => String(c).startsWith(DYN);
// Chats a plugin opened (ctx.hermes.chat) that the host remembers for chatChanged (ADR 0030): the newest this many.
const CHATS_MAX = 1000;
// Items' own chats (hermes.chat.embedded, ADR 0046): one hidden session per item, kept apart from that limit.
const ITEM_CHATS_MAX = 5000;
const ITEM_CHAT_TEXT_MAX = 100_000;
const CHAT_TEXT_MAX = 20_000;
// ctx.http.fetch: methods, a request body and the time a call may take (the host bounds the answer's size).
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const HTTP_BODY_MAX = 10 * 1024 * 1024;
const HTTP_TIMEOUT_MS = 30_000;
const HTTP_TIMEOUT_MAX_MS = 120_000;
// Headers a plugin cannot set (the host sets Authorization itself with { oauth: true }).
const HTTP_HEADER_DENY = new Set(['host', 'cookie', 'connection', 'content-length', 'transfer-encoding', 'proxy-authorization']);
const SETTING_TYPES = ['string', 'number', 'boolean', 'enum', 'secret', 'string[]'];
const ICON_RE = /^[a-z][a-z0-9-]{0,39}$/;
const RPC_METHOD_RE = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;
// ctx.hermes.complete: one tool-less completion through the gateway's llm.oneshot (Hermes' model, no keys here).
const LLM_TASK_RE = /^[a-z][a-z0-9_]{0,63}$/;
const LLM_INPUT_MAX = 200_000;
const LLM_TIMEOUT_MS = 180_000;
// One approval is good for this long, for exactly one run of the action it was issued for.
export const APPROVAL_TTL_MS = 5 * 60 * 1000;
const MAX_INPUT_CHARS = 200_000;
// Per-plugin log ring (GET /api/plugins/:id/logs).
const LOG_MAX = 200;

const fail = (message, status = 400, extra) => Object.assign(new Error(message), { status, ...(extra ? { extra } : {}) });

/** JSON with sorted keys: the same content always hashes the same. */
export function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Problems with a manifest (empty = fine). `dirName`: the folder it was loaded from, which must match the id.
 * `privileged`: a plugin bundled in the repository, which may have a host part (`host`, host.* capabilities, ADR 0033).
 */
export function validateManifest(m, dirName, { privileged = false } = {}) {
  const errors = [];
  if (!m || typeof m !== 'object') return ['manifest is not an object'];
  if (!ID_RE.test(m.id || '')) errors.push('id must match [a-z][a-z0-9-]{0,39}');
  if (dirName && m.id !== dirName) errors.push(`id "${m.id}" does not match its folder "${dirName}"`);
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60) errors.push('name is required (at most 60 characters)');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(m.version)) errors.push('version must be semver');
  if (m.apiVersion !== PLUGIN_API_VERSION) errors.push(`apiVersion must be ${PLUGIN_API_VERSION}`);
  if (m.icon != null && !ICON_RE.test(m.icon)) errors.push('icon must be a lucide icon name');
  if (!Array.isArray(m.capabilities) || m.capabilities.some((c) => !CAP_RE.test(String(c)) || (String(c).startsWith('net:') && !isDyn(c) && !isHost(String(c).slice(4))))) errors.push('capabilities must be a list of storage, inbox, push, oauth, hermes.chat, hermes.chat.events, hermes.chat.embedded, hermes.llm, hermes.rpc:<id>, net:<host>, net:setting:<key>, host.agents, host.limits, host.library, host.hermes');
  // The host part (ADR 0033): only bundled plugins; host.* capabilities only with a host part, and a host part only with them.
  const hostCaps = Array.isArray(m.capabilities) ? m.capabilities.filter(isHostCap) : [];
  if (m.host != null || hostCaps.length) {
    if (!privileged) errors.push('a host part (host, host.* capabilities) is only for plugins bundled with Agentbox');
    else if (typeof m.host !== 'string' || !HOST_MODULE_RE.test(m.host)) errors.push('host must name a module host/<name>.mjs');
    else if (!hostCaps.length) errors.push('a host part needs at least one host.* capability');
  }
  // ownerOnly: only the box's owner connects it and changes its settings (a vault's access token, ADR 0058).
  if (m.ownerOnly != null && (!privileged || typeof m.ownerOnly !== 'boolean')) errors.push('ownerOnly is a boolean, only for bundled plugins');
  if (m.consentNote != null && (!privileged || typeof m.consentNote !== 'string' || m.consentNote.length > 2000)) errors.push('consentNote is a text of at most 2000 characters, only for bundled plugins');
  if (!Array.isArray(m.tabs) || m.tabs.length > 4 || m.tabs.some((t) => !t || !ID_RE.test(t.id || '') || typeof t.label !== 'string' || !t.label || t.view !== 'board')) errors.push('tabs must be at most 4 of { id, label, view: "board", columns? }');
  for (const t of Array.isArray(m.tabs) ? m.tabs : []) {
    if (t?.columns != null && (!Array.isArray(t.columns) || !t.columns.length || t.columns.length > 12 || t.columns.some((c) => !c || !ID_RE.test(c.id || '') || typeof c.label !== 'string' || !c.label))) errors.push(`tab ${t.id}: columns must be 1–12 of { id, label, tone? }`);
  }
  const keys = new Set();
  for (const s of m.settings || []) {
    if (!s || !/^[a-zA-Z][\w]{0,39}$/.test(s.key || '') || keys.has(s.key)) { errors.push(`setting ${s?.key}: invalid or duplicate key`); continue; }
    keys.add(s.key);
    if (!SETTING_TYPES.includes(s.type)) errors.push(`setting ${s.key}: unknown type ${s.type}`);
    if (typeof s.label !== 'string' || !s.label) errors.push(`setting ${s.key}: label is required`);
    if (s.type === 'enum' && (!Array.isArray(s.options) || !s.options.length)) errors.push(`setting ${s.key}: enum needs options`);
    if (s.type === 'secret' && s.default != null) errors.push(`setting ${s.key}: a secret has no default`);
  }
  // `when` (a setting or the oauth block): shown only while other settings have these values (the clients hide it).
  const whenOk = (w) => w == null || (typeof w === 'object' && !Array.isArray(w) && Object.entries(w).every(([k, v]) => keys.has(k) && (['string', 'number', 'boolean'].includes(typeof v) || (Array.isArray(v) && v.every((x) => typeof x === 'string')))));
  for (const s of m.settings || []) if (s?.key && !whenOk(s.when)) errors.push(`setting ${s.key}: when must map other setting keys to values`);
  if (m.oauth && !whenOk(m.oauth.when)) errors.push('oauth.when must map setting keys to values');
  const caps = Array.isArray(m.capabilities) ? m.capabilities.map(String) : [];
  for (const c of caps.filter(isDyn)) {
    const key = c.slice(DYN.length);
    if ((m.settings || []).find((s) => s?.key === key)?.type !== 'string') errors.push(`capability ${c}: ${key} must be a string setting (a URL)`);
  }
  // A secret meant for one server (an API token): forHost names the URL setting; another host clears it (ADR 0029).
  for (const s of m.settings || []) {
    if (s?.forHost == null) continue;
    if (s.type !== 'secret') errors.push(`setting ${s.key}: forHost is only for secrets`);
    else if (!caps.includes(`${DYN}${s.forHost}`)) errors.push(`setting ${s.key}: forHost needs the capability ${DYN}${s.forHost}`);
  }
  if (caps.includes('hermes.chat.events') && !caps.includes('hermes.chat')) errors.push('hermes.chat.events needs hermes.chat (only the plugin\'s own chats are reported)');
  if (caps.includes('oauth') && m.oauth == null) errors.push('the oauth capability needs an oauth block');
  if (m.oauth != null) {
    if (!caps.includes('oauth')) errors.push('an oauth block needs the oauth capability');
    errors.push(...validateOAuth(m.oauth, { settings: Array.isArray(m.settings) ? m.settings : [], capabilities: caps }));
  }
  return errors;
}

/** One setting value checked against its definition; throws a 400 when it does not fit. */
function cleanValue(def, v) {
  const bad = (why) => fail(`setting ${def.key}: ${why}`);
  switch (def.type) {
    case 'string': {
      if (typeof v !== 'string') throw bad('must be a string');
      if (v.length > (def.multiline ? 20000 : 2000)) throw bad('too long');
      return v;
    }
    case 'number': {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) throw bad('must be a number');
      if (def.min != null && n < def.min) throw bad(`must be at least ${def.min}`);
      if (def.max != null && n > def.max) throw bad(`must be at most ${def.max}`);
      return n;
    }
    case 'boolean':
      if (typeof v !== 'boolean') throw bad('must be true or false');
      return v;
    case 'enum':
      if (!def.options.some((o) => o.value === v)) throw bad('is not one of the options');
      return v;
    case 'string[]':
      if (!Array.isArray(v) || v.length > 100 || v.some((x) => typeof x !== 'string' || x.length > 500)) throw bad('must be a list of strings');
      return v.map((x) => x.trim()).filter(Boolean);
    default:
      throw bad('cannot be set here');
  }
}

const withTimeout = (p, ms, what, timers) => new Promise((resolve, reject) => {
  const t = timers.setTimeout(() => reject(fail(`${what}: timed out after ${Math.round(ms / 1000)} s`, 504)), ms);
  Promise.resolve(p).then((v) => { timers.clearTimeout(t); resolve(v); }, (e) => { timers.clearTimeout(t); reject(e); });
});

const isClientError = (err) => (err?.name === 'PluginError' || err instanceof PluginError) && err.status >= 400 && err.status < 500;

/**
 * @param {object} o
 * @param {{ manifest: object, definition?: object, error?: string, source?: 'bundled' | 'installed', installed?: { from: string, kind: string, at: number } | null }[]} o.plugins
 *   loaded plugins (error = could not load)
 * @param {object} o.deps  adapters: config {load, save}, secrets {get, set, has}, storage(id), broadcast(event, data),
 *   inbox(entry), push(msg), audit(entry), hermes {connected(), chat({title,text}), findChat(sessionId), call(method, params, timeoutMs)},
 *   hash(string) → hex, token() → string, now() → ms, log(level, id, msg), timers?, dev?, hookTimeoutMs?, actionTimeoutMs?,
 *   reload?(id) → a freshly loaded plugin (POST /api/plugins/:id/reload; without it: stop + start),
 *   fetch?(url, init, { allow(host), timeoutMs }) → { status, ok, headers, text } (net:<host>, https only, bounded; ADR 0024),
 *   oauth?: { tokens {get(id), set(id, v)}, random(bytes) → base64url, sha256(s) → base64url, redirectUri(id) } (the oauth capability),
 *   hostApi?(id, hostCtx) → the extension points a bundled plugin's host part reaches (ADR 0033; host.mjs, server.mjs),
 *   autoEnable?: string[] bundled plugins that are on from the start, with every capability of their manifest
 */
export function createPluginCore({ plugins, deps }) {
  const timers = deps.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t) };
  const now = deps.now || (() => Date.now());
  const hookMs = deps.hookTimeoutMs || 30_000;
  const actionMs = deps.actionTimeoutMs || 180_000;
  const reg = new Map(); // id -> entry
  const approvals = new Map(); // token -> { plugin, item, action, hash, expiresAt }
  const logs = new Map(); // id -> [{ at, level, message }]
  let config = normalizeConfig(deps.config.load());
  const oauth = deps.oauth && deps.fetch ? createOAuth({
    // The host's own calls (token, revoke, account) go to the hosts the manifest declared (validateManifest).
    http: (url, init) => deps.fetch(url, init, { allow: () => true, timeoutMs: HTTP_TIMEOUT_MS }),
    tokens: deps.oauth.tokens, random: deps.oauth.random, sha256: deps.oauth.sha256, redirectUri: deps.oauth.redirectUri,
    now, log: (level, id, msg) => log(level, id, msg),
  }) : null;

  /** Kept for the plugin (last LOG_MAX lines) and passed on to the host's log. */
  function remember(level, id, msg) {
    const lv = ['info', 'warn', 'error'].includes(level) ? level : 'info';
    const ring = logs.get(id) || [];
    ring.push({ at: now(), level: lv, message: String(msg).slice(0, 4000) });
    if (ring.length > LOG_MAX) ring.splice(0, ring.length - LOG_MAX);
    logs.set(id, ring);
  }
  function log(level, id, msg) {
    if (ID_RE.test(id || '')) remember(level, id, msg);
    deps.log(level, id, msg);
  }

  function normalizeConfig(c) {
    const out = { version: 1, plugins: {} };
    for (const [id, e] of Object.entries(c?.plugins || {})) {
      if (!ID_RE.test(id) || !e || typeof e !== 'object') continue;
      const hosts = e.hosts && typeof e.hosts === 'object' && !Array.isArray(e.hosts) ? Object.fromEntries(Object.entries(e.hosts).filter(([k, v]) => isDyn(k) && CAP_RE.test(k) && (v === null || typeof v === 'string'))) : {};
      out.plugins[id] = { enabled: !!e.enabled, granted: Array.isArray(e.granted) ? e.granted.filter((x) => CAP_RE.test(String(x))) : [], settings: e.settings && typeof e.settings === 'object' ? e.settings : {}, hosts };
    }
    return out;
  }
  const entryOf = (id) => {
    const e = (config.plugins[id] ||= { enabled: false, granted: [], settings: {}, hosts: {} });
    e.hosts ||= {};
    return e;
  };
  const save = () => deps.config.save(config);

  function record(p) {
    const id = p.manifest.id;
    // The host has logged a load error already; the plugin's own log gets it too.
    if (p.error) remember('error', id, `could not load: ${p.error}`);
    return { id, manifest: p.manifest, def: p.definition || null, loadError: p.error || null, source: p.source === 'installed' ? 'installed' : 'bundled', installed: p.installed || null, running: false, state: 'off', message: null, timers: new Set(), ctx: null, hostPart: p.source !== 'installed' && p.hostPart || null, hostHandle: null };
  }
  for (const p of plugins) {
    const id = p.manifest?.id;
    if (!ID_RE.test(id || '') || reg.has(id)) { log('error', id || '?', 'skipped: invalid or duplicate id'); continue; }
    reg.set(id, record(p));
  }
  const visible = (p) => !p.manifest.dev || deps.dev;

  // ---------- capabilities: static ones by name, net:setting:<key> by the host it names now (ADR 0029) ----------
  const httpLocal = !!deps.httpLocalhost;
  const dynCaps = (p) => p.manifest.capabilities.filter(isDyn);
  /** The base URL a URL setting holds (values: the settings to read, default the current ones), or null. */
  const dynBase = (p, key, values = settingsOf(p)) => baseUrlOf(values[key], { httpLocal });
  /** The concrete host of net:setting:<key> (null: the setting is empty or not a URL the plugin may reach). */
  const dynHost = (p, cap, values) => { const b = dynBase(p, cap.slice(DYN.length), values); return b ? urlHost(b, { httpLocal }) : null; };
  /** On with all rights, unless the owner consented once and switched it off since (their grants are kept then). */
  function enableFromStart(id) {
    const p = reg.get(id);
    if (!p || p.source === 'installed') return;
    const e = entryOf(id);
    const all = p.manifest.capabilities;
    if (!e.enabled && e.granted.length) return;
    if (e.enabled && all.every((c) => e.granted.includes(c))) return;
    e.enabled = true;
    e.granted = [...all];
    save();
    log('info', id, 'switched on from the start');
  }

  /** Granted, and for net:setting:<key> granted for the host the setting names now (no host: nothing to reach, nothing to ask). */
  function hasCap(p, cap) {
    if (!p.manifest.capabilities.includes(cap)) return false;
    const e = entryOf(p.id);
    if (!isDyn(cap)) return e.granted.includes(cap);
    const h = dynHost(p, cap);
    return h == null || (e.granted.includes(cap) && e.hosts[cap] === h);
  }
  const missingCaps = (p) => p.manifest.capabilities.filter((c) => !hasCap(p, c));
  /** "net:setting:instanceUrl (plane.example.com)": what a consent is about. */
  const capName = (p, c) => (isDyn(c) && dynHost(p, c) ? `${c} (${dynHost(p, c)})` : c);
  /** Hosts a plugin may reach right now through ctx.http.fetch (and so a redirect may go to). */
  const reachable = (p, host) => (isHost(host) && hasCap(p, `net:${host}`)) || dynCaps(p).some((c) => dynHost(p, c) === host && hasCap(p, c));
  const viaSetting = (p, host) => dynCaps(p).some((c) => dynHost(p, c) === host && hasCap(p, c));

  /** Setting values with defaults, no secrets; `vals`: stored values (default: the plugin's current ones). */
  function settingsOf(p, vals = entryOf(p.id).settings) {
    const out = {};
    for (const s of p.manifest.settings || []) {
      if (s.type === 'secret') continue;
      out[s.key] = vals[s.key] !== undefined ? vals[s.key] : s.default !== undefined ? s.default : s.type === 'boolean' ? false : s.type === 'string[]' ? [] : s.type === 'number' ? 0 : '';
    }
    return out;
  }

  function info(p) {
    const icon = p.manifest.icon || 'puzzle';
    const values = settingsOf(p);
    for (const s of p.manifest.settings || []) if (s.type === 'secret') values[s.key] = { configured: !!deps.secrets.has(p.id, s.key) };
    const e = entryOf(p.id);
    return {
      id: p.id, name: p.manifest.name, version: p.manifest.version, description: p.manifest.description || '', icon,
      enabled: e.enabled, capabilities: [...p.manifest.capabilities], granted: p.manifest.capabilities.filter((c) => e.granted.includes(c) && hasCap(p, c)),
      // net:setting:<key> → the host it names now (null: not set): the consent dialog shows these, not the key.
      ...(dynCaps(p).length ? { hosts: Object.fromEntries(dynCaps(p).map((c) => [c, dynHost(p, c)])) } : {}),
      state: p.state, message: p.message, ...(p.tech ? { tech: p.tech } : {}),
      tabs: p.manifest.tabs.map((t) => ({ id: t.id === p.id ? `plugin:${p.id}` : `plugin:${p.id}.${t.id}`, tab: t.id, label: t.label, icon })),
      settings: (p.manifest.settings || []).map((s) => ({ ...s })),
      values,
      requires: { hermesPlugins: [...(p.manifest.requires?.hermesPlugins || [])] },
      source: p.source,
      installed: p.installed ? { ...p.installed } : null,
      ...(p.manifest.oauth && oauth ? { oauth: oauth.status(oauthView(p)) } : {}),
      ...(p.manifest.consentNote ? { consentNote: p.manifest.consentNote } : {}),
      ...(p.manifest.ownerOnly ? { ownerOnly: true } : {}),
      ...(p.hostPart ? { checks: checksOf(p) } : {}),
      ...(p.hostPart && sectionsOf(p).length ? { sections: sectionsOf(p).map(({ id, label, description, icon }) => ({ id, label, description, icon })) } : {}),
    };
  }
  // ---------- Settings sections of a host part (ADR 0041) ----------
  // A running host part's handle may list `sections`: { id, label, description, icon, view(lang, who), action(id, input,
  // actor, { lang, owner }) }. The app shows each as its own Settings section while the plugin runs; the view is
  // declarative and checked here. `who.owner` (ADR 0054): the request is the backend's user (server.mjs `owner`), not a
  // tool's token and not a colleague sharing a box; false whenever the caller does not say.
  function sectionsOf(p) {
    const list = ['ok', 'setup'].includes(p.state) && Array.isArray(p.hostHandle?.sections) ? p.hostHandle.sections : [];
    return list.filter((x) => SECTION_ID.test(String(x?.id || '')) && typeof x.view === 'function').slice(0, 4).map((x) => ({
      ...x, id: String(x.id), label: String(x.label || x.id).slice(0, 40), description: String(x.description || '').slice(0, 120), icon: String(x.icon || p.manifest.icon || 'puzzle').slice(0, 40),
    }));
  }
  function section(id, sid) {
    const p = running(id);
    const sec = sectionsOf(p).find((x) => x.id === sid);
    if (!sec) throw fail('this plugin has no such settings section', 404);
    return { p, sec };
  }
  async function sectionView(id, sid, lang, owner) {
    const { p, sec } = section(id, sid);
    return cleanSection(await withTimeout(Promise.resolve(sec.view(lang, { owner })), hookMs, `${p.id}.section.${sid}`, timers));
  }
  async function sectionAction(id, sid, actionId, body, actor, lang, owner) {
    const { p, sec } = section(id, sid);
    if (!SECTION_ID.test(actionId) || typeof sec.action !== 'function') throw fail('no such action', 404);
    const input = body?.input && typeof body.input === 'object' && !Array.isArray(body.input) ? body.input : {};
    ownerGate(p, owner);
    let r;
    try { r = await withTimeout(Promise.resolve(sec.action(actionId, input, actor, { lang, owner })), 2 * 60_000, `${p.id}.section.${sid}.${actionId}`, timers); } catch (err) {
      log('warn', id, `settings ${sid}: ${actionId}: ${err?.message || err}`);
      throw fail(String(err?.message || err), err?.status && err.status < 500 ? err.status : 502);
    }
    log('info', id, `settings ${sid}: ${actionId} by ${actor || 'unknown'}${r?.message ? ` (${String(r.message).slice(0, 200)})` : ''}`);
    return { ok: true, ...(r?.message ? { message: String(r.message).slice(0, 300) } : {}), view: cleanSection(r?.view || await sec.view(lang, { owner })) };
  }
  /** The status of each building block a host part reports (ADR 0033), with a fix the user can run. */
  function checksOf(p) {
    if (!p.hostHandle?.checks) return [];
    try {
      return (p.hostHandle.checks() || []).slice(0, 40).map((c) => ({
        id: String(c.id), label: String(c.label).slice(0, 200), state: ['ok', 'warn', 'error', 'off', 'pending'].includes(c.state) ? c.state : 'warn',
        detail: c.detail ? String(c.detail).slice(0, 1000) : null,
        ...(c.tech ? { tech: String(c.tech).slice(0, 1000) } : {}),
        action: c.action?.id ? { id: String(c.action.id), label: String(c.action.label || c.action.id).slice(0, 60) } : null,
      }));
    } catch (err) { return [{ id: 'checks', label: 'Status', state: 'error', detail: String(err?.message || err), action: null }]; }
  }
  /** Runs a check's fix (POST /api/plugins/:id/checks/:check/:action): only an action the check offers now. */
  async function runCheck(id, check, actionId, actor, owner = false) {
    const p = running(id);
    ownerGate(p, owner);
    const c = checksOf(p).find((x) => x.id === check);
    if (!c?.action || c.action.id !== actionId || !p.hostHandle?.fix) throw fail('this step has no such action (any more)', 409);
    log('info', id, `${c.label}: ${c.action.label} by ${actor || 'unknown'}`);
    let r;
    try { r = await withTimeout(p.hostHandle.fix(check, actionId), 10 * 60_000, `${id}.fix`, timers); } catch (err) {
      log('warn', id, `${c.label}: ${err?.message || err}`);
      broadcastList();
      throw fail(String(err?.message || err), err?.status && err.status < 500 ? err.status : 502);
    }
    broadcastList();
    return { ok: true, ...(r?.message ? { message: String(r.message).slice(0, 300) } : {}), plugin: info(p) };
  }
  /**
   * A plugin whose manifest says ownerOnly (ADR 0058): settings, secrets, switching on, checks' fixes, its sections'
   * actions and reloading are the box's owner's (server.mjs `owner`: ownsAccess), never a colleague's or a tool's.
   * Switching it off stays open to everyone who may manage plugins (the safe direction).
   */
  function ownerGate(p, owner, body = null) {
    if (!p.manifest.ownerOnly || owner === true) return;
    if (body && Object.keys(body).length === 1 && body.enabled === false) return;
    throw fail(`only the owner of this box can change ${p.manifest.name}`, 409, { code: 'owner_only' });
  }
  /** What oauth.mjs needs of a plugin: its manifest, a setting and a secret. */
  const oauthView = (p) => ({ id: p.id, manifest: p.manifest, setting: (k) => settingsOf(p)[k], secret: (k) => deps.secrets.get(p.id, k) });

  const broadcastList = () => deps.broadcast('plugins', {});
  const emit = (p, type, ids) => deps.broadcast('plugin', { plugin: p.id, type, ...(ids?.length ? { ids: ids.map(String).slice(0, 200) } : {}) });
  function setState(p, state, message = null, tech = null) {
    if (p.state === state && p.message === message && p.tech === tech) return;
    p.tech = tech;
    p.state = state;
    p.message = message;
    emit(p, 'status');
    broadcastList();
  }

  // ---------- ctx ----------
  function makeCtx(p) {
    const need = (cap) => {
      if (!hasCap(p, cap)) throw new PluginError(`capability ${cap} not granted to plugin ${p.id}`, 403);
    };
    const ctxLog = (level) => (msg) => log(level, p.id, String(msg));
    const guarded = (fn, what) => async () => {
      if (!p.running) return;
      try { await fn(); } catch (err) { log('error', p.id, `${what}: ${err?.message || err}`); }
    };
    const track = (t, clear) => { const h = { t, clear }; p.timers.add(h); return () => { clear(t); p.timers.delete(h); }; };
    let store = null;
    return Object.freeze({
      id: p.id,
      manifest: p.manifest,
      settings: () => settingsOf(p),
      secret: (key) => {
        if (!(p.manifest.settings || []).some((s) => s.key === key && s.type === 'secret')) throw new PluginError(`no secret setting ${key}`, 400);
        return deps.secrets.get(p.id, key);
      },
      storage: Object.freeze({
        get: async (key) => { need('storage'); return (store ||= deps.storage(p.id)).get(key); },
        set: async (key, value) => { need('storage'); return (store ||= deps.storage(p.id)).set(key, value); },
        delete: async (key) => { need('storage'); return (store ||= deps.storage(p.id)).delete(key); },
        list: async () => { need('storage'); return (store ||= deps.storage(p.id)).list(); },
      }),
      inbox: Object.freeze({
        add: async ({ title, text = '', body = '', level = 'info', item = null, key = null } = {}) => {
          need('inbox');
          if (typeof title !== 'string' || !title.trim()) throw new PluginError('inbox.add: title is required');
          return deps.inbox({ plugin: p.id, pluginName: p.manifest.name, title: title.slice(0, 200), text: String(text).slice(0, 2000), body: String(body).slice(0, 8000), level: ['info', 'warn', 'error'].includes(level) ? level : 'info', item: item == null ? null : String(item).slice(0, 300), key: key == null ? null : String(key).slice(0, 200) });
        },
      }),
      push: Object.freeze({
        notify: async ({ title, body = '', item = null } = {}) => {
          need('push');
          if (typeof title !== 'string' || !title.trim()) throw new PluginError('push.notify: title is required');
          return deps.push({ plugin: p.id, pluginName: p.manifest.name, title: title.slice(0, 120), body: String(body).slice(0, 200), item: item == null ? null : String(item).slice(0, 300) });
        },
      }),
      hermes: Object.freeze({
        connected: () => !!deps.hermes.connected(),
        // A chat in New Task, prefilled; it starts only when the user sends it (no agent run on outside content).
        chat: async ({ title, text }) => {
          need('hermes.chat');
          if (typeof text !== 'string' || !text.trim()) throw new PluginError('hermes.chat: text is required');
          const r = await deps.hermes.chat({ title: title ? String(title).slice(0, 120) : undefined, text: text.slice(0, 100_000), plugin: p.id });
          if (r?.sessionId) ownChat(p.id, String(r.sessionId));
          return r;
        },
        // A chat this plugin opened before, if it still exists: { sessionId } (a draft that was started since is
        // followed to its session), else null (deleted or discarded). Lets an item link its chat instead of opening another.
        findChat: async (sessionId) => {
          need('hermes.chat');
          if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) return null;
          const r = deps.hermes.findChat ? await deps.hermes.findChat(sessionId) : null;
          return r?.sessionId ? { sessionId: String(r.sessionId) } : null;
        },
        // One stateless completion without tools (the gateway's llm.oneshot): text in, text out. `task` picks
        // Hermes' auxiliary.<task> settings (model, timeout); outside content in `input` cannot make anything act.
        complete: async ({ instructions = '', input = '', task, maxTokens = 1024, temperature = 0.3, timeoutMs = LLM_TIMEOUT_MS } = {}) => {
          need('hermes.llm');
          if (typeof input !== 'string' || typeof instructions !== 'string' || !(input.trim() || instructions.trim())) throw new PluginError('hermes.complete: instructions or input is required');
          if (task != null && !LLM_TASK_RE.test(String(task))) throw new PluginError(`hermes.complete: invalid task ${task}`);
          const r = await deps.hermes.call('llm.oneshot', {
            instructions: instructions.slice(0, LLM_INPUT_MAX), input: input.slice(0, LLM_INPUT_MAX),
            ...(task ? { task: String(task) } : {}),
            max_tokens: Math.max(1, Math.min(Math.floor(Number(maxTokens)) || 1024, 16_000)),
            temperature: Math.max(0, Math.min(Number(temperature) || 0, 2)),
          }, Math.max(1000, Math.min(Number(timeoutMs) || LLM_TIMEOUT_MS, 600_000)), p.id);
          return { text: String(r?.text ?? '') };
        },
        rpc: async (companion, method, params = {}, { timeoutMs = 60_000 } = {}) => {
          need(`hermes.rpc:${companion}`);
          if (!RPC_METHOD_RE.test(String(method))) throw new PluginError(`invalid RPC method ${method}`);
          return deps.hermes.call(`plugin.${companion}.${method}`, params, Math.max(1000, Math.min(timeoutMs, 600_000)));
        },
      }),
      http: Object.freeze({
        // https to the hosts the manifest declared (net:<host>) and the user granted; { oauth: true } adds the
        // plugin's access token and refreshes it once after a 401. JSON in, JSON out: { status, ok, headers, text }.
        fetch: async (url, init = {}) => {
          const host = urlHost(url, { httpLocal });
          if (!host) throw new PluginError(`http.fetch: only https URLs (${String(url).slice(0, 100)})`);
          // http (a loopback host with the dev flag) only through a URL setting, never a static net:<host>.
          if (!/^https:/i.test(String(url)) && !viaSetting(p, host)) throw new PluginError(`http.fetch: only https URLs (${String(url).slice(0, 100)})`);
          if (!reachable(p, host)) need(`net:${host}`);
          if (!deps.fetch) throw new PluginError('http.fetch is not available here', 501);
          const req = httpInit(init);
          const allow = (h) => reachable(p, h);
          const go = (headers) => deps.fetch(String(url), { ...req, headers }, { allow, timeoutMs: req.timeoutMs, httpLocal: viaSetting(p, host) && httpLocal });
          if (!init.oauth) return go(req.headers);
          need('oauth');
          const bearer = async (force) => ({ ...req.headers, authorization: `Bearer ${await oauthToken(p, force)}` });
          const r = await go(await bearer(false));
          return r.status === 401 ? go(await bearer(true)) : r;
        },
      }),
      oauth: Object.freeze({
        status: async () => { need('oauth'); return oauthOf(p).status(oauthView(p)); },
        token: async () => { need('oauth'); return oauthToken(p, false); },
        disconnect: async () => { need('oauth'); await oauthOf(p).disconnect(oauthView(p)); return true; },
      }),
      emit: (type, ids) => { if (['items', 'item', 'status'].includes(type)) emit(p, type, Array.isArray(ids) ? ids : ids != null ? [ids] : undefined); },
      status: (state, message = null) => {
        if (!['ok', 'setup', 'error'].includes(state)) throw new PluginError(`unknown status ${state}`);
        if (p.running) setState(p, state, message ? String(message).slice(0, 500) : null);
      },
      every: (ms, fn) => track(timers.setInterval(guarded(fn, 'every'), Math.max(1000, ms)), timers.clearInterval),
      after: (ms, fn) => track(timers.setTimeout(guarded(fn, 'after'), Math.max(0, ms)), timers.clearTimeout),
      log: Object.freeze({ info: ctxLog('info'), warn: ctxLog('warn'), error: ctxLog('error') }),
    });
  }

  function httpInit(init) {
    if (!init || typeof init !== 'object' || Array.isArray(init)) throw new PluginError('http.fetch: init must be an object');
    const method = String(init.method || 'GET').toUpperCase();
    if (!HTTP_METHODS.includes(method)) throw new PluginError(`http.fetch: method ${method} is not allowed`);
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) {
      const name = String(k).toLowerCase();
      if (HTTP_HEADER_DENY.has(name) || (name === 'authorization' && init.oauth)) throw new PluginError(`http.fetch: header ${name} is set by the host`);
      if (!/^[a-z0-9-]{1,80}$/.test(name) || typeof v !== 'string' || v.length > 8000 || /[\r\n]/.test(v)) throw new PluginError(`http.fetch: invalid header ${name}`);
      headers[name] = v;
    }
    if (init.body != null && typeof init.body !== 'string') throw new PluginError('http.fetch: body must be a string (JSON.stringify it)');
    if (init.body && init.body.length > HTTP_BODY_MAX) throw new PluginError('http.fetch: body too large', 413);
    const timeoutMs = Math.max(1000, Math.min(Number(init.timeoutMs) || HTTP_TIMEOUT_MS, HTTP_TIMEOUT_MAX_MS));
    return { method, headers, ...(init.body != null && method !== 'GET' ? { body: init.body } : {}), timeoutMs };
  }

  const oauthOf = (p) => {
    if (!p.manifest.oauth) throw new PluginError('this plugin declares no oauth block', 400);
    if (!oauth) throw new PluginError('OAuth is not available here', 501);
    return oauth;
  };
  /** The access token; a lost grant puts the plugin into setup ("Reconnect …"). */
  const oauthToken = (p, force) => oauthOf(p).token(oauthView(p), {
    force,
    onReconnect: (msg) => { if (p.running) setState(p, 'setup', msg.slice(0, 500)); broadcastList(); },
  }).catch((err) => { throw err.code === 'reconnect' ? Object.assign(new PluginError(err.message, 409), { code: 'reconnect' }) : err; });

  /**
   * What the host part of a bundled plugin gets besides the host's extension points (deps.hostApi): its own
   * settings (with defaults, and as stored: unset keys fall back to the environment), secrets, status and log,
   * and whether a host.* capability is granted.
   */
  function hostCtx(p) {
    return Object.freeze({
      id: p.id,
      settings: () => settingsOf(p),
      stored: () => ({ ...entryOf(p.id).settings }),
      secret: (key) => deps.secrets.get(p.id, key),
      granted: (cap) => hasCap(p, cap),
      // The checks changed (a step finished, a profile appeared): clients refetch the catalog.
      changed: () => broadcastList(),
      // `tech`: what the message leaves out for people, shown under "Details".
      status: (state, message = null, tech = null) => {
        if (!['starting', 'ok', 'setup', 'error'].includes(state)) throw new Error(`unknown status ${state}`);
        if (p.running) setState(p, state, message ? String(message).slice(0, 500) : null, tech ? String(tech).slice(0, 500) : null);
      },
      log: Object.freeze({ info: (m) => log('info', p.id, String(m)), warn: (m) => log('warn', p.id, String(m)), error: (m) => log('error', p.id, String(m)) }),
    });
  }

  // ---------- lifecycle ----------
  async function start(p) {
    if (p.running) return;
    if (!entryOf(p.id).enabled) { setState(p, 'off'); return; }
    if (p.loadError || !p.def) { setState(p, 'error', p.loadError || 'not loaded'); return; }
    const missing = missingCaps(p);
    if (missing.length) { setState(p, 'consent', `needs consent: ${missing.map((c) => capName(p, c)).join(', ')}`); return; }
    p.ctx = makeCtx(p);
    p.running = true;
    p.state = 'starting';
    p.message = null;
    try {
      // The host part of a bundled plugin first (ADR 0033): it registers what the plugin adds to the host.
      if (p.hostPart) {
        if (!deps.hostApi) throw new Error('this host has no extension points for host parts');
        p.hostHandle = await withTimeout(p.hostPart.start(deps.hostApi(p.id, hostCtx(p))), hookMs, `${p.id}.host.start`, timers);
      }
      if (p.def.start) await withTimeout(p.def.start(p.ctx), hookMs, `${p.id}.start`, timers);
      // Still starting with a message: the host part says when it is connected.
      if (p.state === 'starting' && !p.message) setState(p, 'ok');
    } catch (err) {
      log('error', p.id, `start failed: ${err?.message || err}`);
      await stop(p);
      setState(p, 'error', `start failed: ${err?.message || err}`);
    }
  }

  /** reason: 'disabled' when the user switched the plugin off; else a restart, reload or shutdown (host parts keep what they set up). */
  async function stop(p, reason = 'restart') {
    for (const h of p.timers) h.clear(h.t);
    p.timers.clear();
    if (!p.running) return;
    p.running = false;
    try { if (p.def?.stop) await withTimeout(p.def.stop(p.ctx), hookMs, `${p.id}.stop`, timers); } catch (err) { log('warn', p.id, `stop failed: ${err?.message || err}`); }
    const handle = p.hostHandle;
    p.hostHandle = null;
    try { if (handle?.stop) await withTimeout(handle.stop(reason), hookMs, `${p.id}.host.stop`, timers); } catch (err) { log('warn', p.id, `host part stop failed: ${err?.message || err}`); }
    for (const [tok, a] of approvals) if (a.plugin === p.id) approvals.delete(tok);
  }

  /** Calls a plugin hook; a crash is the plugin's, never the host's: logged and answered with 502. */
  async function call(p, what, fn, ms = hookMs) {
    try {
      return await withTimeout(fn(), ms, `${p.id}.${what}`, timers);
    } catch (err) {
      if (isClientError(err)) throw fail(err.message, err.status);
      if (err?.status === 504) { log('error', p.id, err.message); throw err; }
      log('error', p.id, `${what} failed: ${err?.stack || err?.message || err}`);
      throw fail(`Plugin ${p.id}: ${what} failed: ${err?.message || err}`, 502);
    }
  }

  function running(id) {
    const p = reg.get(id);
    if (!p || !visible(p)) throw fail('plugin not found', 404);
    if (!entryOf(id).enabled) throw fail('plugin is not enabled', 404);
    if (p.state === 'consent') throw fail(p.message || 'plugin needs consent', 409);
    if (!p.running) throw fail(p.message || 'plugin is not running', 503);
    return p;
  }

  // ---------- settings ----------
  async function update(id, body, actor, owner = false) {
    const p = reg.get(id);
    if (!p || !visible(p)) throw fail('plugin not found', 404);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('body must be a JSON object');
    ownerGate(p, owner, body);
    const e = entryOf(id);
    const defs = new Map((p.manifest.settings || []).map((s) => [s.key, s]));
    let settingsChanged = false;
    let next = null;
    if (body.settings != null) {
      if (typeof body.settings !== 'object' || Array.isArray(body.settings)) throw fail('settings must be an object');
      next = { ...e.settings };
      for (const [k, v] of Object.entries(body.settings)) {
        const def = defs.get(k);
        if (!def) throw fail(`unknown setting ${k}`);
        if (def.type === 'secret') throw fail(`setting ${k} is a secret: send it under "secrets"`);
        next[k] = v === null ? undefined : cleanValue(def, v);
      }
    }
    // net:setting:<key> (ADR 0029): the hosts before and after this change. A consent in the same request is for the
    // host the client showed (consentHosts); if the setting names another one by now, nothing is changed.
    const before = Object.fromEntries(dynCaps(p).map((c) => [c, dynHost(p, c)]));
    const values = settingsOf(p, next ? Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) : undefined);
    const after = Object.fromEntries(dynCaps(p).map((c) => [c, dynHost(p, c, values)]));
    if (body.consentHosts != null && (typeof body.consentHosts !== 'object' || Array.isArray(body.consentHosts))) throw fail('consentHosts must map net:setting:<key> to a host');
    for (const c of Array.isArray(body.consent) ? body.consent : []) {
      if (!isDyn(c) || !body.consentHosts || !Object.hasOwn(body.consentHosts, c)) continue;
      if ((body.consentHosts[c] ?? null) !== after[c]) throw fail(`the server changed to ${after[c] || 'none'} meanwhile: agree again`, 409, { hosts: after });
    }
    if (next) {
      settingsChanged = stableStringify(next) !== stableStringify(e.settings);
      e.settings = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
    }
    let hostChanged = false;
    for (const c of dynCaps(p)) {
      const h = after[c];
      if (h === before[c]) continue;
      hostChanged = true;
      // Another server: the consent named the old host. The plugin starts again and asks for consent to the new one.
      if (e.granted.includes(c) && h != null && e.hosts[c] !== h) {
        e.granted = e.granted.filter((x) => x !== c);
        delete e.hosts[c];
        log('info', id, `${c} now names ${h} (was ${before[c] || 'none'}): needs consent again`);
      }
      // A token for the old server never goes to the new one: secrets bound to this setting are cleared
      // (a new one in this same request is set below).
      for (const sd of p.manifest.settings || []) {
        if (sd.type !== 'secret' || `${DYN}${sd.forHost}` !== c || !deps.secrets.has(id, sd.key)) continue;
        deps.secrets.set(id, sd.key, null);
        settingsChanged = true;
        log('info', id, `secret ${sd.key} cleared: it was for ${before[c] || 'no server'}, the server is now ${h || 'none'}`);
      }
    }
    if (body.secrets != null) {
      if (typeof body.secrets !== 'object' || Array.isArray(body.secrets)) throw fail('secrets must be an object');
      for (const [k, v] of Object.entries(body.secrets)) {
        if (defs.get(k)?.type !== 'secret') throw fail(`unknown secret ${k}`);
        if (v !== null && (typeof v !== 'string' || !v || v.length > 4096)) throw fail(`secret ${k} must be a non-empty string or null`);
      }
      for (const [k, v] of Object.entries(body.secrets)) deps.secrets.set(id, k, v);
      if (Object.keys(body.secrets).length) settingsChanged = true;
    }
    if (body.consent != null && (!Array.isArray(body.consent) || body.consent.some((c) => typeof c !== 'string'))) throw fail('consent must be a list of capabilities');
    const consent = body.consent || null;
    // Consent covers what the manifest asks for, nothing more; a URL setting's capability is bound to its host now.
    if (consent) {
      e.granted = p.manifest.capabilities.filter((c) => consent.includes(c) || e.granted.includes(c));
      for (const c of dynCaps(p)) if (consent.includes(c)) e.hosts[c] = dynHost(p, c);
    }
    if (body.enabled === true) {
      const missing = missingCaps(p);
      if (missing.length) throw fail(`switching ${p.manifest.name} on needs consent to: ${missing.map((c) => capName(p, c)).join(', ')}`, 409, { needsConsent: missing });
      if (p.loadError) throw fail(`plugin could not be loaded: ${p.loadError}`, 409);
    }
    const wasEnabled = e.enabled;
    if (typeof body.enabled === 'boolean') e.enabled = body.enabled;
    save();
    log('info', id, `settings updated by ${actor || 'unknown'}${typeof body.enabled === 'boolean' ? ` (enabled: ${body.enabled})` : ''}`);
    if (!e.enabled) { await stop(p, 'disabled'); setState(p, 'off'); }
    else if (!wasEnabled || !p.running) await start(p);
    // Another server, or something to agree to again: start over (start() waits for the consent).
    else if (hostChanged || missingCaps(p).length) { await stop(p); await start(p); }
    else if (settingsChanged) {
      if (p.def.settingsChanged) await call(p, 'settingsChanged', () => p.def.settingsChanged(p.ctx, settingsOf(p))).catch(() => {});
      else { await stop(p); await start(p); }
    }
    broadcastList();
    return info(p);
  }

  // ---------- views, moves, actions ----------
  function checkView(p, v, kind, tab) {
    if (!v || typeof v !== 'object' || v.kind !== kind) throw fail(`Plugin ${p.id}: ${kind} returned no ${kind} view`, 502);
    if (kind === 'board') {
      if ((v.columns != null && !Array.isArray(v.columns)) || !Array.isArray(v.cards) || v.cards.length > 5000) throw fail(`Plugin ${p.id}: invalid board view`, 502);
      // Columns: the view's own, else the manifest tab's, else the board's (which move freely, like the board).
      const own = v.columns?.length ? v.columns : p.manifest.tabs.find((t) => t.id === tab)?.columns;
      if (!own?.length) return { ...v, viewVersion: v.viewVersion || VIEW_VERSION, columns: BOARD_COLUMNS.map((c) => ({ ...c })), boardColumns: true, moves: v.moves || Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, '*'])) };
      return { ...v, viewVersion: v.viewVersion || VIEW_VERSION, columns: own };
    }
    if (kind === 'detail' && !Array.isArray(v.sections)) throw fail(`Plugin ${p.id}: invalid detail view`, 502);
    return { ...v, viewVersion: v.viewVersion || VIEW_VERSION };
  }
  const tabOf = (p, tab) => {
    if (!p.manifest.tabs.some((t) => t.id === tab)) throw fail('tab not found', 404);
    return tab;
  };
  function cleanInput(input) {
    if (input == null) return {};
    if (typeof input !== 'object' || Array.isArray(input)) throw fail('input must be an object');
    if (JSON.stringify(input).length > MAX_INPUT_CHARS) throw fail('input too large', 413);
    return input;
  }

  async function board(id, tab, lang) {
    const p = running(id);
    tabOf(p, tab);
    if (!p.def.board) throw fail('this plugin has no board', 404);
    return checkView(p, await call(p, 'board', () => p.def.board(p.ctx, { tab, lang })), 'board', tab);
  }

  async function detail(id, item, lang) {
    const p = running(id);
    if (!p.def.detail) throw fail('this plugin has no detail view', 404);
    return withItemChat(p, item, checkView(p, await call(p, 'detail', () => p.def.detail(p.ctx, { item, lang })), 'detail'));
  }
  /**
   * A detail's `chat` section (ADR 0046): the host names the item's session (null until the first message); without the
   * capability (or without the hook that composes its messages) the section is left out.
   */
  function withItemChat(p, item, v) {
    if (!v?.sections?.some((s) => s?.type === 'chat')) return v;
    const ok = hasCap(p, 'hermes.chat.embedded') && typeof p.def.chatCompose === 'function' && !!deps.hermes?.itemChat;
    const sid = ok ? itemChatKey(p.id, item) : null;
    return { ...v, sections: v.sections.filter((s) => s?.type !== 'chat' || ok).map((s) => (s?.type === 'chat' ? { ...s, sessionId: sid } : s)) };
  }

  /**
   * POST …/items/:item/chat: a message into the item's own chat (ADR 0046). The plugin composes what goes along with it
   * (chatCompose: the item's context, what changed since); the host opens the hidden session on the first message
   * (deps.hermes.itemChat.create) and sends through the backend's normal send path, so approvals, files, voice and the
   * outbox work as in any chat. `go`: the user pressed the item's Go button.
   */
  async function itemChat(id, item, body, actor, lang) {
    const p = running(id);
    if (!hasCap(p, 'hermes.chat.embedded')) throw fail(`capability hermes.chat.embedded not granted to plugin ${p.id}`, 409);
    if (typeof p.def.chatCompose !== 'function' || !deps.hermes?.itemChat) throw fail('this plugin has no item chat', 404);
    if (body == null || typeof body !== 'object' || Array.isArray(body)) throw fail('body must be an object');
    const text = body.text == null ? '' : body.text;
    if (typeof text !== 'string' || text.length > ITEM_CHAT_TEXT_MAX) throw fail('text must be a string');
    const go = body.go === true;
    const media = { images: Array.isArray(body.images) ? body.images : [], audio: body.audio || null, files: Array.isArray(body.files) ? body.files : [] };
    if (!go && !text.trim() && !media.images.length && !media.audio && !media.files.length) throw fail('nothing to send');
    const input = cleanInput(body.input);
    const existing = itemChatKey(p.id, item);
    const r = await call(p, 'chatCompose', () => p.def.chatCompose(p.ctx, { item, text, go, input, first: !existing, actor, lang }), actionMs);
    const display = typeof r?.display === 'string' && r.display.trim() ? r.display.slice(0, 4000) : text;
    const context = typeof r?.context === 'string' ? r.context.slice(0, ITEM_CHAT_TEXT_MAX) : '';
    if (!display.trim() && !context.trim() && !media.images.length && !media.audio && !media.files.length) throw fail('nothing to send');
    let sid = existing;
    if (!sid) {
      const title = typeof r?.title === 'string' && r.title.trim() ? r.title.slice(0, 120) : p.manifest.name;
      sid = String(await deps.hermes.itemChat.create({ plugin: p.id, pluginName: p.manifest.name, item, title }));
      ownItemChat(p.id, item, sid);
      log('info', p.id, `item chat opened by ${actor || 'unknown'}`);
    }
    const sent = await deps.hermes.itemChat.send(sid, { display, context, ...media });
    const key = chatKey(sid);
    if (key) {
      chats[key] = { ...chats[key], seen: { column: 'doing', running: true, archived: false } };
      saveChats();
      await deliver(key, { event: existing ? 'message' : 'started', column: 'doing', running: true });
    }
    emit(p, 'items', [item]);
    return { status: 200, body: { ok: true, sessionId: sid, ...(sent && typeof sent === 'object' ? sent : {}) } };
  }

  async function move(id, item, to, lang) {
    const p = running(id);
    if (typeof to !== 'string' || !ID_RE.test(to)) throw fail('to must be a column id');
    if (!p.def.move) throw fail('cards of this plugin cannot be moved', 405);
    await call(p, 'move', () => p.def.move(p.ctx, { item, to, lang }));
    emit(p, 'items', [item]);
    return { ok: true };
  }

  function audit(p, { item, action, summary, actor, ok, error }) {
    try { deps.audit({ plugin: p.id, pluginName: p.manifest.name, item, action, summary, actor, ok, error: error || null }); } catch (err) { log('error', p.id, `audit failed: ${err.message}`); }
  }

  async function action(id, item, name, body, actor, lang) {
    const p = running(id);
    const a = Object.hasOwn(p.def.actions, name) ? p.def.actions[name] : null;
    if (!a) throw fail('action not found', 404);
    const input = cleanInput(body?.input);
    const effect = a.effect || 'none';
    if (effect !== 'external') {
      if (body?.approval) throw fail('this action needs no approval');
      const r = await call(p, `action ${name}`, () => a.run(p.ctx, { item, input, actor, lang }), actionMs);
      emit(p, 'items', [item]);
      return result(p, item, r, lang);
    }
    // External: (1) prepare says exactly what would happen and a token comes back; (2) the client confirms
    // and returns with the token; (3) the token is checked and used up, prepare runs again and must hash the
    // same (same item revision, same content); then run.
    let ap = null;
    if (body?.approval) {
      const tok = String(body.approval);
      ap = approvals.get(tok);
      if (!ap || ap.plugin !== p.id || ap.item !== item || ap.action !== name) throw fail('approval is not valid for this action', 409);
      approvals.delete(tok); // one try per approval, also when it fails below
      if (ap.expiresAt <= now()) throw fail('approval expired, confirm again', 409);
    }
    const prepared = await call(p, `action ${name} (prepare)`, () => a.prepare(p.ctx, { item, input, actor, lang }), actionMs);
    if (!prepared || typeof prepared.summary !== 'string') throw fail(`Plugin ${p.id}: prepare() returned no summary`, 502);
    const hash = deps.hash(stableStringify({ plugin: p.id, item, action: name, revision: prepared.revision ?? null, content: prepared.content ?? null }));
    if (!ap) {
      for (const [tok, x] of approvals) if (x.expiresAt <= now()) approvals.delete(tok);
      const token = deps.token();
      const expiresAt = now() + APPROVAL_TTL_MS;
      approvals.set(token, { plugin: p.id, item, action: name, hash, expiresAt });
      return { status: 200, body: { ok: false, needsApproval: true, approval: { token, summary: prepared.summary.slice(0, 500), ...(prepared.details ? { details: String(prepared.details).slice(0, 4000) } : {}), hash, expiresAt } } };
    }
    if (ap.hash !== hash) throw fail('the item changed since it was approved, confirm again', 409);
    let r;
    try {
      r = await call(p, `action ${name}`, () => a.run(p.ctx, { item, input, actor, prepared, lang }), actionMs);
    } catch (err) {
      audit(p, { item, action: name, summary: prepared.summary, actor, ok: false, error: err.message });
      throw err;
    }
    audit(p, { item, action: name, summary: prepared.summary, actor, ok: true });
    emit(p, 'items', [item]);
    return result(p, item, r, lang);
  }

  async function result(p, item, r, lang) {
    const out = { ok: true };
    if (r && typeof r === 'object') {
      if (typeof r.message === 'string') out.message = r.message.slice(0, 300);
      if (r.chat?.sessionId) out.chat = { sessionId: String(r.chat.sessionId) };
    }
    if (item != null && p.def.detail) {
      try { out.view = withItemChat(p, item, checkView(p, await withTimeout(p.def.detail(p.ctx, { item, lang }), hookMs, `${p.id}.detail`, timers), 'detail')); } catch { /* the client refetches */ }
    }
    return { status: 200, body: out };
  }

  async function tabAction(id, tab, name, body, actor, lang) {
    const p = running(id);
    tabOf(p, tab);
    const a = Object.hasOwn(p.def.tabActions, name) ? p.def.tabActions[name] : null;
    if (!a) throw fail('action not found', 404);
    const r = await call(p, `tab action ${name}`, () => a.run(p.ctx, { tab, input: cleanInput(body?.input), actor, lang }), actionMs);
    emit(p, 'items');
    const out = { ok: true };
    if (typeof r?.message === 'string') out.message = r.message.slice(0, 300);
    if (r?.chat?.sessionId) out.chat = { sessionId: String(r.chat.sessionId) };
    return { status: 200, body: out };
  }

  // ---------- OAuth: connect, disconnect (ADR 0024) ----------
  /** A plugin that may use OAuth: visible, switched on, the capability granted (it may be in setup). */
  function oauthPlugin(id) {
    const p = reg.get(id);
    if (!p || !visible(p)) throw fail('plugin not found', 404);
    if (!p.manifest.oauth) throw fail('this plugin has no OAuth connection', 404);
    if (!entryOf(id).enabled) throw fail('switch the plugin on first', 409);
    if (!entryOf(id).granted.includes('oauth')) throw fail('the plugin needs consent to oauth first', 409);
    oauthOf(p);
    return p;
  }
  /** Connected or disconnected: the plugin starts again with the new state (or hears it in oauthChanged). */
  async function oauthChanged(p) {
    broadcastList();
    if (!entryOf(p.id).enabled) return;
    if (p.running && p.def?.oauthChanged) await call(p, 'oauthChanged', () => p.def.oauthChanged(p.ctx, oauth.status(oauthView(p)))).catch(() => {});
    else { await stop(p); await start(p); }
    broadcastList();
  }
  async function oauthStart(id, actor) {
    const p = oauthPlugin(id);
    const r = await oauth.start(oauthView(p));
    log('info', id, `${p.manifest.oauth.provider} connection started by ${actor || 'unknown'}`);
    return r;
  }
  async function oauthFinish(p, q) {
    const account = await oauth.finish(oauthView(p), q);
    await oauthChanged(p);
    return { ok: true, account, plugin: info(p) };
  }

  /**
   * GET /api/plugins/:id/oauth/callback?code&state: the provider's redirect, outside the auth gate (a
   * cross-site redirect carries no SameSite=Strict cookie). Only a valid, unused state of this plugin counts.
   */
  async function oauthCallback(id, query) {
    const q = { code: query?.get?.('code') || '', state: query?.get?.('state') || '', error: query?.get?.('error') || '' };
    const p = reg.get(id);
    if (!p || !oauth || oauth.pluginOf(q.state) !== id) return { status: 400, ok: false, message: 'This link is not valid (any more). Start the connection again in Agentbox.' };
    try {
      const r = await oauthFinish(p, q);
      return { status: 200, ok: true, message: `${p.manifest.name} is connected to ${p.manifest.oauth.provider}${r.account ? ` as ${r.account}` : ''}. You can close this tab.` };
    } catch (err) {
      log('warn', id, `oauth callback: ${err.message}`);
      return { status: err.status >= 400 && err.status < 500 ? err.status : 502, ok: false, message: err.message };
    }
  }

  // ---------- chats a plugin opened: their lifecycle (hermes.chat.events, ADR 0030) ----------
  // chatId (what ctx.hermes.chat returned, a draft id) → { plugin, at, sessionId (once started), seen: { column, running, archived } }.
  // Only the plugin that opened a chat hears about it; the last state seen is kept so a restart misses no finished turn.
  let chats = (() => { try { const c = deps.chats?.load?.(); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; } catch { return {}; } })();
  const bySession = new Map(); // sessionId → chatId (server.mjs asks for every card it pushes)
  const byItem = new Map(); // `${plugin}\u0000${item}` → sessionId of the item's own chat (ADR 0046)
  const itemKey = (plugin, item) => `${plugin}\u0000${item}`;
  const index = () => {
    bySession.clear();
    byItem.clear();
    for (const [k, c] of Object.entries(chats)) {
      if (c?.sessionId) bySession.set(c.sessionId, k);
      if (c?.item != null && c.sessionId) byItem.set(itemKey(c.plugin, c.item), c.sessionId);
    }
  };
  index();
  const saveChats = () => { index(); try { deps.chats?.save?.(chats); } catch (err) { log('warn', 'host', `chats: ${err.message}`); } };
  function prune() {
    for (const embedded of [false, true]) {
      const ids = Object.keys(chats).filter((k) => !!chats[k].item === embedded);
      const max = embedded ? ITEM_CHATS_MAX : CHATS_MAX;
      if (ids.length > max) for (const k of ids.sort((a, b) => chats[a].at - chats[b].at).slice(0, ids.length - max)) delete chats[k];
    }
  }
  function ownChat(plugin, chatId) {
    chats[chatId] = { plugin, at: now(), sessionId: chatId.startsWith('draft:') ? null : chatId, seen: null };
    prune();
    saveChats();
  }
  /** An item's own chat (hidden session, ADR 0046): known from its first message on, also after a restart. */
  function ownItemChat(plugin, item, sessionId) {
    chats[sessionId] = { plugin, item: String(item), at: now(), sessionId, seen: null };
    prune();
    saveChats();
  }
  /** The session of an item's own chat, or null. */
  const itemChatKey = (plugin, item) => byItem.get(itemKey(plugin, String(item))) || null;
  /** The chat a session or draft id belongs to (its chatId), or null when no plugin opened it. */
  function chatKey(id) {
    if (!id) return null;
    if (chats[id]) return id;
    return bySession.get(id) || null;
  }
  /** Hands an event to the plugin that opened the chat, if it is running, may hear it and has the hook. */
  async function deliver(key, ev) {
    const c = chats[key];
    const p = c && reg.get(c.plugin);
    const embedded = c?.item != null;
    if (!p?.running || !p.def?.chatChanged || !hasCap(p, embedded ? 'hermes.chat.embedded' : 'hermes.chat.events')) return false;
    const text = typeof ev.lastAssistantText === 'function' ? ev.lastAssistantText() : ev.lastAssistantText;
    // An item's chat: the item, and the update blocks of the answer (parsed by the backend, shared/item-chat.ts).
    const updates = embedded && ev.event === 'turn' ? (typeof ev.updates === 'function' ? ev.updates() : ev.updates) : null;
    const payload = {
      ...(embedded ? { item: c.item, embedded: true } : {}),
      ...(Array.isArray(updates) ? { updates: updates.slice(0, 10) } : {}),
      chatId: key, sessionId: c.sessionId || key, event: ev.event,
      column: ev.column ?? c.seen?.column ?? null, running: !!(ev.running ?? c.seen?.running), archived: !!(ev.archived ?? c.seen?.archived),
      ...(ev.title ? { title: String(ev.title).slice(0, 200) } : {}),
      ...(typeof text === 'string' && text ? { lastAssistantText: text.slice(-CHAT_TEXT_MAX) } : {}),
      ...(ev.error ? { error: String(ev.error).slice(0, 300) } : {}),
      ...(ev.event === 'turn' ? { finishedAt: Math.floor(now() / 1000) } : {}),
    };
    await call(p, 'chatChanged', () => p.def.chatChanged(p.ctx, payload)).catch(() => {});
    return true;
  }
  /** A draft a plugin opened was started: it is a session now (startDraft). */
  async function chatStarted(chatId, sessionId, { title } = {}) {
    const key = chatKey(chatId);
    if (!key) return false;
    chats[key] = { ...chats[key], sessionId: String(sessionId), seen: { column: 'doing', running: true, archived: false } };
    saveChats();
    return deliver(key, { event: 'started', column: 'doing', running: true, title });
  }
  /**
   * A board card of a plugin's chat as the backend sees it now (server.mjs, every time the card is pushed).
   * Compared with the last state seen: archived, a finished turn (running → idle) or another column is an event.
   * `lastAssistantText`: a function, read only for a finished turn.
   */
  async function chatSeen({ sessionId, column, running, archived = false, title, lastAssistantText, updates, error }) {
    const key = chatKey(sessionId);
    if (!key) return false;
    const c = chats[key];
    const prev = c.seen;
    const cur = { column: String(column || ''), running: !!running, archived: !!archived };
    if (prev && prev.column === cur.column && prev.running === cur.running && prev.archived === cur.archived) return false;
    chats[key] = { ...c, seen: cur };
    saveChats();
    if (!prev) return false; // first sight (e.g. a chat opened before this version): nothing changed that we know of
    const event = cur.archived !== prev.archived ? 'archived' : prev.running && !cur.running ? 'turn' : prev.column !== cur.column ? 'column' : null;
    if (!event) return false;
    return deliver(key, { event, ...cur, title, ...(event === 'turn' ? { lastAssistantText, updates, error } : {}) });
  }
  /** A plugin's chat was deleted (a discarded draft, a deleted session). */
  async function chatGone(id) {
    const key = chatKey(id);
    if (!key) return false;
    const r = await deliver(key, { event: 'deleted' });
    delete chats[key];
    saveChats();
    return r;
  }

  // ---------- registry: install, update, remove, reload ----------
  /** Registers a plugin; one with the same id is stopped and replaced (its config stays unless `fresh`). */
  async function add(l, { fresh = false } = {}) {
    const id = l?.manifest?.id;
    if (!ID_RE.test(id || '')) throw fail('invalid plugin id');
    const old = reg.get(id);
    if (old) await stop(old);
    if (fresh) { config.plugins[id] = { enabled: false, granted: [], settings: {} }; save(); }
    const p = record(l);
    reg.set(id, p);
    if (visible(p)) await start(p);
    broadcastList();
    return info(p);
  }

  /** Stops and unregisters a plugin and drops its config entry (secrets and files are the host's). */
  async function remove(id) {
    const p = reg.get(id);
    if (!p) return false;
    await stop(p);
    reg.delete(id);
    logs.delete(id);
    oauth?.forget(id);
    if (config.plugins[id]) { delete config.plugins[id]; save(); }
    broadcastList();
    return true;
  }

  async function reload(id, actor, owner = false) {
    const p = reg.get(id);
    if (!p || !visible(p)) throw fail('plugin not found', 404);
    ownerGate(p, owner);
    await stop(p);
    if (deps.reload) {
      let l;
      try { l = await deps.reload(id); } catch (err) { l = { manifest: p.manifest, error: err?.message || String(err) }; }
      if (l) {
        if (l.manifest?.id === id) p.manifest = l.manifest;
        p.def = l.definition || null;
        p.loadError = l.manifest?.id === id ? l.error || null : `reload returned plugin ${l.manifest?.id}`;
        if (l.installed !== undefined) p.installed = l.installed || null;
        if (p.source !== 'installed') p.hostPart = l.hostPart || null;
      }
    }
    log('info', id, `reloaded by ${actor || 'unknown'}`);
    if (p.loadError) remember('error', id, `could not load: ${p.loadError}`);
    await start(p);
    broadcastList();
    return info(p);
  }

  // ---------- routes ----------
  const seg = (s) => {
    let v;
    try { v = decodeURIComponent(s); } catch { throw fail('bad path'); }
    if (!v || v.length > 300 || /[\u0000-\u001f]/.test(v)) throw fail('bad path');
    return v;
  };

  /**
   * GET  /api/plugins                                     catalog
   * PUT  /api/plugins/:id                                 enable/disable, consent, settings, secrets
   * GET  /api/plugins/:id/logs                            the plugin's last log lines
   * POST /api/plugins/:id/reload                          stop, load again (host), start when enabled
   * GET  /api/plugins/:id/tabs/:tab[?v=<viewVersion>]     board view
   * POST /api/plugins/:id/tabs/:tab/actions/:action       tab action
   * GET  /api/plugins/:id/items/:item                     detail view
   * POST /api/plugins/:id/items/:item/move                { to }
   * POST /api/plugins/:id/items/:item/actions/:action     { input, approval? }
   * POST /api/plugins/:id/items/:item/chat                { text, images?, audio?, files?, go?, input? } (ADR 0046)
   * POST /api/plugins/:id/oauth/start                     → { url, redirectUri, expiresAt } (the client opens url)
   * POST /api/plugins/:id/oauth/complete                  { url }: the redirect address pasted by hand (no loopback)
   * POST /api/plugins/:id/oauth/disconnect                revoke (if the provider can) and forget the tokens
   * (GET /api/plugins/:id/oauth/callback is oauthCallback(): outside the auth gate)
   * @param {string} method
   * @param {string} path
   * @param {any} body
   * @param {{ actor?: string | null, query?: URLSearchParams | null, owner?: boolean }} [opts]  owner: the backend's user
   *   asks, not a tool or a colleague (Settings sections, ADR 0054)
   * @returns {Promise<{ status: number, body: any }>}
   */
  async function handle(method, path, body, { actor = null, query = null, owner = false } = {}) {
    try {
      const v = Number(query?.get?.('v') || 0);
      if (v && v < VIEW_VERSION) throw fail(`this app understands plugin views up to version ${v}, the backend sends ${VIEW_VERSION}: update the app`, 426);
      // Views are rendered in the client's language (plugins get `lang`; texts they do not know stay English).
      const lang = query?.get?.('lang') === 'de' ? 'de' : 'en';
      let m;
      if (path === '/api/plugins' && method === 'GET') return { status: 200, body: { plugins: [...reg.values()].filter(visible).map(info), viewVersion: VIEW_VERSION, enabled: true } };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)$/))) {
        const id = seg(m[1]);
        if (method === 'GET') { const p = reg.get(id); if (!p || !visible(p)) throw fail('plugin not found', 404); return { status: 200, body: info(p) }; }
        if (method === 'PUT') return { status: 200, body: await update(id, body, actor, owner === true) };
      }
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/logs$/)) && method === 'GET') {
        const id = seg(m[1]);
        const p = reg.get(id);
        if (!p || !visible(p)) throw fail('plugin not found', 404);
        return { status: 200, body: { logs: (logs.get(id) || []).map((e) => ({ ...e })) } };
      }
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/reload$/)) && method === 'POST') return { status: 200, body: await reload(seg(m[1]), actor, owner === true) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/sections\/([^/]+)$/)) && method === 'GET') return { status: 200, body: await sectionView(seg(m[1]), seg(m[2]), lang, owner === true) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/sections\/([^/]+)\/actions\/([^/]+)$/)) && method === 'POST') return { status: 200, body: await sectionAction(seg(m[1]), seg(m[2]), seg(m[3]), body, actor, lang, owner === true) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/checks\/([^/]+)\/([^/]+)$/)) && method === 'POST') return { status: 200, body: await runCheck(seg(m[1]), seg(m[2]), seg(m[3]), actor, owner === true) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/tabs\/([^/]+)$/)) && method === 'GET') return { status: 200, body: await board(seg(m[1]), seg(m[2]), lang) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/tabs\/([^/]+)\/actions\/([^/]+)$/)) && method === 'POST') return await tabAction(seg(m[1]), seg(m[2]), seg(m[3]), body, actor, lang);
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/items\/([^/]+)$/)) && method === 'GET') return { status: 200, body: await detail(seg(m[1]), seg(m[2]), lang) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/items\/([^/]+)\/move$/)) && method === 'POST') return { status: 200, body: await move(seg(m[1]), seg(m[2]), body?.to, lang) };
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/items\/([^/]+)\/actions\/([^/]+)$/)) && method === 'POST') return await action(seg(m[1]), seg(m[2]), seg(m[3]), body, actor, lang);
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/items\/([^/]+)\/chat$/)) && method === 'POST') return await itemChat(seg(m[1]), seg(m[2]), body, actor, lang);
      if ((m = path.match(/^\/api\/plugins\/([^/]+)\/oauth\/(start|complete|disconnect)$/)) && method === 'POST') {
        const id = seg(m[1]);
        if (m[2] === 'start') return { status: 200, body: await oauthStart(id, actor) };
        const p = oauthPlugin(id);
        if (m[2] === 'complete') {
          if (typeof body?.url !== 'string' || body.url.length > 4000) throw fail('send { url }: the address the browser ended up on');
          const r = await oauthFinish(p, parseRedirect(body.url));
          log('info', id, `connection completed by hand by ${actor || 'unknown'}`);
          return { status: 200, body: r };
        }
        await oauth.disconnect(oauthView(p));
        log('info', id, `disconnected by ${actor || 'unknown'}`);
        await oauthChanged(p);
        return { status: 200, body: { ok: true, plugin: info(p) } };
      }
      return { status: 404, body: { error: 'not found' } };
    } catch (err) {
      let status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
      // Clients treat 401/403 as "this device is not authorized" (and drop to pairing): a refusal by a
      // plugin or the approval check (capability not granted, approval invalid or expired) is a 409.
      if (status === 401 || status === 403) status = 409;
      return { status, body: { error: err.message, ...(err.extra || {}) } };
    }
  }

  return {
    handle,
    list: () => [...reg.values()].filter(visible).map(info),
    async startAll() {
      for (const id of deps.autoEnable || []) enableFromStart(id);
      for (const p of reg.values()) if (visible(p)) await start(p);
    },
    async stopAll() { for (const p of reg.values()) await stop(p); },
    /** For tests and the demo: the live entry of a plugin. */
    get: (id) => reg.get(id) || null,
    /** The catalog entry of one plugin, also a hidden one (null when unknown). */
    info: (id) => (reg.has(id) ? info(reg.get(id)) : null),
    add,
    remove,
    /** No caller in the backend today; a caller that is not the owner gets owner_only for an ownerOnly plugin. */
    reload: (id, actor, { owner = false } = {}) => reload(id, actor, owner === true),
    oauthCallback,
    chatStarted,
    chatSeen,
    chatGone,
    /** Whether a plugin opened this chat (server.mjs asks before it builds what chatSeen needs). */
    ownsChat: (id) => !!chatKey(id),
    /** The item a session is the own chat of (ADR 0046): { plugin, pluginName, item }, else null. */
    itemChatOf: (id) => {
      const c = chats[chatKey(id)];
      return c?.item != null ? { plugin: c.plugin, pluginName: reg.get(c.plugin)?.manifest.name || c.plugin, item: c.item } : null;
    },
    /** A line in the plugin's log (and the host's): install, update, remove. */
    log,
  };
}
