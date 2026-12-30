// The device store (src/devices.mjs): codes expire and can be cancelled, names are cleaned and kept apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Devices, DeviceConnections, cleanName, managesDevices, ownsAccess, MAX_OPEN_CODES, NAME_MAX } from '../src/devices.mjs';

const store = () => new Devices(fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-devices-')));

test('an expired code cannot be redeemed, is not open and no longer opens the gateway window', () => {
  const d = store();
  const { id, code } = d.pairingCode({ by: 'Phone' });
  assert.equal(d.pairingOpen(), true);
  for (const c of d.codes.values()) c.expiresAt = Date.now() - 1;
  assert.equal(d.codeOpen(id), false);
  assert.equal(d.pairingOpen(), false);
  assert.equal(d.redeem(code, { name: 'x', remote: true }), null);
});

test('a redeemed code is gone; the new device records who added it', () => {
  const d = store();
  const { id, code } = d.pairingCode({ by: 'Phone' });
  const dev = d.redeem(code, { name: 'Tablet', remote: true });
  assert.equal(dev.pairingId, id);
  assert.equal(d.get(dev.id).addedBy, 'Phone');
  assert.equal(d.get(dev.id).hash, undefined);
  assert.equal(d.redeem(code, { name: 'again', remote: true }), null);
  assert.equal(d.cancelCode(id), false);
});

test(`at most ${MAX_OPEN_CODES} open codes; cancelling frees a slot`, () => {
  const d = store();
  const ids = Array.from({ length: MAX_OPEN_CODES }, () => d.pairingCode().id);
  assert.throws(() => d.pairingCode(), (e) => e.status === 429);
  assert.equal(d.cancelCode(ids[0]), true);
  assert.ok(d.pairingCode().id);
});

test('names: control characters and runs of spaces out, trimmed, capped; duplicates numbered', () => {
  assert.equal(cleanName('  a\u0000b\n\tc  '), 'a b c');
  assert.equal(cleanName('\u202eevil'), 'evil');
  assert.equal([...cleanName('ä'.repeat(100))].length, NAME_MAX);
  const d = store();
  assert.equal(d.issue({ name: 'Phone', via: 'pairing' }).name, 'Phone');
  assert.equal(d.issue({ name: 'phone', via: 'pairing' }).name, 'phone 2');
  assert.equal(d.issue({ name: '', via: 'pairing' }).name, 'Device');
  const long = 'x'.repeat(NAME_MAX);
  d.issue({ name: long, via: 'pairing' });
  const second = d.issue({ name: long, via: 'pairing' }).name;
  assert.equal(second.length, NAME_MAX);
  assert.match(second, / 2$/);
});

test('rename validates; revokeOthers keeps one', () => {
  const d = store();
  const a = d.issue({ name: 'A', via: 'pairing' });
  const b = d.issue({ name: 'B', via: 'pairing' });
  assert.equal(d.rename(a.id, ' New  name ').name, 'New name');
  assert.throws(() => d.rename(a.id, '  '), (e) => e.status === 400);
  assert.throws(() => d.rename(a.id, 'x'.repeat(NAME_MAX + 1)), (e) => e.status === 400);
  assert.throws(() => d.rename('nope', 'x'), (e) => e.status === 404);
  assert.deepEqual(d.revokeOthers(a.id), [b.id]);
  assert.deepEqual(d.list().map((x) => x.id), [a.id]);
  assert.equal(d.revoke('nope'), false);
});

test('DeviceConnections.cut ends a device\'s open requests but the one that removes it', () => {
  const conns = new DeviceConnections();
  const mk = () => {
    const req = new EventEmitter();
    const res = new EventEmitter();
    req.socket = { destroyed: false, destroy() { this.destroyed = true; } };
    res.destroy = () => { res.destroyed = true; res.emit('close'); };
    return { req, res };
  };
  const a = mk(); const b = mk(); const other = mk();
  conns.track('dev1', a.req, a.res);
  conns.track('dev1', b.req, b.res);
  conns.track('dev2', other.req, other.res);
  assert.equal(conns.cut('dev1', b.res), 1);
  assert.equal(a.res.destroyed, true);
  assert.equal(a.req.socket.destroyed, true);
  assert.equal(b.res.destroyed, undefined);
  assert.equal(conns.count('dev2'), 1);
  b.res.emit('close');
  assert.equal(conns.count('dev1'), 0);
});

test('codes remember the minting device; removal cancels only that device\'s codes', () => {
  const d = store();
  const a = d.issue({ name: 'A', via: 'pairing', remote: true });
  const b = d.issue({ name: 'B', via: 'pairing', remote: true });
  const ca = d.pairingCode({ by: 'A', byDevice: a.id });
  const cb = d.pairingCode({ by: 'B', byDevice: b.id });
  const host = d.pairingCode({ by: null });
  assert.deepEqual(d.cancelCodesOf([a.id]), [ca.id]);
  assert.equal(d.codeOpen(ca.id), false);
  assert.equal(d.codeOpen(cb.id), true);
  assert.deepEqual(d.cancelCodesWhere((id) => id !== b.id), []); // the host's code has no device
  assert.deepEqual(d.cancelCodesWhere(() => true), [cb.id]);
  assert.equal(d.codeOpen(host.id), true);
});

test('redeem refuses a code whose minting device is gone or expired', () => {
  const d = store();
  const a = d.issue({ name: 'A', via: 'pairing', remote: true });
  const gone = d.pairingCode({ by: 'A', byDevice: a.id });
  const expired = d.pairingCode({ by: 'A', byDevice: a.id });
  d.items.find((x) => x.id === a.id).expiresAt = Date.now() - 1;
  assert.equal(d.redeem(expired.code, { name: 'x', remote: true }), null);
  d.revoke(a.id);
  assert.equal(d.redeem(gone.code, { name: 'x', remote: true }), null);
  assert.equal(d.list().length, 0);
});

test('pairing the same iroh id again reports the record it replaces', () => {
  const d = store();
  const first = d.issue({ name: 'P', via: 'iroh', remote: true, irohId: 'f'.repeat(64) });
  assert.deepEqual(first.replaced, []);
  const again = d.issue({ name: 'P', via: 'iroh', remote: true, irohId: 'f'.repeat(64) });
  assert.deepEqual(again.replaced, [first.id]);
  assert.deepEqual(d.list().map((x) => x.id), [again.id]);
});

test('renew: only a valid device with fewer than 30 days left, to now + 90 days; never an expired one', () => {
  const d = store();
  const a = d.issue({ name: 'A', via: 'pairing', remote: true });
  const rec = d.items.find((x) => x.id === a.id);
  const now = Date.now();
  assert.equal(d.renew(a.id, now), false); // fresh: 90 days left
  rec.expiresAt = now + 31 * 86400e3;
  assert.equal(d.renew(a.id, now), false);
  rec.expiresAt = now + 29 * 86400e3;
  assert.equal(d.renew(a.id, now), true);
  assert.equal(rec.expiresAt, now + 90 * 86400e3);
  assert.equal(JSON.parse(fs.readFileSync(d.file, 'utf8'))[0].expiresAt, now + 90 * 86400e3);
  rec.expiresAt = now - 1;
  assert.equal(d.renew(a.id, now), false);
  assert.equal(rec.expiresAt, now - 1);
  assert.equal(d.renew('nope', now), false);
});

test('who may open access beyond the login (ADR 0054): the user and the box owner, never tools or colleagues', () => {
  for (const via of ['device', 'iroh', 'token']) assert.equal(ownsAccess({ via }), true, via);
  assert.equal(ownsAccess({ via: 'proxy', user: 'owner', member: null }), true);
  // A colleague who shares the box (X-Agentbox-Member), the board tools' and the system bot's tokens: no.
  assert.equal(ownsAccess({ via: 'proxy', user: 'owner', member: 'Kim' }), false);
  // A box that knows its people (ADR 0053): the role decides, not the rights; there is no X-Agentbox-Member then.
  assert.equal(ownsAccess({ via: 'proxy', user: 'owner', who: { id: 'p1', role: 'owner' } }), true);
  for (const role of ['admin', 'member', 'viewer', 'custom']) assert.equal(ownsAccess({ via: 'proxy', user: 'owner', who: { id: 'p2', role, rights: ['apps.manage', 'box.manage'] } }), false, role);
  for (const via of ['mcp', 'system-bot', 'notify']) assert.equal(ownsAccess({ via }), false, via);
  // A cookie request from another page: no, whoever it is.
  assert.equal(ownsAccess({ via: 'device' }, true), false);
  // Device management itself stays as ADR 0048 has it: the proxy's user does not manage devices here.
  assert.equal(managesDevices({ via: 'proxy', user: 'owner' }), false);
});
