// One push decision per event. Device preferences are checked again for each entry at delivery.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inQuietHours } from './settings.mjs';

const DEDUPE_MS = 24 * 3600e3;
const AWAY_STALE_MS = 30 * 60e3;
const BUSY_STALE_MS = 24 * 3600e3;
const BUSY_MAX = 50;
const SESSIONS_MAX = 500;
export const TYPES = ['info', 'ask', 'digest', 'done'];
const toMs = (value) => typeof value === 'string' ? Date.parse(value) : Number.isFinite(value) ? value : NaN;
const label = (event) => event.category === 'done' ? event.title : event.body || event.title;
const deviceId = (sub) => crypto.createHash('sha256').update(JSON.stringify([sub.deviceKey, sub.endpoint])).digest('hex');

export class PushGate {
  constructor(dir, { settings, push, postsToday, badge, summary, canReceive = () => true, now = Date.now }) {
    Object.assign(this, { settings, push, postsToday, badge, summary, canReceive, now });
    this.file = path.join(dir, 'push-gate.json');
    this.inFlight = new Set();
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!Array.isArray(this.data?.held) || !this.data.keys || !this.data.sessions || !this.data.availability) {
        throw new Error('Invalid push queue');
      }
    }
    catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn('Cannot load push queue, preserving damaged file');
        fs.renameSync(this.file, this.file + '.bad-' + Date.now());
      }
      this.data = { held: [], availability: {}, keys: {}, sessions: {} };
    }
    this.pending = Promise.resolve();
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  scriptCount() {
    const today = new Date(this.now()).toDateString();
    return (this.data.day === today ? this.data.count : 0) + Number(this.reserved === today);
  }

  decide(event, meta, key) {
    if (event.category === 'approval' || event.urgent || meta.urgent || meta.type === 'ask') return 'immediate';
    if (meta.quiet || (key && (this.inFlight.has(key) || this.now() - this.data.keys[key] < DEDUPE_MS))) return 'drop';
    if (!this.settings().limitPush || !meta.limited) return 'send';
    return this.reason(meta.paid) ? 'hold' : 'send';
  }

  remember(key) {
    if (!key) return;
    for (const [name, time] of Object.entries(this.data.keys)) {
      if (this.now() - time >= DEDUPE_MS) delete this.data.keys[name];
    }
    this.data.keys[key] = this.now();
  }

  reason(paid) {
    const settings = this.settings();
    if (!settings.limitPush) return null;
    const { busy, away } = this.data.availability;
    const now = this.now();
    if (settings.holdBusy && busy && now - busy.at < BUSY_STALE_MS &&
      busy.blocks.some(({ from, to }) => from <= now && now < to)) return 'busy';
    if (settings.holdAway && away?.away && now - away.at < AWAY_STALE_MS) return 'away';
    if (!paid && this.postsToday() + this.scriptCount() >= settings.budgetPerDay) return 'budget';
    return null;
  }

  targets(event, includeVisible = false) {
    return this.push.targets(event, { includeQuiet: true, includeVisible })
      .filter((sub) => this.canReceive(event, this.push.holderOf(sub.deviceKey)));
  }

  send(event, includeQuiet = false) {
    return this.push.notify(event, {
      includeQuiet,
      evFor: (message, holder) => this.canReceive(message, holder) ? { ...message, badge: this.badge(holder) } : null,
    });
  }

  async offer(event, meta = {}) {
    const key = meta.stateKey && JSON.stringify([meta.group, meta.stateKey, event.about?.people?.toSorted(), event.about?.sessionId]);
    const decision = this.decide(event, meta, key);
    if (decision === 'drop' || !this.push) return;
    if (decision === 'immediate') {
      // Transport priority also covers ordinary questions. Only explicit urgency overrides quiet hours.
      return this.send({ ...event, urgent: true }, meta.urgent === true);
    }
    if (!meta.limited || !this.settings().limitPush) {
      if (key) this.inFlight.add(key);
      try {
        const sent = await this.send(event);
        if (key && sent) { this.remember(key); this.save(); }
        return sent;
      } finally { this.inFlight.delete(key); }
    }
    const devices = this.targets(event).map(deviceId);
    if (!devices.length) return;
    const entry = { id: crypto.randomUUID(), event, devices, paid: !!meta.paid, why: this.reason(meta.paid) };
    this.remember(key);
    this.data.held.push(entry);
    this.save();
    if (decision === 'send') return this.tick(entry.id);
  }

  // Serialize retries and budget accounting. Immediate pushes never wait behind this queue.
  tick(only, force = false, holder) {
    const run = this.pending.then(() => this.release(only, force, holder));
    this.pending = run.catch(() => {});
    return run;
  }

  async release(only, force, holder) {
    if (!this.push || !this.data.held.length) return only ? null : false;
    const batches = new Map();
    const entries = this.data.held.filter((entry) => !only || (entry.id === only && (!holder || this.canReceive(entry.event, holder))));
    if (only && !entries.length) return null;
    const active = new Map(this.push.subs.map((sub) => [deviceId(sub), this.push.holderOf(sub.deviceKey)]));
    for (const entry of entries) {
      // Retire vanished endpoints after partial delivery. If nobody received the push,
      // keep it for a replacement subscription. Disabled categories wait for re-enabling.
      entry.devices = entry.devices.filter((id) => active.has(id) && this.canReceive(entry.event, active.get(id)));
      if (!entry.devices.length && !entry.delivered) {
        entry.devices = this.targets(entry.event, true).map(deviceId);
      }
      entry.why = !force && this.reason(entry.paid);
      if (entry.why) continue;
      if (entry.event.category === 'systemBot' && inQuietHours(this.settings().quietHours, new Date(this.now()))) {
        entry.why = 'quiet';
        continue;
      }
      entry.why = 'unavailable';
      for (const sub of this.targets(entry.event, force)) {
        if (!entry.devices.includes(deviceId(sub))) continue;
        if (this.push.quiet(sub)) { entry.why = 'quiet'; continue; }
        if (!batches.has(sub)) batches.set(sub, []);
        batches.get(sub).push(entry);
      }
    }
    const delivered = new Set();
    if (!force && this.settings().limitPush && [...batches.values()].some((batch) => batch.some((entry) => !entry.paid))) {
      this.reserved = new Date(this.now()).toDateString();
    }
    await Promise.all([...batches].map(async ([sub, batch]) => {
      const event = batch.length === 1 ? batch[0].event : {
        title: this.summary(batch.length), body: batch.map(({ event }) => label(event)).join(' · ').slice(0, 160),
        url: '#/inbox', tag: 'push-held', ttl: 86400,
      };
      try {
        if (!await this.push.sendOne(sub, { ...event, badge: this.badge(this.push.holderOf(sub.deviceKey)) })) return;
      } catch (error) { console.warn('push', error.message); return; }
      for (const entry of batch) {
        entry.devices = entry.devices.filter((id) => id !== deviceId(sub));
        entry.delivered = true;
        delivered.add(entry);
      }
    })).finally(() => { this.reserved = null; });
    if (!force && this.settings().limitPush && [...delivered].some((entry) => !entry.paid)) {
      this.data.count = this.scriptCount() + 1;
      this.data.day = new Date(this.now()).toDateString();
    }
    for (const entry of delivered) entry.paid = true;
    this.data.held = this.data.held.filter((entry) => !entry.delivered || entry.devices.length);
    this.save();
    return delivered.size > 0;
  }

  status(holder) {
    return {
      held: this.data.held.filter(({ event }) => !holder || this.canReceive(event, holder)).map(({ id, event, why }) => ({ id, title: label(event), why: why || 'unavailable' })),
      marks: holder ? undefined : Object.fromEntries(Object.keys(this.data.sessions).map((id) => [id, this.session(id)])),
    };
  }

  markSession(id, { quiet, type, urgent } = {}) {
    if (!id || (quiet == null && type == null && urgent == null)) return null;
    const m = { quiet: !!quiet, type: TYPES.includes(type) ? type : 'info', urgent: !!urgent, at: this.now() };
    this.data.sessions[id] = m;
    const ids = Object.keys(this.data.sessions);
    if (ids.length > SESSIONS_MAX) for (const k of ids.sort((a, b) => this.data.sessions[a].at - this.data.sessions[b].at).slice(0, ids.length - SESSIONS_MAX)) delete this.data.sessions[k];
    this.save();
    return this.session(id);
  }

  /** The mark of a session ({ quiet, type, urgent }) or null for the user's own sessions. */
  session(id) {
    const m = id && this.data.sessions[id];
    return m ? { quiet: m.quiet, type: m.type, urgent: m.urgent } : null;
  }

  clearSession(id) {
    if (!this.data.sessions[id]) return;
    delete this.data.sessions[id];
    this.save();
  }

  setAvailability({ busy, away } = {}) {
    const now = this.now();
    if (Array.isArray(busy)) {
      const blocks = busy.map((b) => ({ from: toMs(b?.from), to: toMs(b?.to) })).filter((b) => Number.isFinite(b.from) && Number.isFinite(b.to) && b.to > b.from && b.to > now)
        .sort((a, b) => a.from - b.from).slice(0, BUSY_MAX);
      this.data.availability.busy = { at: now, blocks };
    }
    if (typeof away === 'boolean') this.data.availability.away = { at: now, away };
    this.save();
    return this.data.availability;
  }
}
