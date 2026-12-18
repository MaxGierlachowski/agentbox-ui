// Mat administers Agentbox UI itself (0.12.1, ADR 0037 addendum), the same way as Hermes (hermes-admin.mjs):
// Mat-only tools, every change with before/after and an undo, gated by his autonomy in the backend, credentials
// and his own guardrails locked.
//
//   settings  get · set of one runtime setting (settings.mjs). Everything about Mat himself (`systemBot.*`,
//             `models.systemBot`) is his guardrails: Settings only.
//   plugins   list · on/off · settings of an Agentbox UI plugin. Never secrets, never consent to capabilities (a
//             plugin that needs consent stays off until the user agrees in Settings).
//   skills    list · on/off · edit · delete of the served profile's skills, through the library (library/index.mjs).
//             Delete keeps a backup in <data dir>/system-bot-backups/ and is undone from there.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readSkillTree } from './library/skills.mjs';

export class AgentboxAdminError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const fail = (m, s = 400) => { throw new AgentboxAdminError(m, s); };

const SETTING_KEY = /^[a-zA-Z]+(\.[a-zA-Z]+){0,3}$/;
// Mat's own guardrails: his switch, name, autonomy, events, limits and model. The user's, in Settings.
const OWN_SETTINGS = [/^systemBot(\.|$)/, /^models\.systemBot$/];
const SKILL_NAME = /^[\w.@-]{1,120}$/;
const SKILL_FILE = /^(?!\/)(?!.*\.\.)[\w./ -]{1,200}$/;

/** Why Mat may not change a setting (null: he may). */
export function lockedSetting(key) {
  if (!SETTING_KEY.test(String(key || ''))) return 'not a setting';
  if (OWN_SETTINGS.some((re) => re.test(key))) return 'the bot\'s own settings (switch, autonomy, limits, model) are the user\'s: Settings only';
  return null;
}

const getPath = (o, key) => key.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
const setPath = (key, value) => key.split('.').reduceRight((v, k) => ({ [k]: v }), value);

export class AgentboxAdmin {
  /**
   * @param {object} o
   * @param {{ data: object, update(patch: object): object }} o.settings  settings.mjs
   * @param {{ handle(method: string, p: string, body?: object, o?: object): Promise<{status: number, body: object}> }|null} o.plugins
   * @param {object|null} o.library  library/index.mjs (null: off)
   * @param {() => object|null} o.target  the served profile's library target
   * @param {string} o.backupDir  where deleted skills are kept for undo
   */
  constructor({ settings, plugins = null, library = null, target = () => null, backupDir }) {
    Object.assign(this, { settings, plugins, library, target, backupDir });
  }

  // ---------- settings ----------

  /** The settings Mat may read: everything but his own (with which keys he may change). */
  settingsView() {
    const d = this.settings.data;
    return { models: { chat: d.models?.chat ?? null }, changeable: ['models.chat'] };
  }

  settingGet(key) {
    if (!SETTING_KEY.test(String(key || ''))) fail('not a setting');
    return getPath(this.settings.data, key) ?? null;
  }

  /** Sets one setting; returns { kind, target, before, after, undo }. */
  settingSet(key, value) {
    const why = lockedSetting(key);
    if (why) fail(why, 403);
    const before = getPath(this.settings.data, key);
    if (before === undefined) fail(`unknown setting ${key}`, 404);
    this.settings.update(setPath(key, value));
    const after = getPath(this.settings.data, key) ?? null;
    if (JSON.stringify(after) === JSON.stringify(before ?? null) && JSON.stringify(value ?? null) !== JSON.stringify(before ?? null)) fail(`${key}: the value was not accepted`);
    return { kind: 'agentbox.setting', target: `Agentbox UI setting ${key}`, before: before ?? null, after, undo: { op: 'abSetting', args: [key, before ?? null] } };
  }

  // ---------- plugins ----------

  async #plugin(method, p, body) {
    if (!this.plugins?.handle) fail('plugins are off on this backend', 404);
    const r = await this.plugins.handle(method, p, body, { actor: 'system-bot' });
    if (r.status >= 300) fail(r.body?.error || `plugin request failed (${r.status})`, r.status);
    return r.body;
  }

  /** Agentbox UI's plugins: id, name, on/off, state, settings without secrets (and which secrets are set). */
  async pluginsList() {
    const { plugins = [], enabled = false } = await this.#plugin('GET', '/api/plugins');
    return { enabled, plugins: plugins.map((x) => ({ id: x.id, name: x.name, version: x.version, enabled: !!x.enabled, state: x.state || null, settings: Object.fromEntries(Object.entries(x.values || {}).filter(([, v]) => !(v && typeof v === 'object' && 'configured' in v))), settingKeys: (x.settings || []).filter((s) => s.type !== 'secret').map((s) => s.key), needsConsent: (x.capabilities || []).filter((c) => !(x.granted || []).includes(c)) })) };
  }

  async #pluginState(id) {
    const x = await this.#plugin('GET', `/api/plugins/${encodeURIComponent(id)}`);
    const secret = new Set((x.settings || []).filter((s) => s.type === 'secret').map((s) => s.key));
    const settings = Object.fromEntries(Object.entries(x.values || {}).filter(([k]) => !secret.has(k)));
    return { enabled: !!x.enabled, settings, secret };
  }

  /** A plugin on/off and/or settings (never secrets, never consent). Returns { kind, target, before, after, undo }. */
  async plugin(id, { enabled, settings } = {}) {
    if (!/^[\w.@-]{1,120}$/.test(String(id || ''))) fail('not a plugin id');
    if (enabled === undefined && settings == null) fail('give enabled or settings');
    const was = await this.#pluginState(id);
    const body = {};
    if (typeof enabled === 'boolean') body.enabled = enabled;
    if (settings != null) {
      if (typeof settings !== 'object' || Array.isArray(settings)) fail('settings must be an object');
      for (const k of Object.keys(settings)) if (was.secret.has(k)) fail(`${k} is a secret: only the user sets secrets`, 403);
      body.settings = settings;
    }
    await this.#plugin('PUT', `/api/plugins/${encodeURIComponent(id)}`, body);
    const now = await this.#pluginState(id);
    const keys = Object.keys(body.settings || {});
    const pick = (s) => ({ ...(typeof body.enabled === 'boolean' ? { enabled: s.enabled } : {}), ...(keys.length ? { settings: Object.fromEntries(keys.map((k) => [k, s.settings[k] ?? null])) } : {}) });
    const before = pick(was);
    return { kind: typeof body.enabled === 'boolean' && !keys.length ? (body.enabled ? 'agentbox.plugin.enable' : 'agentbox.plugin.disable') : 'agentbox.plugin.settings', target: `Agentbox UI plugin ${id}`, before, after: pick(now), undo: { op: 'abPlugin', args: [id, before] } };
  }

  // ---------- the served profile's skills ----------

  #lib() {
    if (!this.library) fail('the skill library is off on this backend', 404);
    const t = this.target();
    if (!t) fail('the served profile is not in the library', 404);
    return t;
  }

  /** The served profile's skills: name, on/off, category, description. */
  skillsList() {
    const t = this.#lib();
    return Object.values(this.library.skillsOf(t)).map((c) => ({ name: c.name, enabled: c.enabled !== false, category: c.category || null, description: String(c.description || '').slice(0, 200) })).sort((a, b) => a.name.localeCompare(b.name));
  }

  skillRead(name) {
    const t = this.#lib();
    if (!SKILL_NAME.test(String(name || ''))) fail('not a skill name');
    return this.library.skillDetail(name, t.id);
  }

  /**
   * One skill: op enable | disable | edit (files: { path: text }) | delete (backup first). Returns
   * { kind, target, before, after, undo }.
   */
  skill(name, op, { files } = {}) {
    const t = this.#lib();
    if (!SKILL_NAME.test(String(name || ''))) fail('not a skill name');
    const copy = this.library.skillsOf(t)[name];
    if (!copy) fail(`${name} is not a skill of the served profile`, 404);
    if (op === 'enable' || op === 'disable') {
      const before = { enabled: copy.enabled !== false };
      this.library.setSkillEnabled(name, { target: t.id, enabled: op === 'enable' });
      return { kind: `agentbox.skill.${op}`, target: `skill ${name}`, before, after: { enabled: op === 'enable' }, undo: { op: 'abSkillEnabled', args: [name, before.enabled] } };
    }
    if (op === 'edit') {
      if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) fail('files: { "SKILL.md": "…" }');
      const tree = readSkillTree(copy.dir);
      const prev = {};
      for (const [p, v] of Object.entries(files)) {
        if (!SKILL_FILE.test(p)) fail(`not a skill file path: ${p}`);
        if (v !== null && typeof v !== 'string') fail(`${p}: text or null`);
        prev[p] = tree[p] ? tree[p].toString('utf8') : null;
      }
      this.library.updateSkill(name, { target: t.id, files, propagate: false });
      const short = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v == null ? null : `${v.length} chars`]));
      return { kind: 'agentbox.skill.edit', target: `skill ${name}`, before: short(prev), after: short(files), undo: { op: 'abSkillFiles', args: [name, prev] } };
    }
    if (op === 'delete') {
      const backup = path.join(this.backupDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`, name);
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.cpSync(fs.realpathSync(copy.dir), backup, { recursive: true });
      this.library.deleteSkill(name, { targets: [t.id] });
      return { kind: 'agentbox.skill.delete', target: `skill ${name}`, before: { exists: true, backup }, after: { exists: false }, undo: { op: 'abSkillRestore', args: [name, backup, copy.category || null] } };
    }
    return fail('op: enable, disable, edit or delete');
  }

  /** Runs an undo recorded with a change. Returns the change it made. */
  async undo(u) {
    if (!u || typeof u.op !== 'string' || !u.op.startsWith('ab')) fail('nothing to undo', 409);
    const [a, b, c] = u.args || [];
    if (u.op === 'abSetting') {
      if (lockedSetting(a)) fail('locked', 403);
      this.settings.update(setPath(a, b));
      return { kind: 'agentbox.setting', target: `Agentbox UI setting ${a}` };
    }
    if (u.op === 'abPlugin') { await this.#plugin('PUT', `/api/plugins/${encodeURIComponent(a)}`, b); return { kind: 'agentbox.plugin', target: `Agentbox UI plugin ${a}` }; }
    const t = this.#lib();
    if (u.op === 'abSkillEnabled') { this.library.setSkillEnabled(a, { target: t.id, enabled: !!b }); return { kind: 'agentbox.skill', target: `skill ${a}` }; }
    if (u.op === 'abSkillFiles') { this.library.updateSkill(a, { target: t.id, files: b, propagate: false }); return { kind: 'agentbox.skill.edit', target: `skill ${a}` }; }
    if (u.op === 'abSkillRestore') {
      if (this.library.skillsOf(t)[a]) fail(`${a} exists again`, 409);
      if (!fs.existsSync(b)) fail('the backup is gone', 409);
      const files = Object.fromEntries(Object.entries(readSkillTree(b)));
      this.library.createSkill({ name: a, category: c, files, targets: [t.id] }, 'restore');
      return { kind: 'agentbox.skill.restore', target: `skill ${a}` };
    }
    return fail('nothing to undo', 409);
  }
}
