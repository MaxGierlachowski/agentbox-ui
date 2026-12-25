// Ace's local Hermes administration (ADR 0037): the backend runs Hermes' own CLI for him, never a shell and never
// a free command line. Every operation is a fixed argv built here from validated values, run with the
// HERMES_HOME of the profile it is about (the served profile, or Ace's own), with a before/after snapshot and an
// undo where one exists. Reads come from Hermes' own files (cron/jobs.json, config.yaml) or `hermes config get`.
//
//   cron     list · pause · resume · edit (deliver, schedule, name) · remove (undo: created again, new id)
//   config   get · set · unset of one key (served profile or Ace's own); keys that hold secrets or Ace's own
//            guardrails (approvals, disabled toolsets, his MCP servers) are refused
//   plugins  enable · disable
//   mcp      a served-profile server entry on/off (Ace's own servers are his data sources: Settings only)
//   model    a profile's default model (model.default + model.provider), for any profile of this Hermes home
//            (Settings → Agents, ADR 0040): `profile:<name>` names it, people only
//   profile  create · describe · rename · delete (after an export backup; undo: import) · SOUL.md read/write
//            (Settings → Agents, ADR 0042), run with the Hermes root as HERMES_HOME; the served profile, Ace's and
//            the root profile are never renamed or deleted, Ace's SOUL is not written here
//
// Why the CLI and not Hermes' `cronjob` toolset in Ace's profile: that toolset acts on the profile it runs in
// (Ace's own home, which has no jobs), it would give Ace a create tool for jobs that run with the full tool set,
// and its calls would not pass through the backend's log, autonomy check and undo.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import YAML from 'yaml';
import { parseHermesYaml } from './library/fsutil.mjs';
import { modelOf, PROFILE_NAME } from './hermes-profiles.mjs';

const JOB_ID = /^[\w-]{1,80}$/;
const KEY = /^[A-Za-z_][\w-]*(\.[\w-]+){0,6}$/;
// An automation started by hand may work for long.
const RUN_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const NAME = /^[\w.@/-]{1,120}$/;
// A model id and a provider slug for `hermes config set` (never a leading dash: no CLI flag by accident).
export const MODEL_ID = /^[A-Za-z0-9][\w.:/@+-]{0,199}$/;
export const PROVIDER_ID = /^[A-Za-z0-9][\w.:-]{0,79}$/;
// A profile's one-line description (profile.yaml), passed as `--description=`/`--text=` (never read as a flag).
export const DESCRIPTION_MAX = 300;
// SOUL.md is the profile's prompt: plain text, kept small enough to read and diff in the editor.
export const SOUL_MAX = 64 * 1024;
// The export archives this backend made before a delete (<backupDir>/<name>-<stamp>.tar.gz).
export const BACKUP_FILE = /^[a-z0-9][a-z0-9_-]{0,63}-\d{8}-\d{6}\.tar\.gz$/;
// Keys whose value is or leads to a credential, or that would widen what runs unattended.
const SECRET_KEY = /(^|[._-])(api[_-]?keys?|keys?|tokens?|secrets?|passwords?|passwd|credentials?|auth|headers?|env|oauth|cookies?|private)([._-]|$)/i;
// Ace's own guardrails (system-bot-profile.mjs BOT_CONFIG, BOT_DISABLED_TOOLSETS; data sources): Settings only.
const OWN_LOCKED = [/^approvals(\.|$)/, /^agent\.disabled_toolsets$/, /^mcp_servers(\.|$)/, /^memory\.write_approval$/, /^skills\.write_approval$/, /^toolsets?(\.|$)/, /^terminal(\.|$)/];
// The served profile: things that would make every chat run without asking.
const SERVED_LOCKED = [/^approvals\.mode$/, /^security(\.|$)/];

export class AdminError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** Why a config key may not be changed (null: it may). */
export function lockedKey(key, profile) {
  if (!KEY.test(String(key || ''))) return 'not a config key';
  if (SECRET_KEY.test(key)) return 'keys that hold credentials are never changed by the bot';
  if (profile === 'own' && OWN_LOCKED.some((re) => re.test(key))) return 'the bot\'s own guardrails are set in Settings only';
  if ((profile === 'served' || String(profile).startsWith('profile:')) && SERVED_LOCKED.some((re) => re.test(key))) return 'approval and security settings are the user\'s';
  return null;
}

const plainJob = (j) => (j ? {
  id: j.id, name: j.name || null, enabled: j.enabled !== false, state: j.state || null,
  schedule: j.schedule?.display || j.schedule?.expr || (typeof j.schedule === 'string' ? j.schedule : null),
  deliver: j.deliver ?? null, paused: !!j.paused_at || j.state === 'paused',
  lastStatus: j.last_status || null, lastError: j.last_error ? String(j.last_error).slice(0, 300) : null,
  lastDeliveryError: j.last_delivery_error ? String(j.last_delivery_error).slice(0, 300) : null,
  nextRunAt: j.next_run_at || null, skills: Array.isArray(j.skills) ? j.skills : j.skill ? [j.skill] : [],
  prompt: typeof j.prompt === 'string' ? j.prompt : null, timezone: j.timezone || null,
} : null);

export class HermesAdmin {
  /**
   * @param {{ bin: string, homes: () => { served: string, own: string|null }, named?: (name: string) => string|null, exec?: Function, timeoutMs?: number, startMs?: number }} o
   * `named`: the home of a profile by its name (Settings → Agents); `profile:<name>` addresses it.
   * `root`: the Hermes root (profile lifecycle runs there); `keep`: the profile names that are never renamed or
   * deleted (served, Ace's, default); `soulLocked`: the profiles whose SOUL.md is not written here (Ace's);
   * `backupDir`: where a delete keeps its export; `startMs`: how long a job started by hand may take to fail.
   */
  constructor({ bin, homes, named = () => null, root = () => null, keep = () => [], soulLocked = () => [], backupDir = null, exec = execFile, timeoutMs = 60000, startMs = 4000 }) {
    Object.assign(this, { bin, homes, named, root, keep, soulLocked, backupDir, exec, timeoutMs, startMs });
  }

  home(profile) {
    if (profile === 'root') {
      const root = this.root();
      if (!root) throw new AdminError('no agent root', 409);
      return root;
    }
    if (typeof profile === 'string' && profile.startsWith('profile:')) {
      const home = this.named(profile.slice(8));
      if (!home) throw new AdminError(`no profile ${profile.slice(8)}`, 404);
      return home;
    }
    const h = this.homes();
    const home = profile === 'own' ? h.own : profile === 'served' || !profile ? h.served : null;
    if (!home) throw new AdminError(profile === 'own' ? 'the bot has no profile of its own yet' : 'profile: served or own', 409);
    return home;
  }

  /** Runs `hermes <args>` with the profile's HERMES_HOME; resolves with stdout, rejects with Hermes' message. */
  run(profile, args, { timeoutMs = this.timeoutMs } = {}) {
    if (!this.bin) return Promise.reject(new AdminError('the agent CLI is switched off (AGENTBOX_UI_HERMES_BIN=off)', 503));
    const env = { ...process.env, HERMES_HOME: this.home(profile), NO_COLOR: '1', HERMES_NONINTERACTIVE: '1' };
    return new Promise((resolve, reject) => {
      this.exec(this.bin, args, { env, timeout: timeoutMs, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
        if (err) reject(new AdminError(`agent CLI (${args.slice(0, 3).join(' ')}): ${String(stderr || err.message).trim().split('\n').slice(-3).join(' ').slice(0, 400)}`, 502));
        else resolve(String(stdout || ''));
      });
    });
  }

  // ---------- cron ----------

  jobs(profile = 'served') {
    let d;
    try { d = JSON.parse(fs.readFileSync(path.join(this.home(profile), 'cron', 'jobs.json'), 'utf8')); } catch { return []; }
    const list = Array.isArray(d) ? d : Array.isArray(d?.jobs) ? d.jobs : Object.values(d?.jobs || {});
    return list.map(plainJob).filter((j) => j?.id);
  }

  job(id, profile = 'served') {
    if (!JOB_ID.test(String(id || ''))) throw new AdminError('job: a cron job id');
    const j = this.jobs(profile).find((x) => x.id === id);
    if (!j) throw new AdminError(`no cron job ${id}`, 404);
    return j;
  }

  /**
   * One change of a cron job. `op`: pause | resume | edit ({ deliver?, schedule?, name? }) | remove.
   * Returns { kind, target, before, after, undo } (undo: the operation that restores `before`, or null).
   */
  async cron(op, id, fields = {}, profile = 'served') {
    const before = this.job(id, profile);
    const target = `cron ${before.name || id}`;
    if (op === 'pause' || op === 'resume') {
      await this.run(profile, ['cron', op, id]);
      return { kind: `cron.${op}`, target, before, after: this.job(id, profile), undo: { op: 'cron', args: [op === 'pause' ? 'resume' : 'pause', id, {}, profile] } };
    }
    if (op === 'edit') {
      const args = ['cron', 'edit', id];
      const back = {};
      if (fields.deliver != null) { args.push('--deliver', String(fields.deliver).slice(0, 200)); back.deliver = before.deliver ?? 'local'; }
      if (fields.schedule != null) { args.push('--schedule', String(fields.schedule).slice(0, 100)); back.schedule = before.schedule; }
      if (fields.name != null) { args.push('--name', String(fields.name).slice(0, 120)); back.name = before.name || id; }
      if (args.length === 3) throw new AdminError('edit: deliver, schedule or name');
      await this.run(profile, args);
      return { kind: 'cron.edit', target, before, after: this.job(id, profile), undo: { op: 'cron', args: ['edit', id, back, profile] } };
    }
    if (op === 'remove') {
      await this.run(profile, ['cron', 'remove', id]);
      // Undo creates it again from what it was (a new id; Hermes keeps no trash for jobs).
      const undo = before.schedule ? { op: 'cronCreate', args: [before, profile] } : null;
      return { kind: 'cron.remove', target, before, after: null, undo };
    }
    throw new AdminError('op: pause, resume, edit or remove');
  }

  /** Undo of a removed job: created again with its schedule, prompt, name, delivery and skills (paused if it was). */
  async cronCreate(job, profile = 'served') {
    const args = ['cron', 'create'];
    if (job.name) args.push('--name', job.name);
    if (job.deliver) args.push('--deliver', String(job.deliver));
    for (const s of job.skills || []) args.push('--skill', String(s));
    if (job.timezone) args.push('--timezone', job.timezone);
    if (job.paused) args.push('--paused');
    args.push(job.schedule);
    if (job.prompt) args.push(job.prompt);
    const out = await this.run(profile, args);
    const after = this.jobs(profile).find((x) => x.name === job.name && x.schedule === job.schedule) || null;
    return { kind: 'cron.create', target: `cron ${job.name || job.id}`, before: null, after, undo: after ? { op: 'cron', args: ['remove', after.id, {}, profile] } : null, output: out.slice(0, 200) };
  }

  // ---------- Hermes Kanban (Heute view, read-only) ----------

  /** `hermes kanban stats --json` by_status counts for the served profile; null on any failure (CLI off, no board). */
  async kanbanStats(profile = 'served') {
    try {
      const out = await this.run(profile, ['kanban', 'stats', '--json']);
      const by = JSON.parse(out)?.by_status || {};
      return { running: by.running || 0, blocked: by.blocked || 0, todo: by.todo || 0, triage: by.triage || 0, done: by.done || 0 };
    } catch { return null; }
  }

  /**
   * Every active (enabled, not paused) cron job for the Heute "routines" row: generic over any job, not
   * instance-specific. Purpose is the job's own name (falls back to its id when unnamed); schedule, last status
   * and next run come straight from cron/jobs.json via `jobs()`. Reads the file directly (no CLI call, no
   * timeout risk) like `jobs()` itself. Never the prompt text.
   */
  routines(profile = 'served') {
    return this.jobs(profile)
      .filter((j) => j.enabled && !j.paused)
      .map((j) => ({ id: j.id, purpose: j.name || j.id, schedule: j.schedule, lastStatus: j.lastStatus, nextRunAt: j.nextRunAt }));
  }

  /** Settings → Automations: every cron job, the paused ones too, with what it does. */
  automations() {
    return this.jobs().map((j) => ({
      id: j.id, name: j.name || j.id, active: j.enabled && !j.paused, schedule: j.schedule, prompt: j.prompt ? j.prompt.slice(0, 2000) : null,
      lastStatus: j.lastStatus, lastError: j.lastError?.replace(/\bHermes( Agent)?\b/g, 'Agentbox') ?? null, nextRunAt: j.nextRunAt,
    }));
  }

  /**
   * One tap in Settings → Automations. `run` works in the CLI's own process until the job is done, so we only
   * wait to see that it started: the result, also a later failure, comes to the inbox like that of any run.
   */
  async automation(op, id) {
    const change = { pause: 'pause', resume: 'resume', run: 'run', remove: 'remove' }[op];
    if (!change) throw new AdminError('op: pause, resume, run or remove');
    const { id: job } = this.job(id);
    const done = this.run('served', ['cron', change, job], { timeoutMs: op === 'run' ? RUN_TIMEOUT_MS : this.timeoutMs });
    if (op !== 'run') return void (await done);
    done.catch((err) => console.warn(`automations: run ${job}: ${err.message}`));
    await Promise.race([done, sleep(this.startMs, undefined, { ref: false })]);
  }

  /**
   * Hermes Kanban's own running/blocked tasks for the served profile (id + title only), so the Heute view
   * can name what is actually going on instead of just a count. Null on any CLI failure (older CLI, no board).
   *
   * `tenant` restricts to tasks tagged with that Hermes Kanban `tenant` field (`kanban list --tenant`,
   * hermes_cli's own multi-tenant filter -- no title heuristics). Unset (the default, and upstream's only
   * mode) keeps every running/blocked task, whoever it's for. The caller decides what `tenant` means for
   * its own board (e.g. cfg.kanban.activeTenant in server.mjs); this method just passes it through to the
   * CLI unchanged.
   */
  async kanbanActive(profile = 'served', tenant = null) {
    try {
      const pick = (out) => JSON.parse(out).map((t) => ({ id: t.id, title: t.title || t.id }));
      const tenantArgs = tenant ? ['--tenant', tenant] : [];
      const [running, blocked] = await Promise.all([
        this.run(profile, ['kanban', 'list', '--status', 'running', '--json', ...tenantArgs]),
        this.run(profile, ['kanban', 'list', '--status', 'blocked', '--json', ...tenantArgs]),
      ]);
      return { running: pick(running), blocked: pick(blocked) };
    } catch { return null; }
  }

  // ---------- config ----------

  async configGet(key, profile = 'served') {
    if (!KEY.test(String(key || ''))) throw new AdminError('key: a dotted config key');
    if (SECRET_KEY.test(key)) throw new AdminError('keys that hold credentials are not read by the bot', 403);
    try {
      const doc = parseHermesYaml(fs.readFileSync(path.join(this.home(profile), 'config.yaml'), 'utf8')) || {};
      let v = doc;
      for (const k of key.split('.')) v = v && typeof v === 'object' ? v[k] : undefined;
      return v === undefined ? null : v;
    } catch { return null; }
  }

  async config(op, key, value, profile = 'served') {
    const why = lockedKey(key, profile);
    if (why) throw new AdminError(`${key}: ${why}`, 403);
    const before = await this.configGet(key, profile);
    if (op === 'set') {
      if (value == null || (typeof value === 'object')) throw new AdminError('value: a string, number or boolean');
      await this.run(profile, ['config', 'set', key, String(value)]);
    } else if (op === 'unset') await this.run(profile, ['config', 'unset', key]);
    else throw new AdminError('op: set or unset');
    const after = await this.configGet(key, profile);
    const undo = before === null || before === undefined ? { op: 'config', args: ['unset', key, null, profile] }
      : typeof before === 'object' ? null : { op: 'config', args: ['set', key, before, profile] };
    return { kind: `config.${op}`, target: `${profile === 'own' ? 'own ' : ''}config ${key}`, before, after, undo };
  }

  // ---------- a profile's default model (Settings → Agents) ----------

  /** The profile's model.default and model.provider as they are in its config.yaml now. */
  async model(profile) {
    // The whole `model` entry: Hermes also takes the scalar shorthand `model: <id>` (hermes-profiles.mjs modelOf).
    const m = modelOf({ model: await this.configGet('model', profile) });
    return { model: m?.model || null, provider: m?.provider || null };
  }

  /**
   * Sets the profile's default model through Hermes' CLI: `config set model.provider` (Hermes drops the old
   * provider's base_url/api_mode on a switch) and `config set model.default`. `model` null = unset both (the
   * undo of a profile that had none). Returns before/after read back from the file and the undo.
   */
  async setModel(profile, { model, provider } = {}) {
    const before = await this.model(profile);
    if (model == null) {
      if (before.provider) await this.run(profile, ['config', 'unset', 'model.provider']);
      if (before.model) await this.run(profile, ['config', 'unset', 'model.default']);
    } else {
      if (!MODEL_ID.test(String(model))) throw new AdminError('model: a model id (letters, digits, . : / @ + - _)');
      if (provider != null && provider !== '' && !PROVIDER_ID.test(String(provider))) throw new AdminError('provider: a provider slug');
      if (provider && provider !== before.provider) await this.run(profile, ['config', 'set', 'model.provider', String(provider)]);
      // An explicit null (the undo of a profile whose model named no provider) takes the provider out again.
      else if (provider === null && before.provider) await this.run(profile, ['config', 'unset', 'model.provider']);
      if (model !== before.model) await this.run(profile, ['config', 'set', 'model.default', String(model)]);
    }
    const after = await this.model(profile);
    if (model != null && after.model !== String(model)) throw new AdminError(`model: Agentbox kept ${after.model || 'none'} instead of ${model}`, 502);
    const undo = { op: 'setModel', args: [profile, before.model ? before : { model: null }] };
    return { kind: 'model.set', target: `${profile.replace(/^profile:/, '')} model`, before, after, undo };
  }

  // ---------- profile lifecycle and SOUL.md (Settings → Agents, ADR 0042) ----------

  /** A profile name as Hermes takes it; `exists`: true = must exist, false = must not. */
  profileName(name, exists) {
    const n = String(name ?? '');
    if (!PROFILE_NAME.test(n)) throw new AdminError('name: lowercase letters, digits, - and _ (up to 64, starting with a letter or digit)');
    if (exists === true && !this.named(n)) throw new AdminError(`no profile ${n}`, 404);
    if (exists === false && this.named(n)) throw new AdminError(`a profile named ${n} exists already`, 409);
    return n;
  }

  /** Refuses renaming or deleting the served profile, Ace's and the root profile. */
  kept(name, what) {
    if (name === 'default' || this.keep().includes(name)) throw new AdminError(`${name} cannot be ${what} here: the served profile, the bot's own and the root profile stay`, 403);
  }

  /** profile.yaml's description (null when there is none). */
  description(name) {
    try {
      const d = parseHermesYaml(fs.readFileSync(path.join(this.named(name), 'profile.yaml'), 'utf8'));
      return typeof d?.description === 'string' && d.description.trim() ? d.description.trim() : null;
    } catch { return null; }
  }

  static cleanDescription(text) {
    const d = String(text ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (d.length > DESCRIPTION_MAX) throw new AdminError(`description: up to ${DESCRIPTION_MAX} characters`);
    return d;
  }

  /**
   * `hermes profile create <name> --no-alias [--description=…]` (a fresh profile: Hermes' default SOUL, the shared
   * logins), then its default model when one is given. Undo: delete (with the export backup).
   */
  async profileCreate(name, { description, model, provider } = {}) {
    const n = this.profileName(name, false);
    const d = HermesAdmin.cleanDescription(description);
    if (model != null && model !== '' && !MODEL_ID.test(String(model))) throw new AdminError('model: a model id (letters, digits, . : / @ + - _)');
    await this.run('root', ['profile', 'create', n, '--no-alias', ...(d ? [`--description=${d}`] : [])]);
    if (!this.named(n)) throw new AdminError(`Agentbox did not create ${n}`, 502);
    let modelError = null;
    if (model) {
      try { await this.setModel(`profile:${n}`, { model: String(model), provider: provider || undefined }); } catch (err) { modelError = err.message; }
    }
    const after = { name: n, description: this.description(n), model: (await this.model(`profile:${n}`).catch(() => null))?.model || null };
    return { kind: 'profile.create', target: `profile ${n}`, before: null, after, modelError, undo: { op: 'profileDelete', args: [n] } };
  }

  /** `hermes profile describe <name> --text=…`. Hermes cannot clear a description: an empty one is refused. */
  async profileDescribe(name, text) {
    const n = this.profileName(name, true);
    const d = HermesAdmin.cleanDescription(text);
    if (!d) throw new AdminError('description: a description cannot be emptied once set; write a new one instead');
    const before = this.description(n);
    if (d !== before) await this.run('root', ['profile', 'describe', n, `--text=${d}`]);
    const after = this.description(n);
    if (after !== d) throw new AdminError(`description: Agentbox kept "${after || ''}"`, 502);
    return { kind: 'profile.describe', target: `profile ${n}`, before: { description: before }, after: { description: after }, undo: before ? { op: 'profileDescribe', args: [n, before] } : null };
  }

  /**
   * `hermes profile rename <old> <new>`: Hermes moves the directory and migrates what is keyed by the name
   * (sessions, routing, memory provider, gateway service, wrapper script). Undo: the rename back.
   */
  async profileRename(from, to) {
    const a = this.profileName(from, true);
    this.kept(a, 'renamed');
    const b = this.profileName(to, false);
    if (b === 'default') throw new AdminError('default is the root profile\'s name', 409);
    await this.run('root', ['profile', 'rename', a, b]);
    if (!this.named(b) || this.named(a)) throw new AdminError(`Agentbox did not rename ${a} to ${b}`, 502);
    return { kind: 'profile.rename', target: `profile ${a} → ${b}`, before: { name: a }, after: { name: b }, undo: { op: 'profileRename', args: [b, a] } };
  }

  /**
   * Exports the profile (`hermes profile export -o <backupDir>/<name>-<stamp>.tar.gz`: everything but its
   * credentials), then `hermes profile delete <name> -y`. Undo: `hermes profile import <archive> --name <name>`.
   */
  async profileDelete(name) {
    const n = this.profileName(name, true);
    this.kept(n, 'deleted');
    if (!this.backupDir) throw new AdminError('no backup directory', 503);
    fs.mkdirSync(this.backupDir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const file = `${n}-${stamp}.tar.gz`;
    const archive = path.join(this.backupDir, file);
    await this.run('root', ['profile', 'export', n, '-o', archive]);
    let size = 0;
    try { size = fs.statSync(archive).size; } catch { /* missing */ }
    if (!size) throw new AdminError(`the export of ${n} failed, nothing was deleted`, 502);
    fs.chmodSync(archive, 0o600);
    await this.run('root', ['profile', 'delete', n, '-y']);
    if (this.named(n)) throw new AdminError(`Agentbox did not delete ${n} (backup: ${file})`, 502);
    return { kind: 'profile.delete', target: `profile ${n}`, before: { name: n }, after: null, backup: file, undo: { op: 'profileRestore', args: [n, file] } };
  }

  /** The export archives a delete kept, newest first. */
  profileBackups() {
    let files = [];
    try { files = fs.readdirSync(this.backupDir || '').filter((f) => BACKUP_FILE.test(f)); } catch { return []; }
    return files.map((f) => ({ file: f, profile: f.replace(/-\d{8}-\d{6}\.tar\.gz$/, ''), size: fs.statSync(path.join(this.backupDir, f)).size })).sort((a, b) => b.file.slice(-22).localeCompare(a.file.slice(-22)));
  }

  /** `hermes profile import <archive> --name <name>` from a backup a delete kept. Undo: delete again. */
  async profileRestore(name, file) {
    const n = this.profileName(name, false);
    if (!BACKUP_FILE.test(String(file || '')) || !this.backupDir) throw new AdminError('backup: an archive from the backup list');
    const archive = path.join(this.backupDir, file);
    if (!fs.existsSync(archive)) throw new AdminError(`backup ${file} is gone`, 404);
    await this.run('root', ['profile', 'import', archive, '--name', n]);
    if (!this.named(n)) throw new AdminError(`Agentbox did not import ${n}`, 502);
    return { kind: 'profile.restore', target: `profile ${n}`, before: null, after: { name: n }, undo: { op: 'profileDelete', args: [n] } };
  }

  /** The SOUL.md of a profile: its file, refused when it leaves the profile's home (a symlink out). */
  soulFile(name) {
    const n = this.profileName(name, true);
    const home = fs.realpathSync(this.named(n));
    const file = path.join(home, 'SOUL.md');
    if (fs.existsSync(file)) {
      const real = fs.realpathSync(file);
      if (path.dirname(real) !== home) throw new AdminError('SOUL.md points outside the profile', 409);
    }
    return file;
  }

  /** SOUL.md as it is now ('' when the profile has none); `locked`: not written here (Ace's). */
  soul(name) {
    const file = this.soulFile(name);
    let text = '';
    try {
      if (fs.statSync(file).size > SOUL_MAX * 4) throw new AdminError('SOUL.md is too large to edit here', 413);
      text = fs.readFileSync(file, 'utf8');
    } catch (err) { if (err instanceof AdminError) throw err; }
    return { name, text, locked: this.soulLocked().includes(name) };
  }

  /**
   * Writes SOUL.md (temp file + rename, the old mode kept). `base`: the text the editor loaded; refused (409) when
   * the file changed since. Undo: the text before, guarded the same way.
   */
  async setSoul(name, text, { base } = {}) {
    const file = this.soulFile(name);
    if (this.soulLocked().includes(name)) throw new AdminError('the bot\'s SOUL is kept in Settings → Ace', 403);
    const next = String(text ?? '');
    if (next.includes('\u0000')) throw new AdminError('SOUL.md: plain text');
    if (Buffer.byteLength(next) > SOUL_MAX) throw new AdminError(`SOUL.md: up to ${SOUL_MAX / 1024} KB`, 413);
    const { text: before } = this.soul(name);
    if (base != null && String(base) !== before) throw new AdminError('SOUL.md changed since it was loaded; reload it first', 409);
    let mode = 0o644;
    try { mode = fs.statSync(file).mode & 0o777; } catch { /* new file */ }
    const tmp = path.join(path.dirname(file), `.SOUL.md.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmp, next, { mode });
    fs.renameSync(tmp, file);
    return { kind: 'soul.set', target: `SOUL of ${name}`, before: { text: before }, after: { text: next }, undo: { op: 'setSoul', args: [name, before, { base: next }] } };
  }

  // ---------- plugins, MCP entries ----------

  async plugin(name, enabled, profile = 'served') {
    if (!NAME.test(String(name || ''))) throw new AdminError('name: a plugin name');
    await this.run(profile, ['plugins', enabled ? 'enable' : 'disable', name]);
    return { kind: enabled ? 'plugin.enable' : 'plugin.disable', target: `plugin ${name}`, before: { enabled: !enabled }, after: { enabled }, undo: { op: 'plugin', args: [name, !enabled, profile] } };
  }

  async mcpServer(name, enabled) {
    if (!NAME.test(String(name || '')) || name.includes('.')) throw new AdminError('name: an MCP server name');
    const servers = (await this.configGet('mcp_servers', 'served')) || {};
    if (!servers[name]) throw new AdminError(`no MCP server ${name} in the served profile`, 404);
    const before = servers[name].enabled !== false;
    await this.run('served', ['config', 'set', `mcp_servers.${name}.enabled`, enabled ? 'true' : 'false']);
    return { kind: enabled ? 'mcp.enable' : 'mcp.disable', target: `MCP server ${name}`, before: { enabled: before }, after: { enabled }, undo: { op: 'mcpServer', args: [name, before] } };
  }

  /** Runs an undo recorded with a change. */
  async undo(u) {
    if (!u || !['cron', 'cronCreate', 'config', 'plugin', 'mcpServer', 'setModel', 'profileDelete', 'profileRename', 'profileDescribe', 'profileRestore', 'setSoul'].includes(u.op)) throw new AdminError('nothing to undo', 409);
    return this[u.op](...u.args);
  }
}
