// Sliding expiry (ADR 0048): a used device keeps its access. A request of a still valid device with fewer than 30
// days left moves its expiry to now + 90 days; a cookie device also gets its cookie again (same value, new
// Max-Age), on JSON answers and on the event stream alike, never over a Set-Cookie of the route itself and never
// for a device the same request removes. Expired devices stay refused. Devices are seeded into devices.json.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer } from './helpers/server.mjs';
import { fakeIrohGateway } from './helpers/fake-iroh-gateway.mjs';

const DAY = 86400 * 1000;
const NOW = Date.now();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const seed = [];
/** A seeded device expiring `days` from now; returns its cookie header (or iroh header). */
function device(id, days, { iroh = null } = {}) {
  const secret = `secret-${id}`;
  seed.push({ id, name: `Device ${id}`, via: iroh ? 'iroh' : 'pairing', remote: true, irohId: iroh, hash: sha(secret), createdAt: NOW - 80 * DAY, lastSeen: NOW - DAY, expiresAt: NOW + days * DAY });
  return iroh ? { 'X-Iroh-Remote-Id': iroh } : { Cookie: `hk_device=${id}.${secret}` };
}
const SOON = device('a00000000001', 10);
const FAR = device('a00000000002', 60);
const EXPIRED = device('a00000000003', -1);
const STREAM = device('a00000000004', 10);
const LOGOUT = device('a00000000005', 10);
const SELF = device('a00000000006', 10);
const IROH_SOON = device('a00000000007', 10, { iroh: 'b'.repeat(64) });
const IROH_FAR = device('a00000000008', 60, { iroh: 'c'.repeat(64) });
const IROH_EXPIRED = device('a00000000009', -1, { iroh: 'd'.repeat(64) });

let srv;
const TOKEN = 'test-board-token-0123456789';
const HOST = { Authorization: `Bearer ${TOKEN}` };
const expiryOf = async (id) => (await (await fetch(`${srv.base}/api/devices`, { headers: HOST })).json()).devices.find((d) => d.id === id)?.expiresAt;
const maxAge = (setCookie) => Number((/Max-Age=(\d+)/.exec(setCookie || '') || [])[1]);

before(async () => {
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_REMOTE: 'iroh', IROH_GATEWAY_BIN: fakeIrohGateway(), IROH_ADMIN_PORT: '1' }, { data: { 'devices.json': seed } });
});
after(() => srv?.stop());

test('a cookie device below 30 days left: expiry moves to now + 90 days, persisted, cookie re-sent with the same value', async () => {
  const live = await fetch(`${srv.base}/api/events`, { headers: HOST });
  const reader = live.body.getReader();
  const r = await fetch(`${srv.base}/api/sessions`, { headers: SOON });
  assert.equal(r.status, 200);
  const exp = await expiryOf('a00000000001');
  assert.ok(exp > Date.now() + 89 * DAY && exp <= Date.now() + 90 * DAY, String(exp));
  const sc = r.headers.get('set-cookie');
  assert.match(sc, /^hk_device=a00000000001\.secret-a00000000001;/);
  assert.match(sc, /HttpOnly; SameSite=Strict/);
  // The cookie lives at least as long as the record.
  assert.ok(Date.now() + maxAge(sc) * 1000 >= exp - 1000, `${maxAge(sc)} vs ${exp}`);
  // Every device's list learns the new expiry.
  let text = '';
  const end = Date.now() + 3000;
  while (!/event: devices/.test(text) && Date.now() < end) text += Buffer.from((await reader.read()).value || []).toString();
  await reader.cancel();
  assert.match(text, /event: devices/);
  // A second request does not renew again (now 90 days left).
  const again = await fetch(`${srv.base}/api/sessions`, { headers: SOON });
  assert.equal(again.headers.get('set-cookie'), null);
  assert.equal(await expiryOf('a00000000001'), exp);
  // Persisted: the record survives a restart with its new expiry.
  await srv.restart();
  assert.equal(await expiryOf('a00000000001'), exp);
});

test('above the threshold nothing changes (cookie and iroh)', async () => {
  const before = await expiryOf('a00000000002');
  const r = await fetch(`${srv.base}/api/sessions`, { headers: FAR });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal(await expiryOf('a00000000002'), before);
  const ib = await expiryOf('a00000000008');
  assert.equal((await fetch(`${srv.base}/api/sessions`, { headers: IROH_FAR })).status, 200);
  assert.equal(await expiryOf('a00000000008'), ib);
});

test('an iroh device below the threshold: the record is renewed, no cookie', async () => {
  const r = await fetch(`${srv.base}/api/sessions`, { headers: IROH_SOON });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.ok(await expiryOf('a00000000007') > Date.now() + 89 * DAY);
});

test('an expired device stays refused and is not revived', async () => {
  for (const [h, id] of [[EXPIRED, 'a00000000003'], [IROH_EXPIRED, 'a00000000009']]) {
    const before = await expiryOf(id);
    const r = await fetch(`${srv.base}/api/sessions`, { headers: h });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(await expiryOf(id), before);
    assert.ok(before < Date.now());
  }
});

test('the event stream carries the renewed cookie', async () => {
  const ac = new AbortController();
  const r = await fetch(`${srv.base}/api/events`, { headers: STREAM, signal: ac.signal });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/event-stream/);
  assert.match(r.headers.get('set-cookie'), /^hk_device=a00000000004\.secret-a00000000004;.*Max-Age=77\d{5}/);
  ac.abort();
});

test('logout still clears the cookie (no renewed cookie over it)', async () => {
  const r = await fetch(`${srv.base}/api/logout`, { method: 'POST', headers: LOGOUT });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /^hk_device=;.*Max-Age=0/);
  assert.equal(await expiryOf('a00000000005'), undefined);
});

test('removing the current device clears the cookie and gets no renewed cookie', async () => {
  const r = await fetch(`${srv.base}/api/devices/a00000000006`, { method: 'DELETE', headers: SELF });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /^hk_device=;.*Max-Age=0/);
  assert.equal((await fetch(`${srv.base}/api/sessions`, { headers: SELF })).status, 401);
});
