// Paired devices for remote access: each gets a random secret, stored only as a SHA-256 hash in
// data/devices.json, and sent back as an HttpOnly cookie. Pairing codes are single-use and live 10 minutes,
// in memory only; at most MAX_OPEN_CODES are open at a time and each can be cancelled by its id (ADR 0048).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_AGE_S = 90 * 86400;
// Sliding expiry (ADR 0048): a device that is used keeps its access. When fewer than RENEW_BELOW_MS are left, an
// authenticated request moves expiresAt to now + 90 days. That happens at most every 60 days per device, so it is
// at most once a day by construction. An expired device is never revived; an unused one still ends after 90 days.
export const RENEW_BELOW_MS = 30 * 86400 * 1000;
export const DEVICE_MAX_AGE_S = MAX_AGE_S;
export const PAIR_TTL_MS = 10 * 60 * 1000;
/** Open pairing codes at a time (each opens the iroh gateway to everyone while it lives). */
export const MAX_OPEN_CODES = 3;
/** Longest device name, in characters. */
export const NAME_MAX = 60;

// Who may manage devices (ADR 0048): a paired device (iroh identity or device cookie) or the board token.
// Never the MCP or system-bot tokens (they are tools, not the user), nor the proxy's user (the proxy owns devices).
export const managesDevices = (auth) => auth.via === 'device' || auth.via === 'iroh' || auth.via === 'token';
// Who may open access to this machine beyond its own login, e.g. pair the Paseo app (ADR 0054): whoever manages
// devices, and in proxy mode the box's owner: on a box that knows its people (ADR 0053) the person with the role owner,
// before that the proxy's user without X-Agentbox-Member, i.e. no colleague sharing the box. Never the MCP or system-bot tokens. `foreign`: a cookie request from another page (server.mjs foreignOrigin).
export const ownsAccess = (auth, foreign = false) => !foreign && (managesDevices(auth) || (auth.via === 'proxy' && (auth.who ? auth.who.role === 'owner' : !auth.member)));
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const err = (message, status) => Object.assign(new Error(message), { status });

/**
 * A device name as stored: control characters out, whitespace collapsed, trimmed, at most NAME_MAX
 * characters. Returns '' for a name with nothing left.
 */
export function cleanName(name) {
  // eslint-disable-next-line no-control-regex
  return [...String(name ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
}

export class Devices {
  constructor(dir) {
    this.file = path.join(dir, 'devices.json');
    fs.mkdirSync(dir, { recursive: true });
    try { this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.items = []; }
    // code hash -> { id, expiresAt, by, byDevice }: byDevice = the minting device's id (null: host or board token).
    this.codes = new Map();
  }

  save() {
    fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), { mode: 0o600 });
  }

  /** `name`, or `name 2`, `name 3` … when another device already has it, so two phones of one kind differ. */
  uniqueName(name, exceptId = null) {
    const base = cleanName(name) || 'Device';
    const taken = new Set(this.items.filter((x) => x.id !== exceptId).map((x) => x.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const candidate = `${[...base].slice(0, NAME_MAX - suffix.length).join('').trim()}${suffix}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  // irohId: the device's verified iroh endpoint id (X-Iroh-Remote-Id); such devices need no cookie.
  // `replaced`: ids of older records of the same iroh identity this one replaces (the caller ends their access).
  issue({ name, via, remote, irohId = null, addedBy = null }) {
    const id = crypto.randomBytes(6).toString('hex');
    const secret = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const replaced = irohId ? this.items.filter((x) => x.irohId === irohId).map((x) => x.id) : [];
    if (irohId) this.items = this.items.filter((x) => x.irohId !== irohId);
    const item = { id, name: this.uniqueName(name), via, remote: !!remote, irohId, hash: hash(secret), createdAt: now, lastSeen: now, expiresAt: now + MAX_AGE_S * 1000, ...(addedBy ? { addedBy } : {}) };
    this.items.push(item);
    this.save();
    return { id, cookie: `${id}.${secret}`, maxAgeS: MAX_AGE_S, name: item.name, replaced };
  }

  verify(cookie) {
    const [id, secret] = String(cookie || '').split('.');
    if (!id || !secret) return null;
    const d = this.items.find((x) => x.id === id);
    if (!d || d.expiresAt < Date.now()) return null;
    const a = Buffer.from(d.hash, 'hex');
    const b = Buffer.from(hash(secret), 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    if (Date.now() - d.lastSeen > 60000) { d.lastSeen = Date.now(); this.save(); }
    return d;
  }

  verifyIroh(irohId) {
    if (!/^[0-9a-f]{64}$/.test(String(irohId || ''))) return null;
    const d = this.items.find((x) => x.irohId === irohId && x.expiresAt > Date.now());
    if (d && Date.now() - d.lastSeen > 60000) { d.lastSeen = Date.now(); this.save(); }
    return d || null;
  }

  /**
   * Renews a still valid device whose expiry is less than RENEW_BELOW_MS away: expiresAt = now + 90 days,
   * persisted. Returns true when it changed. Never touches an expired or unknown device.
   */
  renew(id, now = Date.now()) {
    const d = this.items.find((x) => x.id === id);
    if (!d || d.expiresAt <= now || d.expiresAt - now >= RENEW_BELOW_MS) return false;
    d.expiresAt = now + MAX_AGE_S * 1000;
    this.save();
    return true;
  }

  irohIds() {
    return this.items.filter((x) => x.irohId && x.expiresAt > Date.now()).map((x) => x.irohId);
  }

  pruneCodes() {
    const now = Date.now();
    for (const [k, c] of this.codes) if (c.expiresAt < now) this.codes.delete(k);
  }

  pairingOpen() {
    this.pruneCodes();
    return this.codes.size > 0;
  }

  get(id) {
    const d = this.items.find((x) => x.id === id);
    if (!d) return null;
    const { hash: _h, ...rest } = d;
    return rest;
  }

  /** Removes a device; true if there was one. */
  revoke(id) {
    const before = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length === before) return false;
    this.save();
    return true;
  }

  /** Removes every device but `keepId` (none: all of them); returns the removed ids. */
  revokeOthers(keepId) {
    const gone = this.items.filter((x) => x.id !== keepId).map((x) => x.id);
    if (!gone.length) return [];
    this.items = this.items.filter((x) => x.id === keepId);
    this.save();
    return gone;
  }

  /** Renames a device; throws 400 for an empty name, 404 for an unknown device. Returns the device. */
  rename(id, name) {
    const d = this.items.find((x) => x.id === id);
    if (!d) throw err('device not found', 404);
    if (typeof name !== 'string') throw err('name must be a string', 400);
    const clean = cleanName(name);
    if (!clean) throw err('name must not be empty', 400);
    if ([...name.trim()].length > NAME_MAX) throw err(`name is longer than ${NAME_MAX} characters`, 400);
    d.name = clean;
    this.save();
    return this.get(id);
  }

  list() {
    return this.items.map(({ hash: _h, ...rest }) => rest);
  }

  /**
   * A new single-use code. `by`: who asked for it (a device's name or "host"), for the note to the other
   * devices when it is redeemed. Throws 429 when MAX_OPEN_CODES are open already.
   */
  pairingCode({ by = null, byDevice = null } = {}) {
    this.pruneCodes();
    if (this.codes.size >= MAX_OPEN_CODES) throw err(`at most ${MAX_OPEN_CODES} pairing codes can be open at a time; cancel one or wait until one expires`, 429);
    const code = crypto.randomBytes(16).toString('base64url');
    const id = crypto.randomBytes(8).toString('hex');
    const expiresAt = Date.now() + PAIR_TTL_MS;
    this.codes.set(hash(code), { id, expiresAt, by, byDevice });
    return { id, code, expiresAt };
  }

  /** Invalidates one open code by its id (not the code itself); true if it was open. */
  cancelCode(id) {
    for (const [k, c] of this.codes) if (c.id === id) { this.codes.delete(k); return true; }
    return false;
  }

  /**
   * Cancels every open code minted by a device for which `minted(deviceId)` is true (codes of the host or the
   * board token have no device and are never matched). Returns the cancelled codes' ids. Called whenever a
   * device is removed, so a removed device cannot come back in through a code it opened beforehand.
   */
  cancelCodesWhere(minted) {
    const gone = [];
    for (const [k, c] of this.codes) if (c.byDevice && minted(c.byDevice)) { this.codes.delete(k); gone.push(c.id); }
    return gone;
  }

  /** Cancels the open codes minted by these devices; returns the cancelled codes' ids. */
  cancelCodesOf(deviceIds) {
    const ids = new Set(deviceIds);
    return this.cancelCodesWhere((d) => ids.has(d));
  }

  /** Whether a code with this id is still open. */
  codeOpen(id) {
    this.pruneCodes();
    for (const c of this.codes.values()) if (c.id === id) return true;
    return false;
  }

  redeem(code, { name, remote, irohId = null }) {
    const h = hash(String(code || ''));
    const c = this.codes.get(h);
    if (!c || c.expiresAt < Date.now()) return null;
    this.codes.delete(h);
    // The device that minted it must still be paired and valid (removal cancels its codes too; this is the
    // second check, e.g. for a device that expired while its code was open).
    if (c.byDevice && !this.items.some((x) => x.id === c.byDevice && x.expiresAt > Date.now())) return null;
    const dev = this.issue({ name, via: irohId ? 'iroh' : 'pairing', remote, irohId, addedBy: c.by });
    return { ...dev, pairingId: c.id, by: c.by };
  }
}

/**
 * The open requests of each paired device (event streams above all), so removing a device ends them at
 * once instead of at their next reconnect. Requests without a device (board token, proxy) are not tracked.
 */
export class DeviceConnections {
  constructor() { this.byDevice = new Map(); }

  track(deviceId, req, res) {
    if (!deviceId) return;
    let set = this.byDevice.get(deviceId);
    if (!set) this.byDevice.set(deviceId, (set = new Set()));
    const entry = { req, res };
    set.add(entry);
    const drop = () => {
      set.delete(entry);
      if (!set.size && this.byDevice.get(deviceId) === set) this.byDevice.delete(deviceId);
    };
    res.once('close', drop);
    req.once('close', () => { if (res.writableEnded || res.destroyed) drop(); });
  }

  count(deviceId) { return this.byDevice.get(deviceId)?.size || 0; }

  /**
   * Ends every open request of the device (destroys its sockets) but `except` (the response that is removing
   * it, which still has to answer); returns how many it ended.
   */
  cut(deviceId, except = null) {
    const set = this.byDevice.get(deviceId);
    if (!set) return 0;
    let n = 0;
    for (const entry of [...set]) {
      if (entry.res === except) continue;
      set.delete(entry);
      n++;
      try { entry.res.destroy(); } catch { /* gone */ }
      try { entry.req.socket?.destroy(); } catch { /* gone */ }
    }
    if (!set.size) this.byDevice.delete(deviceId);
    return n;
  }
}
