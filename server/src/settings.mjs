// Settings that change at runtime from the app (Settings → Ace), unlike the start-up configuration in
// config.mjs: the default model for new chats and everything about the system bot (src/system-bot.mjs, ADR
// 0032): its name, switch, model, autonomy, which events it hears and its limits. Lives in
// <data-dir>/settings.json. normalize() is the one place that knows the shape: unknown keys are dropped, bad
// values fall back to the defaults.

import fs from 'node:fs';
import path from 'node:path';

/** The system bot's visible name unless Settings say otherwise (ADR 0032). Internally it stays `system-bot`. */
export const BOT_NAME = 'Ace';
/** The default name before 0.17.0: a setup that still carries it is called Ace now. */
const OLD_NAME = 'Mat';
export const AUTONOMY = ['cautious', 'normal', 'full'];
/** Event kinds the bot can hear, each switchable (src/events.mjs). Feedback on its own posts is always on. */
export const EVENT_KINDS = ['column', 'turn', 'agent', 'inbox', 'idle'];

export const DEFAULTS = {
  // null = the gateway's default model. chat: new chats from the board and the Chat tab without a pick;
  // systemBot: the bot's runs.
  models: { chat: null, systemBot: null },
  systemBot: {
    enabled: false, // off after an update: switched on deliberately
    name: BOT_NAME,
    autonomy: 'normal',
    events: Object.fromEntries(EVENT_KINDS.map((k) => [k, true])),
    idleHours: 24, // a card in Waiting this long without activity is an event
    debounceSeconds: 45, // events of one card / source within this time go into one run
    budgetPerDay: 10, // posts in the Chat tab per day (local time); over it: the log only
    pauseMinutes: 10, // per card / source between two posts
    dedupeDays: 7, // the same fingerprint within this time: no second post
    minConfidence: 70, // below (percent): actions are undone and become a suggestion
    quietHours: { from: '22:00', to: '07:00' }, // no push in this window (null = none); the post still lands
    // One daily budget for the pushes of scripts and the bot (src/push-gate.mjs); off: every push goes out.
    pushBudget: {
      enabled: false,
      perDay: 5, // non-urgent pushes per local day, every type together
      urgentPerDay: 1, // urgent pushes on top
      perType: { ask: 3, digest: 2 }, // sub-caps inside perDay
      holdHours: 24, // a held push older than this is dropped and counted into the next digest
      hold: { quietHours: true, busy: true, away: true }, // hold non-urgent pushes while these apply
    },
  },
};

/** The push types a sub-cap may limit (src/push-gate.mjs TYPES). */
const PUSH_TYPES = ['info', 'ask', 'digest'];
const HOLD_KEYS = ['quietHours', 'busy', 'away'];

function pushBudget(v, b) {
  const d = DEFAULTS.systemBot.pushBudget;
  b = { ...d, ...(b || {}) };
  v = v && typeof v === 'object' ? v : {};
  const perType = {};
  const typesIn = v.perType && typeof v.perType === 'object' ? v.perType : null;
  for (const k of PUSH_TYPES) {
    const prev = b.perType?.[k];
    const val = typesIn && k in typesIn ? int(typesIn[k], prev ?? null, 0, 200) : prev;
    if (val != null) perType[k] = val;
  }
  const hold = {};
  for (const k of HOLD_KEYS) hold[k] = typeof v.hold?.[k] === 'boolean' ? v.hold[k] : (b.hold?.[k] ?? d.hold[k]);
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : !!b.enabled,
    perDay: int(v.perDay, b.perDay ?? d.perDay, 0, 200),
    urgentPerDay: int(v.urgentPerDay, b.urgentPerDay ?? d.urgentPerDay, 0, 50),
    perType,
    holdHours: int(v.holdHours, b.holdHours ?? d.holdHours, 1, 24 * 7),
    hold,
  };
}

const int = (v, def, min, max) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : def);
const clock = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
const str = (v, max = 200) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

function model(v) {
  const m = str(v?.model);
  const p = str(v?.provider);
  return m && p ? { model: m, provider: p } : null;
}

/** A full, valid settings object from `input` (partial is fine); missing parts come from `base`. */
export function normalize(input = {}, base = DEFAULTS) {
  input = input && typeof input === 'object' ? input : {};
  const models = { ...DEFAULTS.models, ...base.models };
  for (const k of Object.keys(DEFAULTS.models)) if (input.models && typeof input.models === 'object' && k in input.models) models[k] = model(input.models[k]);

  const b = { ...DEFAULTS.systemBot, ...base.systemBot };
  const s = { ...b, ...(input.systemBot && typeof input.systemBot === 'object' ? input.systemBot : {}) };
  const events = {};
  for (const k of EVENT_KINDS) events[k] = typeof s.events?.[k] === 'boolean' ? s.events[k] : (b.events?.[k] ?? true);
  const quietIn = s.quietHours;
  const quiet = quietIn === null ? null : quietIn && clock(quietIn.from) && clock(quietIn.to) ? { from: quietIn.from, to: quietIn.to } : b.quietHours;
  const d = DEFAULTS.systemBot;
  return {
    models,
    systemBot: {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : b.enabled,
      name: (str(s.name, 40) === OLD_NAME ? BOT_NAME : str(s.name, 40)) || b.name || BOT_NAME,
      autonomy: AUTONOMY.includes(s.autonomy) ? s.autonomy : b.autonomy,
      events,
      idleHours: int(s.idleHours, b.idleHours ?? d.idleHours, 1, 24 * 30),
      debounceSeconds: int(s.debounceSeconds, b.debounceSeconds ?? d.debounceSeconds, 0, 3600),
      budgetPerDay: int(s.budgetPerDay, b.budgetPerDay ?? d.budgetPerDay, 0, 200),
      pauseMinutes: int(s.pauseMinutes, b.pauseMinutes ?? d.pauseMinutes, 0, 24 * 60),
      dedupeDays: int(s.dedupeDays, b.dedupeDays ?? d.dedupeDays, 0, 365),
      minConfidence: int(s.minConfidence, b.minConfidence ?? d.minConfidence, 0, 100),
      quietHours: quiet,
      pushBudget: pushBudget(input.systemBot?.pushBudget, base.systemBot?.pushBudget),
    },
  };
}

/** Whether `date` (local time) falls into quiet hours `{ from, to }`; the window may cross midnight. */
export function inQuietHours(quiet, date = new Date()) {
  if (!quiet) return false;
  const min = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const now = date.getHours() * 60 + date.getMinutes();
  const from = min(quiet.from);
  const to = min(quiet.to);
  if (from === to) return false;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

export class Settings {
  constructor(dir, { onChange = () => {} } = {}) {
    this.file = path.join(dir, 'settings.json');
    this.onChange = onChange;
    fs.mkdirSync(dir, { recursive: true });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first start */ }
    this.data = normalize(saved);
  }

  get models() { return this.data.models; }
  get systemBot() { return this.data.systemBot; }

  /** Merges a partial change (PUT /api/settings) and saves; returns the full settings. */
  update(patch) {
    const before = this.data;
    this.data = normalize(patch, this.data);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
    this.onChange(this.data, before);
    return this.data;
  }
}
