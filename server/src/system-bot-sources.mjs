// Ace's data sources (ADR 0035): which MCP servers of the served profile his own Hermes profile may use, and
// only ever their read tools. Least privilege:
//
//   - `agentbox-ui` (the board tools, ADR 0031) is always on (src/mcp-register.mjs puts it back).
//   - Every other MCP server is off (`enabled: false`) unless the user granted it in Settings → Ace → Datenquellen.
//   - A grant is read-only and nothing else: `tools.include` with the read tools the user confirmed, plus Hermes'
//     trust tier for the server (`trust: full | untrusted`). The include list is the boundary whatever the tier.
//     The tier is the user's choice when they made one in Settings (`trust` in the bot state, kept across
//     regrants, overrides, "Empfohlen" and switching off and on), else `full` ("Automatisch"). Under `untrusted`
//     Hermes asks before every call, and the backend declines every approval in Ace's sessions. A grant from
//     before keeps the tier it has until the user clicks (a choice, "Freigeben" again, "Empfohlen").
//   - Grants live in <bot home>/agentbox-ui-bot.json (`grants`). On every backend start (reduceBotMcp) the bot's
//     config.yaml is reduced to them: a server that is on without a grant is switched off, an include list is cut
//     down to the granted tools. Nothing is ever switched on here; only a grant in Settings does that.
//
// Which tools are read tools (classifyTool): never one that hands out secrets; then the MCP annotations
// (destructiveHint, readOnlyHint), else a conservative name rule. Tool lists come from Hermes' own schema cache of the served profile
// (<home>/cache/mcp_schema_cache.json, written when a server's tools were listed) or, on an explicit click, from
// the library's connection test (src/library/probe.mjs), which keeps the annotations.

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { SERVER_NAME as BOARD_SERVER } from './mcp-register.mjs';
import { parseHermesYaml, parseHermesDoc } from './library/fsutil.mjs';

export const STATE_FILE = 'agentbox-ui-bot.json';
const CACHE_FILE = path.join('cache', 'mcp_schema_cache.json');

// ---------- classification ----------

// Verbs that change something. A tool name with one of them as a word is never a read tool by name alone.
const WRITE = new Set(('create update delete remove set send write post put patch add insert drop archive unarchive merge move publish '
  + 'unpublish trash untrash label unlabel mark unmark apply cancel kill restore trigger start stop pause resume invite upload reply '
  + 'forward enroll assign unassign close reopen snooze link unlink transfer install uninstall revoke destroy upsert save certify '
  + 'uncertify share unshare respond subscribe unsubscribe toggle enable disable grant approve reject rename duplicate discard '
  + 'complete schedule submit sync import commit push deploy rollback reset clear purge edit modify change replace answer wrap '
  + 'bulk configure register unregister refund charge pay capture').split(' '));
// Words that run code or arbitrary queries: only with a read-only annotation or a read-only server.
const EXEC = new Set('execute exec run eval sql shell command script code bash python cmd'.split(' '));
// Words of tools that hand out secrets: never granted, whatever the annotation says (Ace's guardrails: no secrets).
const SECRET = new Set('secret secrets credential credentials password passwords passwd token tokens apikey vault keychain'.split(' '));
// Words of read tools (the first or any word: `get_issue`, `users_search`, `payments_api_read`).
const READ = new Set('get list search read query describe find fetch show view count lookup inspect'.split(' '));

/** The words of a tool name, without a proxy prefix (`Server-Name__tool_name` → tool, name). */
export function nameWords(name) {
  const bare = String(name || '').split('__').pop();
  return bare.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Whether a server, or the proxy scope in front of a tool (`Db-Production-Read__…`), declares itself
 * read-only by its name: a word "read" / "readonly" and no word "write".
 */
export function declaresReadOnly(label) {
  const words = String(label || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.includes('write') || words.includes('rw')) return false;
  return words.includes('readonly') || words.includes('read') || words.join(' ').includes('read only');
}

const hint = (a, camel, snake) => (a && typeof a === 'object' ? (a[camel] ?? a[snake]) : undefined);

/**
 * One tool: read (may be granted) or not, and why.
 * @param {{ name: string, annotations?: object }} tool
 * @param {{ server?: string }} [o]
 * @returns {{ name: string, read: boolean, reason: string }}
 */
export function classifyTool(tool, { server = '' } = {}) {
  const name = String(tool?.name || '');
  const a = tool?.annotations;
  const ro = hint(a, 'readOnlyHint', 'read_only_hint');
  const destructive = hint(a, 'destructiveHint', 'destructive_hint');
  const words = nameWords(name);
  const scope = name.includes('__') ? name.split('__').slice(0, -1).join('__') : '';
  const declared = declaresReadOnly(scope) || (!scope && declaresReadOnly(server));
  if (destructive === true) return { name, read: false, reason: 'destructive' };
  if (words.some((w) => SECRET.has(w)) || /api[-_]?key/i.test(name)) return { name, read: false, reason: 'handles secrets' };
  if (ro === true) return { name, read: true, reason: 'annotated read-only' };
  if (words.some((w) => WRITE.has(w))) return { name, read: false, reason: 'name suggests a write' };
  if (declared) return { name, read: true, reason: 'read-only server' };
  if (ro === false) return { name, read: false, reason: 'server marks it as not read-only' };
  if (words.some((w) => EXEC.has(w))) return { name, read: false, reason: 'runs code or queries; only with a read-only annotation' };
  if (words.some((w) => READ.has(w))) return { name, read: true, reason: 'read tool by name' };
  return { name, read: false, reason: 'not recognisably read-only' };
}

/**
 * A tool with the user's overrides (0.12.0, ADR 0037): `allow` grants a tool the rule left out ("trotzdem
 * erlauben (lesend)"), `deny` keeps a read tool out, `readOnlyServer` ("Server ist read-only konfiguriert")
 * grants every tool of the server but destructive ones. Tools that handle secrets stay out whatever the override.
 * @returns {{ name: string, read: boolean, reason: string, override: 'allow'|'deny'|'server'|null, annotated: boolean }}
 */
export function effectiveTool(tool, { server = '', overrides = {} } = {}) {
  const c = classifyTool(tool, { server });
  const annotated = hint(tool?.annotations, 'readOnlyHint', 'read_only_hint') === true;
  const allow = new Set(overrides.allow || []);
  const deny = new Set(overrides.deny || []);
  if (c.reason === 'handles secrets') return { ...c, override: null, annotated };
  if (deny.has(c.name)) return { ...c, read: false, override: 'deny', annotated };
  // Destructive tools can be excluded but never allowed (0.12.0: conservative, like secrets).
  if (allow.has(c.name) && c.reason !== 'destructive') return { ...c, read: true, override: c.read ? null : 'allow', annotated };
  if (overrides.readOnlyServer && !c.read && c.reason !== 'destructive') return { ...c, read: true, override: 'server', annotated };
  return { ...c, override: null, annotated };
}

/** The read tools of a tool list (names, sorted), with the user's overrides when given. */
export const readTools = (tools, o = {}) => tools.map((t) => effectiveTool(t, o)).filter((c) => c.read).map((c) => c.name).sort();

const overridesOf = (state, name) => {
  const o = state.overrides && typeof state.overrides === 'object' ? state.overrides[name] : null;
  return o && typeof o === 'object' ? { allow: (o.allow || []).map(String), deny: (o.deny || []).map(String), readOnlyServer: !!o.readOnlyServer } : { allow: [], deny: [], readOnlyServer: false };
};

/**
 * The tier of a grant from before 0.12.0, which stored none (reduceBotMcp only): `untrusted` when every granted
 * tool is annotated `readOnlyHint: true`, else `full`, as those grants have always been given. Kept so that no
 * existing grant changes by itself; new grants are `full` unless the user chose otherwise. (That rule assumed
 * Hermes lets annotated read-only tools pass on an `untrusted` server; Hermes 1.0.8's trust gate does not, so
 * such a grant is refused until the user switches it in Settings.)
 */
export const legacyTier = (granted, known = []) => {
  const ro = new Set(known.filter((t) => hint(t.annotations, 'readOnlyHint', 'read_only_hint') === true).map((t) => t.name));
  return granted.every((t) => ro.has(t)) ? 'untrusted' : 'full';
};

/** The tier of a grant when the user made no choice ("Automatisch"). */
export const AUTO_TRUST = 'full';

/** The trust tiers a user can choose for a data source (Settings → Ace → Datenquellen). */
export const TRUST_LEVELS = Object.freeze(['full', 'untrusted']);

/** The user's trust choice of a server ('full' | 'untrusted'), null when they made none. */
export const trustChoiceOf = (state, name) => {
  const t = state.trust && typeof state.trust === 'object' ? state.trust[name] : null;
  const level = t && typeof t === 'object' ? t.level : t;
  return TRUST_LEVELS.includes(level) ? level : null;
};

// ---------- state ----------

/**
 * <bot home>/agentbox-ui-bot.json: { grants: { [server]: { tools: string[], at, trust } },
 * overrides: { [server]: … }, trust: { [server]: { level: 'full'|'untrusted', at } }, migration?, … }.
 * `grants[n].trust` is the tier written to the profile; `trust[n]` the user's choice.
 */
export function readState(home) {
  try { const s = JSON.parse(fs.readFileSync(path.join(home, STATE_FILE), 'utf8')); return s && typeof s === 'object' ? s : {}; } catch { return {}; }
}
export function writeState(home, state) {
  const file = path.join(home, STATE_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const grantsOf = (state) => (state.grants && typeof state.grants === 'object' ? state.grants : {});

// ---------- config ----------

function readDoc(file) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const doc = parseHermesDoc(text, { keepSourceTokens: true });
  if (doc.errors.length) throw new Error(`${file} does not parse: ${doc.errors[0].message}`);
  if (!YAML.isMap(doc.contents)) doc.contents = doc.createNode({});
  return doc;
}
function writeDoc(file, doc) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, doc.toString({ lineWidth: 0 }));
  fs.renameSync(tmp, file);
}
const plain = (n) => (n && typeof n.toJSON === 'function' ? n.toJSON() : n);
const isOn = (c) => !(c && typeof c === 'object' && (c.enabled === false || String(c.enabled).toLowerCase() === 'false' || c.disabled === true));
const servers = (file) => { try { return parseHermesYaml(fs.readFileSync(file, 'utf8'))?.mcp_servers || {}; } catch { return {}; } };

/** Tools Hermes listed for each server of a home (its schema cache): { [server]: { tools, at } }. */
export function cachedTools(home) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(path.join(home, CACHE_FILE), 'utf8')); } catch { return {}; }
  const out = {};
  for (const [name, e] of Object.entries(data && typeof data === 'object' ? data : {})) {
    if (!e || !Array.isArray(e.tools)) continue;
    out[name] = {
      tools: e.tools.filter((t) => t && t.name).map((t) => ({ name: String(t.name), description: String(t.description || '').split('\n')[0].slice(0, 200), annotations: t.annotations && typeof t.annotations === 'object' ? t.annotations : undefined })),
      at: Number(e.written_at) ? new Date(Number(e.written_at) * (Number(e.written_at) < 1e12 ? 1000 : 1)).toISOString() : null,
    };
  }
  return out;
}

// ---------- OAuth logins ----------

// Hermes keeps an MCP server's OAuth login per profile in <home>/mcp-tokens/<name>.json (+ .client.json,
// .meta.json, .cimd-off; tools/mcp_oauth.py). Ace's profile has none of its own, so a granted OAuth server
// (Gmail, Slack, …) failed with "not signed in". Ace uses the user's login instead: his files are symlinks to the
// served profile's. Hermes writes tokens through symlinks (atomic_replace resolves them) and takes its refresh
// lock (<name>.json.refresh.lock) through one too, so both profiles share one refresh token without burning it.
const TOKEN_DIR = 'mcp-tokens';
const TOKEN_FILES = ['.json', '.client.json', '.meta.json', '.cimd-off', '.json.refresh.lock'];
const isOAuth = (c) => String(c?.auth || '').trim().toLowerCase() === 'oauth';

/** Hermes' file name for a server (`_safe_filename`). */
export const tokenName = (name) => String(name).replace(/[^\p{L}\p{N}_-]/gu, '_').replace(/^_+|_+$/g, '').slice(0, 128) || 'default';

/** Whether a profile is signed in to an OAuth server (its token file exists). */
export const signedIn = (home, name) => fs.existsSync(path.join(home, TOKEN_DIR, `${tokenName(name)}.json`));

/**
 * Links the user's OAuth logins into Ace's profile for every granted OAuth server, and takes the links away from
 * servers that are no longer granted. Idempotent; returns what changed, for the log: [{ server, change }].
 */
export function shareLogins(botHome, servedHome) {
  const grants = grantsOf(readState(botHome));
  const from = path.join(servedHome, TOKEN_DIR);
  const to = path.join(botHome, TOKEN_DIR);
  const changes = [];
  for (const [name, c] of Object.entries(servers(path.join(botHome, 'config.yaml')))) {
    if (name === BOARD_SERVER || !isOAuth(c)) continue;
    const share = !!grants[name] && isOn(c) && signedIn(servedHome, name);
    let linked = 0;
    let unlinked = 0;
    for (const suffix of TOKEN_FILES) {
      const src = path.join(from, tokenName(name) + suffix);
      const dst = path.join(to, tokenName(name) + suffix);
      const current = linkTarget(dst);
      if (share && suffix.endsWith('.lock') && !fs.existsSync(src)) fs.writeFileSync(src, '', { mode: 0o600 });
      if (share && fs.existsSync(src)) {
        if (current === src) continue;
        fs.mkdirSync(to, { recursive: true, mode: 0o700 });
        fs.rmSync(dst, { force: true });
        fs.symlinkSync(src, dst);
        linked++;
      } else if (current !== undefined && (current !== null || share)) {
        // Not shared: only our links go. Shared, but the user's profile lacks this file: Ace's own copy goes too.
        fs.rmSync(dst, { force: true });
        unlinked++;
      }
    }
    if (linked) changes.push({ server: name, change: 'uses your login' });
    else if (unlinked && !share) changes.push({ server: name, change: 'login link removed' });
  }
  return changes;
}

/** A symlink's target, null for a plain file, undefined when there is nothing. */
function linkTarget(file) {
  try { return fs.lstatSync(file).isSymbolicLink() ? fs.readlinkSync(file) : null; } catch { return undefined; }
}

/**
 * Settings → Ace → Datenquellen: every MCP server of the served profile (but the board's own), with its level in
 * the bot's profile ('off' | 'read'), the granted tools, and — when its tool list is known — every tool
 * classified. `probed` adds tool lists from a connection test ({ [server]: { tools, at } }).
 */
export function listDataSources({ servedHome, botHome, probed = {} }) {
  const served = servers(path.join(servedHome, 'config.yaml'));
  const bot = fs.existsSync(path.join(botHome, 'config.yaml')) ? servers(path.join(botHome, 'config.yaml')) : {};
  const grants = grantsOf(readState(botHome));
  const cache = cachedTools(servedHome);
  const out = [];
  const state = readState(botHome);
  for (const [name, c] of Object.entries(served)) {
    if (name === BOARD_SERVER || !c || typeof c !== 'object') continue;
    const known = probed[name] || cache[name] || null;
    const overrides = overridesOf(state, name);
    const g = grants[name];
    const inBot = bot[name];
    const level = g && inBot && isOn(inBot) ? 'read' : 'off';
    out.push({
      name,
      transport: c.url ? (c.transport === 'sse' ? 'sse' : 'http') : 'stdio',
      enabledForUser: isOn(c),
      // OAuth servers: is your profile signed in? Ace uses that login (shareLogins).
      login: isOAuth(c) ? (signedIn(servedHome, name) ? 'signed-in' : 'signed-out') : null,
      level,
      granted: level === 'read' ? (plain(inBot?.tools)?.include || []).map(String).sort() : [],
      // Hermes' trust tier of the grant as it is in the bot's profile, and the user's choice (null: none,
      // "Automatisch"; a grant from before keeps its tier until the user clicks).
      trust: level === 'read' ? (inBot.trust === 'full' ? 'full' : 'untrusted') : null,
      trustChoice: trustChoiceOf(state, name),
      tools: known ? known.tools.map((t) => ({ ...effectiveTool(t, { server: name, overrides }), description: t.description || '' })) : null,
      overrides,
      toolsAt: known?.at || null,
      toolsFrom: probed[name] ? 'probe' : cache[name] ? 'cache' : null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Grants a server read-only (`level: 'read'` with the confirmed `tools`) or takes it away (`'off'`). The entry is
 * copied fresh from the served profile (its current command, env, url), with `tools.include` = the confirmed
 * tools that are read tools (anything else is refused) and the trust tier: the user's choice, else `full`.
 * `keepTier` (a regrant the user did not confirm, setOverrides): without a choice the grant keeps the tier it has.
 * Returns what was written.
 * @param {{ botHome: string, servedHome: string, name: string, level: 'off'|'read', tools?: string[], known?: { tools: object[] }, keepTier?: boolean }} o
 */
export function setDataSource({ botHome, servedHome, name, level, tools = [], known = null, keepTier = false, now = Date.now() }) {
  if (name === BOARD_SERVER) throw Object.assign(new Error('the board tools are always on'), { status: 400 });
  const file = path.join(botHome, 'config.yaml');
  const servedCfg = servers(path.join(servedHome, 'config.yaml'))[name];
  const doc = readDoc(file);
  const state = readState(botHome);
  const grants = { ...grantsOf(state) };
  const decided = [...new Set([...(state.decided || []), name])];
  if (level === 'off') {
    if (doc.getIn(['mcp_servers', name]) !== undefined) doc.setIn(['mcp_servers', name, 'enabled'], false);
    delete grants[name];
    writeDoc(file, doc);
    writeState(botHome, { ...state, grants, decided });
    shareLogins(botHome, servedHome);
    return { name, level: 'off', tools: [] };
  }
  if (level !== 'read') throw Object.assign(new Error('level must be off or read'), { status: 400 });
  if (!servedCfg || typeof servedCfg !== 'object') throw Object.assign(new Error(`${name} is not an MCP server of the served profile`), { status: 404 });
  const list = known?.tools || cachedTools(servedHome)[name]?.tools;
  if (!list?.length) throw Object.assign(new Error(`the tools of ${name} are not known yet: load them first`), { status: 409 });
  const allowed = new Set(readTools(list, { server: name, overrides: overridesOf(state, name) }));
  const want = [...new Set((Array.isArray(tools) ? tools : []).map(String))];
  const refused = want.filter((t) => !allowed.has(t));
  if (refused.length) throw Object.assign(new Error(`not read tools: ${refused.join(', ')}`), { status: 400 });
  if (!want.length) throw Object.assign(new Error('no tools confirmed'), { status: 400 });
  // The served profile's own filter still applies: never more than the user's profile has.
  const own = servedCfg.tools && typeof servedCfg.tools === 'object' ? servedCfg.tools : {};
  const inc = Array.isArray(own.include) ? new Set(own.include.map(String)) : null;
  const exc = new Set(Array.isArray(own.exclude) ? own.exclude.map(String) : []);
  const final = want.filter((t) => (!inc || inc.has(t)) && !exc.has(t)).sort();
  if (!final.length) throw Object.assign(new Error(`your profile's own tool filter for ${name} leaves none of these tools`), { status: 400 });
  const { enabled: _e, disabled: _d, tools: _t, trust: _tr, ...rest } = servedCfg;
  if (!YAML.isMap(doc.get('mcp_servers', true))) doc.set('mcp_servers', doc.createNode({}));
  const before = keepTier ? grants[name]?.trust || plain(doc.getIn(['mcp_servers', name, 'trust'])) : null;
  const trust = trustChoiceOf(state, name) || (TRUST_LEVELS.includes(before) ? before : AUTO_TRUST);
  doc.setIn(['mcp_servers', name], doc.createNode({ ...rest, tools: { include: final }, trust }));
  grants[name] = { tools: final, at: new Date(now).toISOString(), trust };
  writeDoc(file, doc);
  writeState(botHome, { ...state, grants, decided });
  shareLogins(botHome, servedHome);
  return { name, level: 'read', tools: final, trust };
}

/**
 * The user's overrides of one server (Settings → Datenquellen): `allow` / `deny` per tool, `readOnlyServer` for
 * the whole server. A granted server is granted again with them: denied tools leave it, allowed ones join it.
 */
export function setOverrides({ botHome, servedHome, name, allow = [], deny = [], readOnlyServer = false, known = null, now = Date.now() }) {
  if (name === BOARD_SERVER) throw Object.assign(new Error('the board tools are always on'), { status: 400 });
  const clean = (l) => [...new Set((Array.isArray(l) ? l : []).map(String).filter((x) => /^[\w.:@/-]{1,200}$/.test(x)))].sort();
  const state = readState(botHome);
  const prev = overridesOf(state, name);
  const next = { allow: clean(allow), deny: clean(deny).filter((x) => !clean(allow).includes(x)), readOnlyServer: !!readOnlyServer, at: new Date(now).toISOString() };
  writeState(botHome, { ...state, overrides: { ...(state.overrides || {}), [name]: next } });
  const g = grantsOf(state)[name];
  if (!g) return { name, overrides: next, regranted: false };
  const list = known?.tools || cachedTools(servedHome)[name]?.tools || [];
  const read = new Set(readTools(list, { server: name, overrides: next }));
  const added = next.allow.filter((t) => !prev.allow.includes(t));
  const tools = [...new Set([...g.tools.filter((t) => read.has(t)), ...added.filter((t) => read.has(t)), ...(next.readOnlyServer && !prev.readOnlyServer ? [...read] : [])])];
  if (!tools.length) { setDataSource({ botHome, servedHome, name, level: 'off', now }); return { name, overrides: next, regranted: true, level: 'off' }; }
  // Not a confirmation of the grant: without a choice it keeps its tier (an old `untrusted` one stays).
  setDataSource({ botHome, servedHome, name, level: 'read', tools, known, keepTier: true, now });
  return { name, overrides: next, regranted: true, level: 'read', tools };
}

/**
 * The user's trust tier for one data source (Settings → Ace → Datenquellen): `full` (Hermes runs the granted read
 * tools without asking), `untrusted` (Hermes asks; in Ace's sessions that means refused) or null (no choice:
 * "Automatisch", `full`). A click here is the user's word, so an old grant gets the tier chosen too. Kept in the bot state, so it outlives regrants and switching off and on; a granted server gets
 * it in its profile entry at once. Changes nothing else: the include list stays, an ungranted server stays off.
 * Only Settings calls this; Ace's tokens and his Hermes administration do not reach it.
 */
export function setTrust({ botHome, servedHome, name, trust, now = Date.now() }) {
  if (name === BOARD_SERVER) throw Object.assign(new Error('the board tools are always on'), { status: 400 });
  if (trust !== null && !TRUST_LEVELS.includes(trust)) throw Object.assign(new Error(`trust must be ${TRUST_LEVELS.join(', ')} or null`), { status: 400 });
  const servedCfg = servers(path.join(servedHome, 'config.yaml'))[name];
  if (!servedCfg || typeof servedCfg !== 'object') throw Object.assign(new Error(`${name} is not an MCP server of the served profile`), { status: 404 });
  const state = readState(botHome);
  const choices = { ...(state.trust && typeof state.trust === 'object' ? state.trust : {}) };
  if (trust === null) delete choices[name];
  else choices[name] = { level: trust, at: new Date(now).toISOString() };
  const grants = { ...grantsOf(state) };
  const g = grants[name];
  const file = path.join(botHome, 'config.yaml');
  const doc = fs.existsSync(file) ? readDoc(file) : null;
  const entry = doc ? plain(doc.getIn(['mcp_servers', name])) : null;
  let effective = null;
  if (g && entry && typeof entry === 'object' && isOn(entry)) {
    effective = trust || AUTO_TRUST;
    grants[name] = { ...g, trust: effective };
    if (entry.trust !== effective) { doc.setIn(['mcp_servers', name, 'trust'], effective); writeDoc(file, doc); }
  }
  writeState(botHome, { ...state, grants, trust: choices });
  return { name, choice: trust, trust: effective, applied: effective !== null };
}

/**
 * "Empfohlen": every server whose tools are known and that is on in the user's profile, granted with all its
 * read tools (after the overrides), at the user's trust choice, else `full` (the click confirms the grants). `apply: false` only counts. Returns { servers: [{ name, read, total }], read, total }.
 */
export function recommended({ botHome, servedHome, probed = {}, apply = false, now = Date.now() }) {
  const out = [];
  for (const s of listDataSources({ servedHome, botHome, probed })) {
    if (!s.tools || !s.enabledForUser) continue;
    const read = s.tools.filter((t) => t.read).map((t) => t.name);
    if (!read.length) continue;
    out.push({ name: s.name, read: read.length, total: s.tools.length });
    if (apply) setDataSource({ botHome, servedHome, name: s.name, level: 'read', tools: read, known: probed[s.name] || null, now });
  }
  return { servers: out, read: out.reduce((n, x) => n + x.read, 0), total: out.reduce((n, x) => n + x.total, 0) };
}

/**
 * A profile made by this version starts with the recommended sources (state `startWith`): each server is granted once,
 * as soon as its tools are known, which can be after the profile was created. A server the user has decided about
 * (state `decided`, written by every grant and every "off") is never touched again. Returns the names granted now.
 */
export function grantRecommendedOnce({ botHome, servedHome, probed = {}, now = Date.now() }) {
  const state = readState(botHome);
  if (!state.startWithRecommended) return [];
  const names = recommended({ botHome, servedHome, probed }).servers.map((s) => s.name).filter((n) => !(state.decided || []).includes(n));
  const sources = listDataSources({ servedHome, botHome, probed });
  return names.filter((name) => {
    const tools = sources.find((s) => s.name === name).tools.filter((t) => t.read).map((t) => t.name);
    // A server whose own tool filter leaves none of them stays off; the others go on.
    try { setDataSource({ botHome, servedHome, name, level: 'read', tools, known: probed[name] || null, now }); return true; } catch { return false; }
  });
}

/**
 * Reduces the MCP servers of the bot's config.yaml to its grants (on every backend start; idempotent):
 *   - the board tools stay as they are;
 *   - a server that is on but not granted → `enabled: false`;
 *   - a granted server: `tools.include` cut down to the granted tools (empty → off), its trust tier = the
 *     user's choice, else the grant's.
 * Never switches anything on. Returns what changed, for the log: [{ server, change }].
 */
export function reduceBotMcp(botHome, servedHome = null) {
  const file = path.join(botHome, 'config.yaml');
  if (!fs.existsSync(file)) return [];
  const doc = readDoc(file);
  const state = readState(botHome);
  const grants = grantsOf(state);
  const map = doc.get('mcp_servers', true);
  if (!YAML.isMap(map)) return [];
  const changes = [];
  for (const pair of map.items) {
    const name = String(plain(pair.key));
    if (name === BOARD_SERVER) continue;
    const c = plain(pair.value) || {};
    if (!isOn(c)) continue;
    const g = grants[name];
    const include = Array.isArray(c.tools?.include) ? c.tools.include.map(String) : null;
    const keep = g && include ? include.filter((t) => g.tools.includes(t)) : [];
    if (!g || !keep.length) {
      doc.setIn(['mcp_servers', name, 'enabled'], false);
      changes.push({ server: name, change: g ? 'off (no granted tool left)' : 'off (not granted)' });
      continue;
    }
    if (keep.length !== include.length) {
      doc.setIn(['mcp_servers', name, 'tools', 'include'], doc.createNode(keep));
      changes.push({ server: name, change: `tools cut to ${keep.length} granted (removed ${include.filter((t) => !keep.includes(t)).join(', ')})` });
    }
    // Grants from before 0.12.0 have no tier: the rule they have always had (legacyTier), never a migration.
    const tier = trustChoiceOf(state, name) || g.trust || (servedHome ? legacyTier(keep, cachedTools(servedHome)[name]?.tools || []) : 'untrusted');
    const want = tier === 'full' ? 'full' : 'untrusted';
    if (c.trust !== want) {
      doc.setIn(['mcp_servers', name, 'trust'], want);
      changes.push({ server: name, change: `trust: ${want}` });
    }
  }
  if (changes.length) writeDoc(file, doc);
  return servedHome ? [...changes, ...shareLogins(botHome, servedHome)] : changes;
}

/** The granted data sources for Ace's prompt: [{ name, tools, signedOut? }] of servers that are on with a grant. */
export function grantedSources(botHome) {
  const grants = grantsOf(readState(botHome));
  const bot = servers(path.join(botHome, 'config.yaml'));
  return Object.entries(grants).filter(([n]) => bot[n] && isOn(bot[n])).map(([name, g]) => ({
    name,
    tools: (plain(bot[name].tools)?.include || g.tools).map(String),
    ...(isOAuth(bot[name]) && !signedIn(botHome, name) ? { signedOut: true } : {}),
  })).sort((a, b) => a.name.localeCompare(b.name));
}
