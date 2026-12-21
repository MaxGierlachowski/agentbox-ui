// paseoHomeOwnership (server/plugins/paseo/host/paseo-setup.mjs): whether $PASEO_HOME on this machine is
// readable and belongs to this process's own user, so the Settings checks know when they may trust a local
// file read (paseoPlugins) and when the daemon genuinely runs under another OS user (the daemon connects
// fine over ws://, but its home is not ours to read).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paseoHomeOwnership } from '../plugins/paseo/host/paseo-setup.mjs';

test('readable and owned by us: sameUser true, reachable true', () => {
  const stat = () => ({ uid: 501 });
  const r = paseoHomeOwnership('/home/u/.paseo', { stat, uid: 501 });
  assert.deepEqual(r, { reachable: true, sameUser: true, code: null });
});

test('readable but owned by another uid: sameUser false (still reachable: we could stat it)', () => {
  const stat = () => ({ uid: 999 });
  const r = paseoHomeOwnership('/home/other/.paseo', { stat, uid: 501 });
  assert.deepEqual(r, { reachable: true, sameUser: false, code: null });
});

test('ENOENT (nothing there at all): our own user, genuinely not installed — not a different-user case', () => {
  const stat = () => { throw Object.assign(new Error('no such file'), { code: 'ENOENT' }); };
  const r = paseoHomeOwnership('/home/u/.paseo', { stat, uid: 501 });
  assert.deepEqual(r, { reachable: false, sameUser: true, code: 'ENOENT' });
});

test('EACCES (permission denied, e.g. the daemon\'s home is 0700 under another OS user): not ours', () => {
  const stat = () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }); };
  const r = paseoHomeOwnership('/home/other/.paseo', { stat, uid: 501 });
  assert.deepEqual(r, { reachable: false, sameUser: false, code: 'EACCES' });
});

test('uid unavailable (e.g. Windows, no process.getuid): trusts the file read like before', () => {
  const stat = () => ({ uid: 999 });
  const r = paseoHomeOwnership('/home/u/.paseo', { stat, uid: null });
  assert.deepEqual(r, { reachable: true, sameUser: true, code: null });
});
