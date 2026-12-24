// The device store (src/devices.mjs): codes expire and can be cancelled, names are cleaned and kept apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Devices, DeviceConnections, cleanName, MAX_OPEN_CODES, NAME_MAX } from '../src/devices.mjs';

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
