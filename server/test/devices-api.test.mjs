// Device management over the API (ADR 0048): every paired device and the host may pair, rename and remove
// devices; the MCP, system-bot and notify tokens may not. Removing a device ends its open streams at once,
// drops it from the iroh allow-list and from push. iroh requests are simulated the way the gateway forwards
// them (loopback + X-Iroh-Remote-Id), with a stand-in gateway binary that announces an endpoint id.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';
import { fakeIrohGateway, gatewayAccess } from './helpers/fake-iroh-gateway.mjs';

const TOKEN = 'test-board-token-0123456789';
const NOTIFY = 'test-notify-token-0123456789';
const HOST = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
const IROH_A = 'a'.repeat(64);
const IROH_C = 'c'.repeat(64);
const IROH_D = 'd'.repeat(64);
const iroh = (id) => ({ 'X-Iroh-Remote-Id': id, 'Content-Type': 'application/json' });
let srv;

const call = (p, headers = {}, init = {}) => fetch(srv.base + p, { headers, ...init });
const json = async (p, headers, init) => { const r = await call(p, headers, init); return { status: r.status, body: await r.json().catch(() => ({})), headers: r.headers }; };
const post = (p, headers, body) => json(p, headers, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const codeOf = (link) => new URLSearchParams(link.split('#')[1]).get('pair');
const wait = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

/** The gateway admits only paired ids (or nobody): no pairing window open. */
const windowClosed = () => { const a = gatewayAccess(srv.dataDir); return a.clients !== '' || a.paths === '/__closed__'; };
const redeemAs = (id, code) => call('/api/pair/redeem', iroh(id), { method: 'POST', body: JSON.stringify({ code, name: 'Comeback' }) });
const cancelledOn = (live, id) => wait(() => live.text().includes(`event: pairing\ndata: {"id":"${id}","status":"cancelled"}`));

/** An open /api/events stream: its text so far and a promise that settles when the server ends it. */
function stream(headers) {
  const ac = new AbortController();
  let text = '';
  const ready = fetch(`${srv.base}/api/events`, { headers, signal: ac.signal }).then((res) => {
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const ended = (async () => { try { for (;;) { const { done, value } = await reader.read(); if (done) return 'ended'; text += Buffer.from(value).toString('utf8'); } } catch { return 'ended'; } })();
    return ended;
  });
  return { ended: ready, text: () => text, close: () => ac.abort() };
}

/** Mints a code as `headers` and redeems it as `as` (iroh id, or a cookie device when null). */
async function pairDevice(headers, { as = null, name } = {}) {
  const minted = await post('/api/pair', headers);
  assert.equal(minted.status, 200, JSON.stringify(minted.body));
  const r = await call('/api/pair/redeem', as ? iroh(as) : { 'Content-Type': 'application/json' }, { method: 'POST', body: JSON.stringify({ code: codeOf(minted.body.link), name }) });
  assert.equal(r.status, 200);
  const body = await r.json();
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { id: body.id, name: body.name, pairingId: minted.body.id, cookie: { Cookie: cookie, 'Content-Type': 'application/json' } };
}

before(async () => {
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_NOTIFY_TOKEN: NOTIFY, AGENTBOX_UI_REMOTE: 'iroh', IROH_GATEWAY_BIN: fakeIrohGateway(), IROH_ADMIN_PORT: '1' });
  assert.ok(await wait(async () => (await json('/api/remote', HOST)).body.remote?.endpointId, 15000), 'fake gateway did not come up');
});
after(() => srv?.stop());

test('the host mints a code: link, QR modules, an id to cancel it; the code is never logged', async () => {
  const r = await post('/api/pair', HOST);
  assert.equal(r.status, 200);
  assert.match(r.body.id, /^[0-9a-f]{16}$/);
  assert.ok(r.body.expiresAt > Date.now());
  assert.ok(r.body.qr.size >= 21);
  assert.equal(Buffer.from(r.body.qr.bits, 'base64').length, r.body.qr.size ** 2);
  assert.match(r.body.svg, /fill="#ffffff"/); // light field, also on a dark screen
  const code = codeOf(r.body.link);
  assert.ok(code.length >= 20);
  assert.equal(gatewayAccess(srv.dataDir).clients, ''); // window open while a code lives
  assert.doesNotMatch(srv.log(), new RegExp(code));
  assert.doesNotMatch(srv.log(), /#iroh=/);
  assert.equal((await json(`/api/pair/${r.body.id}`, HOST, { method: 'DELETE' })).body.cancelled, true);
});

test('remote state tells the app what it may do (pairing.manage / allowed / policy)', async () => {
  const r = await json('/api/remote', HOST);
  assert.deepEqual({ ...r.body.pairing, ttlMs: undefined }, { manage: true, policy: 'devices', allowed: true, ttlMs: undefined });
});

test('a paired iroh device pairs another device; every device learns who added what', async () => {
  const a = await pairDevice(HOST, { as: IROH_A, name: 'Phone A' });
  assert.equal(gatewayAccess(srv.dataDir).clients, IROH_A); // window closed again, A allowed
  const live = stream(HOST);
  await wait(() => /event: hello/.test(live.text()));
  const b = await pairDevice(iroh(IROH_A), { name: 'Laptop B' });
  await wait(() => /event: pairing/.test(live.text()));
  assert.match(live.text(), new RegExp(`event: pairing\\ndata: \\{"id":"${b.pairingId}","status":"paired","device":\\{"id":"${b.id}"`));
  live.close();
  const inbox = await json('/api/inbox', HOST);
  const note = inbox.body.items.find((x) => x.id === `device:${b.id}`);
  assert.ok(note, 'inbox note for the new device');
  assert.match(note.text, /Phone A/);
  assert.match(note.text, /Laptop B/);
  const list = (await json('/api/devices', b.cookie)).body;
  assert.equal(list.current, b.id);
  assert.equal(list.devices.find((d) => d.id === b.id).addedBy, 'Phone A');
});

test('two devices of one kind get told apart (name 2)', async () => {
  const x = await pairDevice(HOST, { name: 'Android · Agentbox app' });
  const y = await pairDevice(HOST, { name: 'Android · Agentbox app' });
  assert.equal(x.name, 'Android · Agentbox app');
  assert.equal(y.name, 'Android · Agentbox app 2');
});

test('rename: trimmed, validated on the server', async () => {
  const d = await pairDevice(HOST, { name: 'Tablet' });
  const ok = await json(`/api/devices/${d.id}`, iroh(IROH_A), { method: 'PATCH', body: JSON.stringify({ name: '  Kitchen   tablet \n' }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.device.name, 'Kitchen tablet');
  for (const name of ['', '   ', 42, null, 'x'.repeat(61)]) {
    const bad = await json(`/api/devices/${d.id}`, iroh(IROH_A), { method: 'PATCH', body: JSON.stringify({ name }) });
    assert.equal(bad.status, 400, JSON.stringify(name));
  }
  assert.equal((await json('/api/devices/nope', iroh(IROH_A), { method: 'PATCH', body: JSON.stringify({ name: 'x' }) })).status, 404);
});

test('removing a device ends its open event stream at once and locks it out', async () => {
  const b = await pairDevice(HOST, { name: 'Cookie device' });
  const live = stream(b.cookie);
  await wait(() => /event: hello/.test(live.text()));
  const t0 = Date.now();
  const r = await json(`/api/devices/${b.id}`, iroh(IROH_A), { method: 'DELETE' });
  assert.equal(r.status, 200);
  assert.equal(r.body.self, false);
  assert.equal(await Promise.race([live.ended, new Promise((res) => setTimeout(() => res('still open'), 2000))]), 'ended');
  assert.ok(Date.now() - t0 < 2000);
  assert.equal((await call('/api/sessions', b.cookie)).status, 401);
  assert.equal((await call('/api/events', b.cookie)).status, 401);
  assert.match(srv.log(), /ended 1 open connection/);
});

test('removing an iroh device ends its stream and takes it off the gateway allow-list', async () => {
  const c = await pairDevice(HOST, { as: IROH_C, name: 'iroh C' });
  assert.match(gatewayAccess(srv.dataDir).clients, new RegExp(IROH_C));
  const live = stream(iroh(IROH_C));
  await wait(() => /event: hello/.test(live.text()));
  assert.equal((await json(`/api/devices/${c.id}`, HOST, { method: 'DELETE' })).status, 200);
  assert.equal(await Promise.race([live.ended, new Promise((res) => setTimeout(() => res('still open'), 2000))]), 'ended');
  assert.doesNotMatch(gatewayAccess(srv.dataDir).clients, new RegExp(IROH_C));
  assert.equal((await call('/api/sessions', iroh(IROH_C))).status, 401);
  assert.equal((await json(`/api/devices/${c.id}`, HOST, { method: 'DELETE' })).status, 404);
});

test('removing the current device: answered (self), cookie cleared, then locked out', async () => {
  const d = await pairDevice(HOST, { name: 'Self' });
  const r = await json(`/api/devices/${d.id}`, d.cookie, { method: 'DELETE' });
  assert.equal(r.status, 200);
  assert.equal(r.body.self, true);
  assert.match(r.headers.get('set-cookie'), /hk_device=;.*Max-Age=0/);
  assert.equal((await call('/api/sessions', d.cookie)).status, 401);
});

// A removed (e.g. stolen) device must not get back in through a code it opened before it was removed.
test('removed via DELETE: its open code is cancelled (pairing event), redeem gets 401, the window closes', async () => {
  const IROH_E = 'e1'.repeat(32);
  const a = await pairDevice(HOST, { as: IROH_E, name: 'Stolen A' });
  const live = stream(HOST);
  await wait(() => /event: hello/.test(live.text()));
  const minted = await post('/api/pair', iroh(IROH_E));
  assert.equal(minted.status, 200);
  const hostCode = await post('/api/pair', HOST); // the host's own code is not A's and stays
  assert.equal(gatewayAccess(srv.dataDir).clients, '');
  assert.equal((await json(`/api/devices/${a.id}`, HOST, { method: 'DELETE' })).status, 200);
  assert.ok(await cancelledOn(live, minted.body.id), 'pairing cancelled event for A\'s code');
  live.close();
  assert.equal((await json(`/api/pair/${minted.body.id}`, HOST)).body.open, false);
  assert.equal((await json(`/api/pair/${hostCode.body.id}`, HOST)).body.open, true);
  await json(`/api/pair/${hostCode.body.id}`, HOST, { method: 'DELETE' });
  assert.ok(windowClosed(), JSON.stringify(gatewayAccess(srv.dataDir)));
  assert.equal((await redeemAs(IROH_E, codeOf(minted.body.link))).status, 401);
  assert.ok(windowClosed());
  assert.equal((await call('/api/sessions', iroh(IROH_E))).status, 401);
  assert.ok(!(await json('/api/devices', HOST)).body.devices.some((d) => d.name === 'Comeback'));
});

test('removed via logout: its open code is cancelled, redeem gets 401, the window closes', async () => {
  const a = await pairDevice(HOST, { name: 'Leaving A' });
  const live = stream(HOST);
  await wait(() => /event: hello/.test(live.text()));
  const minted = await post('/api/pair', a.cookie);
  assert.equal(minted.status, 200);
  assert.equal(gatewayAccess(srv.dataDir).clients, '');
  assert.equal((await post('/api/logout', a.cookie)).status, 200);
  assert.ok(await cancelledOn(live, minted.body.id));
  live.close();
  assert.ok(windowClosed(), JSON.stringify(gatewayAccess(srv.dataDir)));
  assert.equal((await redeemAs('e2'.repeat(32), codeOf(minted.body.link))).status, 401);
  assert.ok(windowClosed());
});

test('the same iroh id pairs again: the replaced record\'s open codes are cancelled and it is gone', async () => {
  const IROH_R = 'e3'.repeat(32);
  const old = await pairDevice(HOST, { as: IROH_R, name: 'Repaired' });
  const minted = await post('/api/pair', iroh(IROH_R));
  assert.equal(minted.status, 200);
  const live = stream(HOST);
  await wait(() => /event: hello/.test(live.text()));
  const fresh = await pairDevice(HOST, { as: IROH_R, name: 'Repaired' });
  assert.notEqual(fresh.id, old.id);
  assert.ok(await cancelledOn(live, minted.body.id));
  live.close();
  const ids = (await json('/api/devices', HOST)).body.devices.map((d) => d.id);
  assert.ok(ids.includes(fresh.id) && !ids.includes(old.id));
  assert.ok(windowClosed(), JSON.stringify(gatewayAccess(srv.dataDir)));
  assert.equal((await redeemAs('e4'.repeat(32), codeOf(minted.body.link))).status, 401);
  assert.equal((await json(`/api/devices/${fresh.id}`, HOST, { method: 'DELETE' })).status, 200);
});

test('cancel: the code is dead at once, the gateway window closes, other open codes stay', async () => {
  const one = await post('/api/pair', HOST);
  const two = await post('/api/pair', HOST);
  assert.equal(gatewayAccess(srv.dataDir).clients, '');
  assert.equal((await json(`/api/pair/${one.body.id}`, iroh(IROH_A), { method: 'DELETE' })).body.cancelled, true);
  assert.equal((await json(`/api/pair/${one.body.id}`, HOST)).body.open, false);
  assert.equal((await json(`/api/pair/${two.body.id}`, HOST)).body.open, true);
  assert.equal(gatewayAccess(srv.dataDir).clients, ''); // still open for the second code
  const dead = await call('/api/pair/redeem', iroh(IROH_D), { method: 'POST', body: JSON.stringify({ code: codeOf(one.body.link), name: 'x' }) });
  assert.equal(dead.status, 401);
  await json(`/api/pair/${two.body.id}`, HOST, { method: 'DELETE' });
  assert.notEqual(gatewayAccess(srv.dataDir).clients, ''); // closed: only paired ids
  assert.equal((await json('/api/pair/0123456789abcdef', HOST, { method: 'DELETE' })).body.cancelled, false);
});

test('at most 3 open codes', async () => {
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await post('/api/pair', HOST)).body.id);
  const fourth = await post('/api/pair', HOST);
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.code, 'too-many-codes');
  for (const id of ids) await json(`/api/pair/${id}`, HOST, { method: 'DELETE' });
  const again = await post('/api/pair', iroh(IROH_A));
  assert.equal(again.status, 200);
  await json(`/api/pair/${again.body.id}`, HOST, { method: 'DELETE' });
});

test('code creation is rate limited per device', async () => {
  const d = await pairDevice(HOST, { as: IROH_D, name: 'Busy' });
  let status = 0;
  for (let i = 0; i < 11; i++) {
    const r = await post('/api/pair', iroh(IROH_D));
    status = r.status;
    if (r.status === 200) await json(`/api/pair/${r.body.id}`, HOST, { method: 'DELETE' });
  }
  assert.equal(status, 429);
  const other = await post('/api/pair', HOST); // others are not affected
  assert.equal(other.status, 200);
  await json(`/api/pair/${other.body.id}`, HOST, { method: 'DELETE' });
  await json(`/api/devices/${d.id}`, HOST, { method: 'DELETE' });
});

test('the MCP, system-bot and notify tokens and anonymous callers cannot manage devices', async () => {
  const mcp = { Authorization: `Bearer ${fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim()}`, 'Content-Type': 'application/json' };
  const bot = { Authorization: `Bearer ${fs.readFileSync(path.join(srv.dataDir, 'system-bot-token'), 'utf8').trim()}`, 'Content-Type': 'application/json' };
  const notify = { Authorization: `Bearer ${NOTIFY}`, 'Content-Type': 'application/json' };
  const anyone = { 'Content-Type': 'application/json' }; // e.g. a plugin or another local process without credentials
  const target = (await json('/api/devices', HOST)).body.devices[0].id;
  const routes = [['POST', '/api/pair'], ['GET', '/api/devices'], ['DELETE', `/api/devices/${target}`], ['PATCH', `/api/devices/${target}`], ['POST', '/api/devices/remove-others'], ['DELETE', '/api/pair/0123456789abcdef']];
  for (const [who, headers, want] of [['mcp', mcp, 403], ['bot', bot, 403], ['notify', notify, 401], ['anonymous', anyone, 401]]) {
    for (const [method, p] of routes) {
      const r = await call(p, headers, { method, body: method === 'PATCH' ? JSON.stringify({ name: 'pwned' }) : undefined });
      assert.equal(r.status, want, `${who} ${method} ${p}`);
    }
  }
  assert.ok((await json('/api/devices', HOST)).body.devices.some((d) => d.id === target));
});

test('CSRF/CORS: a cookie device change from a foreign origin is refused; no CORS for foreign origins', async () => {
  const d = await pairDevice(HOST, { name: 'Browser' });
  const evil = await call('/api/pair', { ...d.cookie, Origin: 'https://evil.example' }, { method: 'POST' });
  assert.equal(evil.status, 403);
  const evilRename = await call(`/api/devices/${d.id}`, { ...d.cookie, Origin: 'https://evil.example' }, { method: 'PATCH', body: '{"name":"x"}' });
  assert.equal(evilRename.status, 403);
  const own = await post('/api/pair', { ...d.cookie, Origin: srv.base });
  assert.equal(own.status, 200);
  await json(`/api/pair/${own.body.id}`, HOST, { method: 'DELETE' });
  const pre = await call('/api/pair', { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' }, { method: 'OPTIONS' });
  assert.equal(pre.headers.get('access-control-allow-origin'), null);
});

test('remove all other devices keeps only the caller', async () => {
  const keep = await pairDevice(HOST, { name: 'Keeper' });
  const other = await pairDevice(HOST, { name: 'Other' });
  const live = stream(other.cookie);
  await wait(() => /event: hello/.test(live.text()));
  const r = await post('/api/devices/remove-others', keep.cookie);
  assert.equal(r.status, 200);
  assert.ok(r.body.removed.includes(other.id));
  assert.deepEqual(r.body.devices.map((d) => d.id), [keep.id]);
  assert.equal(await Promise.race([live.ended, new Promise((res) => setTimeout(() => res('still open'), 2000))]), 'ended');
  assert.equal(gatewayAccess(srv.dataDir).paths, '/__closed__'); // no iroh device left
  assert.equal((await call('/api/sessions', keep.cookie)).status, 200);
});

test('remove-others by a device: codes of the removed devices are cancelled, its own and the host\'s stay', async () => {
  const keep = await pairDevice(HOST, { name: 'Keeper 2' });
  const X = 'e5'.repeat(32);
  await pairDevice(HOST, { as: X, name: 'Stolen X' });
  const live = stream(HOST);
  await wait(() => /event: hello/.test(live.text()));
  const xCode = await post('/api/pair', iroh(X));
  const kCode = await post('/api/pair', keep.cookie);
  const hCode = await post('/api/pair', HOST);
  assert.equal((await post('/api/devices/remove-others', keep.cookie)).status, 200);
  assert.ok(await cancelledOn(live, xCode.body.id));
  live.close();
  assert.equal((await json(`/api/pair/${xCode.body.id}`, HOST)).body.open, false);
  assert.equal((await json(`/api/pair/${kCode.body.id}`, HOST)).body.open, true);
  assert.equal((await json(`/api/pair/${hCode.body.id}`, HOST)).body.open, true);
  for (const c of [kCode, hCode]) await json(`/api/pair/${c.body.id}`, HOST, { method: 'DELETE' });
  assert.ok(windowClosed(), JSON.stringify(gatewayAccess(srv.dataDir)));
  assert.equal((await redeemAs(X, codeOf(xCode.body.link))).status, 401);
  assert.ok(windowClosed());
  assert.equal((await call('/api/sessions', iroh(X))).status, 401);
});

test('remove-others by the board token: every device-minted code is cancelled, the window closes', async () => {
  const a = await pairDevice(HOST, { as: 'e6'.repeat(32), name: 'Token A' });
  const b = await pairDevice(HOST, { name: 'Token B' });
  const aCode = await post('/api/pair', iroh('e6'.repeat(32)));
  const bCode = await post('/api/pair', b.cookie);
  assert.equal(gatewayAccess(srv.dataDir).clients, '');
  const r = await post('/api/devices/remove-others', HOST);
  assert.equal(r.status, 200);
  assert.ok(r.body.removed.includes(a.id) && r.body.removed.includes(b.id));
  assert.deepEqual(r.body.devices, []);
  assert.ok(windowClosed(), JSON.stringify(gatewayAccess(srv.dataDir)));
  for (const c of [aCode, bCode]) {
    assert.equal((await json(`/api/pair/${c.body.id}`, HOST)).body.open, false);
    assert.equal((await redeemAs('e7'.repeat(32), codeOf(c.body.link))).status, 401);
  }
  assert.ok(windowClosed());
});

test('AGENTBOX_UI_PAIRING=host: devices cannot mint codes but still rename and remove; the host can', async () => {
  const s2 = await startServer({ AGENTBOX_UI_TOKEN: TOKEN, AGENTBOX_UI_PAIRING: 'host', AGENTBOX_UI_REMOTE: 'iroh', IROH_GATEWAY_BIN: fakeIrohGateway(), IROH_ADMIN_PORT: '1' });
  try {
    const at = (p, headers, init) => fetch(s2.base + p, { headers, ...init });
    assert.ok(await wait(async () => (await (await at('/api/remote', HOST)).json()).remote?.endpointId, 15000));
    const minted = await (await at('/api/pair', HOST, { method: 'POST' })).json();
    const red = await at('/api/pair/redeem', iroh(IROH_A), { method: 'POST', body: JSON.stringify({ code: codeOf(minted.link), name: 'Phone' }) });
    const { id } = await red.json();
    const view = await (await at('/api/remote', iroh(IROH_A))).json();
    assert.deepEqual([view.pairing.policy, view.pairing.allowed, view.pairing.manage], ['host', false, true]);
    const no = await at('/api/pair', iroh(IROH_A), { method: 'POST' });
    assert.equal(no.status, 403);
    assert.equal((await no.json()).code, 'host-only');
    assert.equal((await at(`/api/devices/${id}`, iroh(IROH_A), { method: 'PATCH', body: '{"name":"Mine"}' })).status, 200);
    assert.equal((await (await at('/api/remote', HOST)).json()).pairing.allowed, true);
  } finally { await s2.stop(); }
});

test('without remote access the app learns why it cannot pair (remote-off)', async () => {
  const s3 = await startServer({ AGENTBOX_UI_TOKEN: TOKEN });
  try {
    const r = await fetch(`${s3.base}/api/pair`, { method: 'POST', headers: HOST });
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, 'remote-off');
  } finally { await s3.stop(); }
});

test('wrong tokens are limited by the address the proxy reports, not by what the client puts in front of it', async () => {
  const s4 = await startServer({ AGENTBOX_UI_TOKEN: TOKEN });
  try {
    const login = async (forwarded, token) => (await fetch(`${s4.base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': forwarded }, body: JSON.stringify({ token }) })).status;
    for (let i = 0; i < 10; i++) assert.equal(await login(`198.51.100.${i}, 203.0.113.9`, 'wrong'), 401);
    assert.equal(await login('198.51.100.99, 203.0.113.9', TOKEN), 429);
    assert.equal(await login('203.0.113.10', TOKEN), 200); // someone else is not locked out
  } finally { await s4.stop(); }
});
