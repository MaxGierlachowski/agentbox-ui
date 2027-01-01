// The vault, through Proton's official CLI pass-cli (ADR 0058), called as a separate program (GPL-3; nothing of it
// is copied here). Verified against the --help texts and the source of 2.8.2; the fake in test/fixtures behaves alike.
//
// Session:   PROTON_PASS_SESSION_DIR=<data>/session (the CLI keeps <dir>/.session/, 0700: session.json and its
//            database, encrypted with local.key, PROTON_PASS_KEY_PROVIDER=fs, no keyring in a headless service).
//            The token is handed over in the environment of `login` only, never in argv, never to another command.
// Re-login:  a token session lasts about two hours. When the CLI says the session is gone (it wipes it itself), the
//            next call logs in again once and repeats; parallel calls wait for the same login (one at a time).
// Reasons:   agent tokens need PROTON_PASS_AGENT_REASON (≤ 300 characters) for every audited command; Proton logs it
//            for the owner. Every call here carries one: the agent's own, or what Agentbox does for it.
// Errors:    the CLI's stderr can quote input (a template, a title, a reference). It is never passed on as is:
//            callers get a fixed text per kind of error; the log gets the first line with every value this call
//            handled replaced, without ANSI colours, cut to 300 characters.
// argv:      `item update` has no way to take a value except `--field name=value` (checked in the 2.8.2 source:
//            no stdin, file or template for update). A changed password therefore stands in that process's
//            command line for the moment it runs (/proc/<pid>/cmdline). New logins never do: a given password goes
//            through the template on stdin, a generated one is made by pass-cli itself.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

export class VaultError extends Error {
  constructor(code, message, status = 409) { super(message); this.code = code; this.status = status; }
}

const TEXTS = {
  no_token: 'No access token: the owner connects Proton Pass in Settings → Plugins → Proton Pass.',
  no_cli: 'pass-cli is not set up: the owner presses Set up in Settings → Plugins → Proton Pass.',
  bad_token: 'The access token is not valid (it looks incomplete). Paste the whole token (pst_…::…) again.',
  revoked: 'The access token is invalid, expired or was deleted in Proton Pass. Create a new one and enter it in the settings.',
  login_failed: 'Signing in to Proton Pass failed for an unknown reason. See the plugin\'s log (Settings → Plugins → Proton Pass → Logs and errors), then press Check again.',
  offline: 'Proton Pass cannot be reached from the box right now (offline?). Try again later.',
  read_only: 'This vault is read only for the token (role viewer). The owner gives the token the role Editor for it (see the plugin settings).',
  reason: 'Proton needs a reason for this (agent token).',
  not_found: 'No such item (it may have been moved or deleted). Search again.',
  no_vault: 'No such vault for this token.',
  expired: 'The vault session ended and could not be renewed.',
  failed: 'pass-cli failed.',
};
/** Items per vault whose usernames and websites an agent token looks up (one `item view` each). */
export const DETAIL_LIMIT = 300;
const fail = (code, status = 409, extra = '') => new VaultError(code, `${TEXTS[code]}${extra ? ` ${extra}` : ''}`, status);

export function classify(stderr) {
  const s = String(stderr || '');
  if (/session has been invalidated|logged out automatically|requires an authenticated client|there is no session/i.test(s)) return 'expired';
  if (/invalid, expired or has been deleted|Invalid or expired personal access token/i.test(s)) return 'revoked';
  if (/must have exactly 64 characters|Failed to parse personal access token|decode personal access token/i.test(s)) return 'bad_token';
  if (/no servers available|failed to send request|error sending request|dns error|connection refused|timed out|network is unreachable/i.test(s)) return 'offline';
  if (/Cannot (create new item|update item) due to permissions|Cannot create an item with an item share/i.test(s)) return 'read_only';
  if (/PROTON_PASS_AGENT_REASON/.test(s)) return 'reason';
  if (/No item found|Item not found|item does not exist/i.test(s)) return 'not_found';
  if (/Error finding vault|vault not found|No vault/i.test(s)) return 'no_vault';
  return 'failed';
}

/** The first line of a CLI error, values scrubbed (for the log only). */
export function scrub(text, values = []) {
  let s = String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
  for (const v of values.filter((x) => typeof x === 'string' && x.length >= 3).sort((a, b) => b.length - a.length)) s = s.split(v).join('[redacted]');
  s = s.replace(/pst_[A-Za-z0-9_-]{8,}(::[A-Za-z0-9_-]+)?/g, '[token]');
  const lines = s.split('\n').map((l) => l.trim()).filter((l) => l && !/^Caused by:?$/.test(l));
  return lines.slice(0, 4).join(' | ').slice(0, 300);
}

/** A reason for Proton: one line, at most 300 characters (the CLI's limit). */
export function cleanReason(r) {
  const s = String(r || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, 300);
}

/** A random password made here (crypto.randomInt), for a password change. */
export function generatePassword({ length = 24, symbols = true } = {}) {
  const lower = 'abcdefghijkmnopqrstuvwxyz', upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits = '23456789', sym = '!#$%&*+-=?@^_';
  const sets = [lower, upper, digits, ...(symbols ? [sym] : [])];
  const all = sets.join('');
  const n = Math.max(12, Math.min(64, Number(length) || 24));
  const out = sets.map((set) => set[crypto.randomInt(set.length)]);
  while (out.length < n) out.push(all[crypto.randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

const ROLE = (r) => {
  if (typeof r === 'string') return r.toLowerCase();
  if (r && typeof r === 'object' && r.Custom) return 'custom';
  return 'viewer';
};
export const canWrite = (role) => ['editor', 'manager', 'owner', 'admin'].includes(role);

/** What the agents may see of a login: never a secret. */
function meta(item) {
  const login = item?.content?.content?.Login || {};
  return {
    id: `${item.share_id}/${item.id}`,
    title: String(item?.content?.title || ''),
    username: login.username || undefined,
    email: login.email || undefined,
    urls: Array.isArray(login.urls) ? login.urls.map(String) : [],
    hasTotp: !!login.totp_uri || (item?.content?.extra_fields || []).some((f) => f?.content && 'Totp' in f.content),
    shareId: item.share_id,
  };
}

export class Vault {
  /**
   * @param {object} o
   * @param {string} o.dataDir
   * @param {() => string|null} o.bin    pass-cli's path (null: not set up)
   * @param {() => string} o.token
   */
  constructor({ dataDir, bin, token, log = { info() {}, warn() {} }, now = Date.now, timeoutMs = 60_000, envExtra = {}, detailLimit = DETAIL_LIMIT }) {
    Object.assign(this, { dataDir, bin, token, log, now, timeoutMs, envExtra, detailLimit });
    this.sessionDir = path.join(dataDir, 'session');
    this.home = path.join(dataDir, 'home');
    this.loggedIn = false;
    this.loginAt = 0;
    this.agent = false;
    this.login$ = null;
    this.meta = new Map(); // "share/item" -> { modify, meta }
  }

  env(extra = {}) {
    const e = {
      PATH: process.env.PATH || '/usr/bin:/bin', HOME: this.home, LANG: 'C.UTF-8',
      XDG_CONFIG_HOME: path.join(this.home, '.config'), XDG_DATA_HOME: path.join(this.home, '.local', 'share'), XDG_CACHE_HOME: path.join(this.home, '.cache'),
      PROTON_PASS_SESSION_DIR: this.sessionDir, PROTON_PASS_KEY_PROVIDER: 'fs',
      PROTON_PASS_NO_UPDATE_CHECK: '1', PROTON_PASS_DISABLE_TELEMETRY: '1',
      ...this.envExtra, ...extra,
    };
    for (const k of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy']) if (process.env[k]) e[k] = process.env[k];
    return e;
  }

  /** Runs pass-cli once. Never throws with stderr in the message. */
  exec(args, { input = null, reason = '', env = {}, secrets = [] } = {}) {
    const bin = this.bin();
    if (!bin) return Promise.reject(fail('no_cli'));
    fs.mkdirSync(this.sessionDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.home, { recursive: true, mode: 0o700 });
    const r = cleanReason(reason);
    return new Promise((resolve) => {
      const child = spawn(bin, args, { env: this.env({ ...(r ? { PROTON_PASS_AGENT_REASON: r } : {}), ...env }), stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const t = setTimeout(() => { child.kill('SIGKILL'); err += '\ntimed out'; }, this.timeoutMs);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => { clearTimeout(t); resolve({ code: 127, out: '', err: `cannot start pass-cli: ${e.code || e.message}` }); });
      child.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? 1, out, err, secrets }); });
      child.stdin.on('error', () => {});
      child.stdin.end(input ?? '');
    });
  }

  /** One login at a time; parallel callers share it. */
  async ensureLogin() {
    if (this.loggedIn && this.now() - this.loginAt < 115 * 60_000) return;
    if (this.login$) return this.login$;
    this.login$ = (async () => {
      const token = this.token();
      if (!token) throw fail('no_token');
      // An old session (expired, or of another process) goes first, locally.
      if (this.loggedIn || fs.existsSync(path.join(this.sessionDir, '.session'))) await this.exec(['logout', '--force']);
      const r = await this.exec(['login'], { env: { PROTON_PASS_PERSONAL_ACCESS_TOKEN: token }, secrets: [token] });
      if (r.code !== 0) {
        const code = classify(r.err);
        this.log.warn(`login failed (${code}): ${scrub(r.err, [token])}`);
        this.loggedIn = false;
        // Only a refusal recognised as such means a new token; anything else (a full disk, a broken CLI, an error
        // text Proton changed) is unknown and says so.
        throw fail(code === 'failed' || code === 'expired' ? 'login_failed' : code);
      }
      this.loggedIn = true;
      this.loginAt = this.now();
      this.tokenName = (/as personal access token: (.+)$/m.exec(r.out)?.[1] || '').trim() || null;
      this.agent = /^\[Agent\]/.test(this.tokenName || '');
      this.log.info(`signed in${this.tokenName ? ` as ${this.tokenName}` : ''}`);
    })().finally(() => { this.login$ = null; });
    return this.login$;
  }

  /** A command in the session: logs in when needed, and once more when the session turned out to be gone. */
  async run(args, opts = {}) {
    for (let attempt = 0; ; attempt++) {
      await this.ensureLogin();
      const r = await this.exec(args, opts);
      if (r.code === 0) return r.out;
      const code = classify(r.err);
      if (code === 'expired' && attempt === 0) { this.loggedIn = false; continue; }
      this.log.warn(`${args.slice(0, 2).join(' ')} failed (${code}): ${scrub(r.err, [this.token(), ...(opts.secrets || [])])}`);
      if (code === 'expired') this.loggedIn = false;
      throw fail(code === 'expired' ? 'expired' : code);
    }
  }

  async json(args, opts) {
    const out = await this.run([...args, '--output', 'json'], opts);
    try { return JSON.parse(out); } catch { throw fail('failed', 502, '(unexpected answer)'); }
  }

  /** Signed in as, the vaults with their role. */
  async status() {
    const info = await this.json(['info']);
    const [{ vaults = [] }, { shares = [] }] = await Promise.all([this.json(['vault', 'list']), this.json(['share', 'list']).catch(() => ({ shares: [] }))]);
    const role = new Map(shares.filter((s) => s.share_type === 'Vault').map((s) => [s.id, ROLE(s.share_role)]));
    this.tokenName = info.personal_access_token_name || this.tokenName || null;
    this.agent = /^\[Agent\]/.test(this.tokenName || '');
    this.vaults = vaults.map((v) => ({ name: String(v.name), shareId: String(v.share_id), role: role.get(v.share_id) || 'viewer' }));
    return { tokenName: this.tokenName, agent: this.agent, vaults: this.vaults };
  }

  async vaultList() { if (!this.vaults) await this.status(); return this.vaults; }

  async vaultByName(name) {
    const v = (await this.vaultList()).find((x) => x.name === name || x.shareId === name);
    if (!v) throw fail('no_vault', 404, `Vaults: ${(await this.vaultList()).map((x) => x.name).join(', ') || 'none'}.`);
    return v;
  }

  parseRef(ref) {
    const m = /^([A-Za-z0-9_=-]{1,200})\/([A-Za-z0-9_=-]{1,200})$/.exec(String(ref || ''));
    if (!m) throw new VaultError('bad_id', 'item_id must be "<share id>/<item id>" as pass_search returns it.', 400);
    return { shareId: m[1], itemId: m[2] };
  }

  /** The whole item (inside the backend only). */
  async item(ref, reason) {
    const { shareId, itemId } = this.parseRef(ref);
    const d = await this.json(['item', 'view', '--share-id', shareId, '--item-id', itemId], { reason });
    if (!d?.item) throw fail('not_found', 404);
    this.meta.set(`${shareId}/${itemId}`, { modify: d.item.modify_time, meta: meta(d.item) }); // titles for the log; no secret
    return d.item;
  }

  /**
   * Metadata of the login items (no secrets). The CLI's list has titles only; usernames and websites come from
   * `item list --show-secrets` (plain tokens; stripped at once) or, for agent tokens (which may not use it), from one
   * audited view per item, kept in memory by its modify time.
   */
  async logins({ vault = null, client = 'an agent' } = {}) {
    const vaults = vault ? [await this.vaultByName(vault)] : await this.vaultList();
    const out = [];
    for (const v of vaults) {
      if (!this.agent) {
        const d = await this.json(['item', 'list', '--share-id', v.shareId, '--filter-type', 'login', '--show-secrets']);
        for (const it of d.items || []) { const m = meta(it); this.meta.set(m.id, { modify: it.modify_time, meta: m }); out.push({ ...m, vault: v.name }); }
        continue;
      }
      const d = await this.json(['item', 'list', '--share-id', v.shareId, '--filter-type', 'login']);
      // An agent token lists titles only; usernames and websites need one `item view` each. Past `detailLimit`
      // items a vault is listed by title only (`partial`), so a search by title still finds every login and the
      // search result says that the rest was not searched by website or username.
      const all = d.items || [];
      for (const it of all.slice(this.detailLimit)) {
        const key = `${it.share_id}/${it.id}`;
        const c = this.meta.get(key);
        out.push(c && c.modify === it.modify_time ? { ...c.meta, vault: v.name } : { id: key, title: String(it.title || ''), urls: [], vault: v.name, partial: true });
      }
      const queue = all.slice(0, this.detailLimit);
      const work = async () => {
        for (let it = queue.shift(); it; it = queue.shift()) {
          const key = `${it.share_id}/${it.id}`;
          const c = this.meta.get(key);
          if (c && c.modify === it.modify_time) { out.push({ ...c.meta, vault: v.name }); continue; }
          try {
            const full = await this.item(key, `Agentbox: list usernames and websites (no passwords) for ${client}`);
            const m = meta(full);
            this.meta.set(key, { modify: it.modify_time, meta: m });
            out.push({ ...m, vault: v.name });
          } catch (err) { out.push({ id: key, title: String(it.title || ''), urls: [], vault: v.name, error: err.code }); }
        }
      };
      await Promise.all([work(), work(), work()]);
    }
    return out;
  }

  /** A new login. Generated: by pass-cli itself (never seen here). Given: through the template on stdin. */
  async createLogin({ vault, title, username, email, urls = [], password = null, length = 24, symbols = true, reason }) {
    const v = await this.vaultByName(vault);
    if (!canWrite(v.role)) throw fail('read_only');
    let out;
    if (password) {
      const tpl = JSON.stringify({ title, username: username || null, email: email || null, password, totp_uri: null, urls, extra_fields: [] });
      out = await this.run(['item', 'create', 'login', '--share-id', v.shareId, '--from-template', '-'], { input: tpl, reason, secrets: [password] });
    } else {
      const n = Math.max(12, Math.min(64, Number(length) || 24));
      const args = ['item', 'create', 'login', '--share-id', v.shareId, '--title', title, `--generate-password=${n},uppercase${symbols === false ? '' : ',symbols'}`];
      if (username) args.push('--username', username);
      if (email) args.push('--email', email);
      for (const u of urls) args.push('--url', u);
      out = await this.run(args, { reason });
    }
    const id = (out.match(/[A-Za-z0-9_=-]{8,}/g) || []).pop();
    if (!id) throw fail('failed', 502, '(no item id)');
    return { id: `${v.shareId}/${id}`, vault: v.name };
  }

  /** Changes fields of a login. `password` stands in argv for the moment pass-cli runs (see the header). */
  async updateLogin(ref, { title, username, email, password, reason }) {
    const { shareId, itemId } = this.parseRef(ref);
    const v = (await this.vaultList()).find((x) => x.shareId === shareId);
    if (v && !canWrite(v.role)) throw fail('read_only');
    const fields = [];
    if (title != null) fields.push(['title', title]);
    if (username != null) fields.push(['username', username]);
    if (email != null) fields.push(['email', email]);
    if (password != null) fields.push(['password', password]);
    if (!fields.length) return { changed: [] };
    const args = ['item', 'update', '--share-id', shareId, '--item-id', itemId];
    for (const [k, val] of fields) args.push('--field', `${k}=${val}`);
    await this.run(args, { reason, secrets: password ? [password] : [] });
    this.meta.delete(ref);
    return { changed: fields.map(([k]) => k) };
  }

  /** The current one-time code of an item (inside the backend only). */
  async totp(ref, reason) {
    const { shareId, itemId } = this.parseRef(ref);
    const d = await this.json(['item', 'totp', '--share-id', shareId, '--item-id', itemId], { reason });
    const code = Object.values(d || {}).find((x) => typeof x === 'string' && /^\d{6,8}$/.test(x));
    if (!code) throw new VaultError('no_totp', 'This item has no one-time code (TOTP).', 404);
    return code;
  }

  /** One field's value (inside the backend; handed out only by reveal and resolve). */
  async field(ref, name, reason) {
    const f = String(name || '').toLowerCase();
    if (f === 'totp') return this.totp(ref, reason);
    const item = await this.item(ref, reason);
    const login = item?.content?.content?.Login || {};
    if (['password', 'username', 'email'].includes(f)) {
      if (!login[f]) throw new VaultError('no_field', `The item has no ${f}.`, 404);
      return String(login[f]);
    }
    if (f === 'note') return String(item?.content?.note || '');
    const extra = (item?.content?.extra_fields || []).find((x) => String(x?.name || '').toLowerCase() === f);
    const val = extra && (extra.content?.Text ?? extra.content?.Hidden);
    if (val == null) throw new VaultError('no_field', `The item has no field "${String(name).slice(0, 60)}".`, 404);
    return String(val);
  }

  /** A pass://<vault>/<item>/<field> reference: vault by name or share id, item by id or exact title. */
  async resolve(ref, reason) {
    const m = /^pass:\/\/([^/]+)\/([^/]+)\/([^/?]+)$/.exec(String(ref || ''));
    if (!m) throw new VaultError('bad_ref', 'A reference is pass://<vault>/<item title or id>/<field>.', 400);
    const [vaultName, itemName, field] = m.slice(1).map((x) => decodeURIComponent(x));
    const v = await this.vaultByName(vaultName);
    const d = await this.json(['item', 'list', '--share-id', v.shareId]);
    const it = (d.items || []).find((x) => x.id === itemName) || (d.items || []).find((x) => x.title === itemName);
    if (!it) throw fail('not_found', 404);
    return this.field(`${v.shareId}/${it.id}`, field, reason);
  }

  forgetLogin() { this.loggedIn = false; this.vaults = null; }

  /** Ends the session at Proton (or, offline, locally) and deletes its files. */
  async endSession(why = '') {
    this.loggedIn = false;
    this.vaults = null;
    this.meta.clear();
    if (this.bin() && fs.existsSync(path.join(this.sessionDir, '.session'))) {
      const r = await this.exec(['logout']);
      if (r.code !== 0) await this.exec(['logout', '--force']);
    }
    fs.rmSync(this.sessionDir, { recursive: true, force: true });
    fs.rmSync(this.home, { recursive: true, force: true });
    if (why) this.log.info(`session ended: ${why}`);
  }
}
