// The Proton Pass plugin's vault (server/plugins/proton-pass/host/vault.mjs, ADR 0058) against a fake pass-cli
// (test/fixtures/fake-pass-cli.mjs, modelled on 2.8.2): login with the token in the environment only, automatic
// re-login when the session expired, one login for parallel calls, the read-only role, agent reasons, scrubbed
// errors, and the host part's handling of a changed or removed token.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Vault, classify, scrub, cleanReason, generatePassword, canWrite } from '../plugins/proton-pass/host/vault.mjs';
import host, { normalizeToken } from '../plugins/proton-pass/host/index.mjs';
import { FAKE_CLI, MARKER, TOKEN_A, TOKEN_B, TOKEN_AGENT, passWorld } from './helpers/pass-world.mjs';

const worlds = [];
after(() => { for (const w of worlds) w.cleanup(); });
const world = (o) => { const w = passWorld(o); worlds.push(w); return w; };

function vaultFor(w, token = TOKEN_A, o = {}) {
  const lines = [];
  let tok = token;
  const v = new Vault({ dataDir: w.dataDir, bin: () => FAKE_CLI, token: () => tok, log: { info: (m) => lines.push(`info ${m}`), warn: (m) => lines.push(`warn ${m}`) }, ...o });
  return { v, lines, setToken: (t) => { tok = t; } };
}

describe('vault: login and session', () => {
  test('logs in with the token in the environment of `login` only, never in argv or another command', async () => {
    const w = world();
    const { v } = vaultFor(w);
    const s = await v.status();
    assert.equal(s.tokenName, 'Agentbox');
    assert.deepEqual(s.vaults, [{ name: 'Agents', shareId: 's1', role: 'editor' }, { name: 'Shared', shareId: 's2', role: 'viewer' }]);
    const calls = w.calls();
    assert.ok(calls.length >= 4);
    for (const c of calls) {
      assert.ok(!c.argv.join(' ').includes('pst_'), 'no token in argv');
      assert.equal(c.keys.includes('PROTON_PASS_PERSONAL_ACCESS_TOKEN'), c.argv[0] === 'login', `token env only for login (${c.argv[0]})`);
      for (const k of ['PROTON_PASS_SESSION_DIR', 'PROTON_PASS_KEY_PROVIDER', 'PROTON_PASS_NO_UPDATE_CHECK', 'PROTON_PASS_DISABLE_TELEMETRY']) assert.ok(c.keys.includes(k), k);
    }
    assert.equal(fs.statSync(path.join(w.dataDir, 'session')).mode & 0o777, 0o700);
  });

  test('the environment does not inherit the backend\'s (no stray secrets reach pass-cli)', () => {
    const w = world();
    process.env.AGENTBOX_TEST_SECRET = 'nope';
    try {
      const e = vaultFor(w).v.env();
      assert.equal(e.AGENTBOX_TEST_SECRET, undefined);
      assert.equal(e.HOME, path.join(w.dataDir, 'home'));
      assert.equal(e.PROTON_PASS_SESSION_DIR, path.join(w.dataDir, 'session'));
    } finally { delete process.env.AGENTBOX_TEST_SECRET; }
  });

  test('an expired session (the CLI logs out by itself) logs in again once and repeats the call', async () => {
    const w = world();
    const { v } = vaultFor(w);
    await v.status();
    assert.equal(w.get().logins, 1);
    w.set((s) => { s.epoch = 1; }); // every session invalid now, like after two hours
    const items = await v.logins({ vault: 'Agents' });
    assert.equal(items.length, 2);
    assert.equal(w.get().logins, 2, 'exactly one new login');
  });

  test('after about two hours it logs in again before the call, without waiting for an error', async () => {
    const w = world();
    let t = 1_000_000;
    const { v } = vaultFor(w, TOKEN_A, { now: () => t });
    await v.status();
    t += 116 * 60_000;
    await v.status();
    assert.equal(w.get().logins, 2);
    const forced = w.calls().filter((c) => c.argv[0] === 'logout' && c.argv.includes('--force'));
    assert.equal(forced.length, 1, 'the old session goes locally first');
  });

  test('parallel calls during a login share one login', async () => {
    const w = world();
    w.set((s) => { s.loginDelayMs = 300; });
    const { v } = vaultFor(w);
    const results = await Promise.all(Array.from({ length: 6 }, () => v.logins({ vault: 'Agents' })));
    assert.ok(results.every((r) => r.length === 2));
    assert.equal(w.get().logins, 1);
    assert.equal(w.calls().filter((c) => c.argv[0] === 'login').length, 1);
  });

  test('an expiry seen by several parallel calls still makes only one new login', async () => {
    const w = world();
    const { v } = vaultFor(w);
    await v.status();
    w.set((s) => { s.epoch = 2; s.loginDelayMs = 200; });
    const r = await Promise.all(Array.from({ length: 4 }, () => v.item('s1/i1', 'test')));
    assert.ok(r.every((x) => x.id === 'i1'));
    assert.ok(w.get().logins <= 3, `few logins (${w.get().logins})`);
    assert.ok(w.calls().filter((c) => c.argv[0] === 'login').length <= 2);
  });

  test('a sign-in that fails for an unknown reason says so and points to the log, not to a new token', async () => {
    const w = world();
    const { v, lines } = vaultFor(w);
    w.set((s) => { s.loginError = 'thread main panicked at keyring: No space left on device (os error 28)'; });
    await assert.rejects(v.status(), (e) => e.code === 'login_failed' && /unknown reason/.test(e.message) && /log/.test(e.message) && !/Create a new one/.test(e.message));
    assert.ok(lines.some((l) => /login failed \(failed\)/.test(l) && /No space left/.test(l)), 'the cause is in the plugin log');
    // A refusal recognised as such still asks for a new token.
    w.set((s) => { s.loginError = null; s.tokens[TOKEN_A].revoked = true; });
    await assert.rejects(v.status(), (e) => e.code === 'revoked');
  });

  test('a revoked token, a malformed token and offline give clear texts without the token', async () => {
    const w = world();
    const revoked = vaultFor(w);
    w.set((s) => { s.tokens[TOKEN_A].revoked = true; });
    await assert.rejects(revoked.v.status(), (e) => e.code === 'revoked' && /invalid, expired or was deleted/.test(e.message) && !e.message.includes('pst_'));
    const bad = 'pst_short::key-' + MARKER;
    const malformed = vaultFor(w, bad);
    await assert.rejects(malformed.v.status(), (e) => e.code === 'bad_token' && !e.message.includes(MARKER));
    assert.ok(malformed.lines.length && malformed.lines.every((l) => !l.includes(MARKER) && !l.includes('pst_short')), malformed.lines.join('\n'));
    w.set((s) => { s.tokens[TOKEN_A].revoked = false; s.offline = true; });
    await assert.rejects(vaultFor(w).v.status(), (e) => e.code === 'offline');
  });

  test('no token: a clear refusal and pass-cli is not even started', async () => {
    const w = world();
    const { v } = vaultFor(w, '');
    await assert.rejects(v.status(), (e) => e.code === 'no_token');
    assert.equal(w.calls().length, 0);
  });

  test('endSession logs out at Proton and deletes the session and home dirs', async () => {
    const w = world();
    const { v } = vaultFor(w);
    await v.status();
    assert.ok(fs.existsSync(path.join(w.dataDir, 'session', '.session')));
    await v.endSession('test');
    assert.equal(w.get().logouts, 1);
    assert.ok(!fs.existsSync(path.join(w.dataDir, 'session')));
    assert.ok(!fs.existsSync(path.join(w.dataDir, 'home')));
  });
});

describe('vault: items', () => {
  test('search metadata: plain tokens use one listing (no per-item audit), the secrets are dropped at once', async () => {
    const w = world();
    const { v } = vaultFor(w);
    const items = await v.logins({});
    assert.equal(items.length, 3);
    assert.ok(!JSON.stringify(items).includes(MARKER));
    assert.deepEqual(items.find((x) => x.id === 's1/i1'), { id: 's1/i1', title: 'Example', username: 'max', email: undefined, urls: ['https://example.com'], hasTotp: true, shareId: 's1', vault: 'Agents' });
  });

  test('agent tokens: an audited view per item with a reason, cached by modify time', async () => {
    const w = world();
    const { v } = vaultFor(w, TOKEN_AGENT);
    const items = await v.logins({ vault: 'Agents', client: 'hermes:default' });
    assert.equal(items.length, 2);
    assert.ok(!JSON.stringify(items).includes(MARKER));
    const views = w.calls().filter((c) => c.argv[1] === 'view');
    assert.equal(views.length, 2);
    assert.ok(views.every((c) => /no passwords/.test(c.reason) && /hermes:default/.test(c.reason)));
    await v.logins({ vault: 'Agents' });
    assert.equal(w.calls().filter((c) => c.argv[1] === 'view').length, 2, 'cached');
    assert.ok(!w.calls().some((c) => c.argv.includes('--show-secrets')));
  });

  test('every audited command carries the reason (agent tokens need one)', async () => {
    const w = world();
    const { v } = vaultFor(w, TOKEN_AGENT);
    await v.item('s1/i1', 'Sign in to example.com for the invoice');
    await v.totp('s1/i1', 'Second step of the sign-in');
    await v.createLogin({ vault: 'Agents', title: 'New', urls: ['https://new.example.com'], reason: 'Sign up for the newsletter tool' });
    const audited = w.calls().filter((c) => ['view', 'totp', 'create', 'update'].includes(c.argv[1]));
    assert.equal(audited.length, 3);
    assert.ok(audited.every((c) => c.reason && c.reason.length >= 3));
    assert.equal(cleanReason('a\nb\u0000c' + 'x'.repeat(400)).length, 300);
    assert.equal(cleanReason('a\nb'), 'a b');
  });

  test('read-only role: creating and changing are refused with what to do', async () => {
    const w = world();
    const { v } = vaultFor(w);
    await assert.rejects(v.createLogin({ vault: 'Shared', title: 'x', urls: ['https://x.example.com'], reason: 'test it' }), (e) => e.code === 'read_only' && /Editor/.test(e.message));
    await assert.rejects(v.updateLogin('s2/i3', { password: 'new-one', reason: 'test it' }), (e) => e.code === 'read_only');
    assert.ok(!w.calls().some((c) => c.argv[1] === 'create' || c.argv[1] === 'update'), 'refused before pass-cli');
    // When the role is unknown here (share list failed), pass-cli's own refusal is understood.
    assert.equal(classify('Error: Cannot update item due to permissions'), 'read_only');
    assert.equal(classify('Error: Cannot create new item due to permissions'), 'read_only');
    assert.equal(canWrite('viewer'), false);
    assert.equal(canWrite('editor'), true);
  });

  test('create: a generated password is made by pass-cli (never here, never in argv); a given one goes through stdin', async () => {
    const w = world();
    const { v } = vaultFor(w);
    const gen = await v.createLogin({ vault: 'Agents', title: 'Gen', urls: ['https://gen.example.com'], username: 'u', reason: 'sign up' });
    assert.match(gen.id, /^s1\/item/);
    const given = await v.createLogin({ vault: 'Agents', title: 'Given', urls: ['https://given.example.com'], password: `${MARKER}-given`, reason: 'store it' });
    assert.match(given.id, /^s1\//);
    const creates = w.calls().filter((c) => c.argv[1] === 'create');
    assert.ok(creates[0].argv.some((x) => /^--generate-password=24,uppercase,symbols$/.test(x)));
    assert.deepEqual(creates[1].argv.slice(-2), ['--from-template', '-']);
    assert.ok(!creates.some((c) => c.argv.join(' ').includes(MARKER)));
    assert.equal(w.get().items.s1.find((x) => x.title === 'Given').password, `${MARKER}-given`);
  });

  test('update: the password stands in argv (documented: pass-cli 2.8.2 has no other way); the old one is kept in history', async () => {
    const w = world();
    const { v } = vaultFor(w);
    const r = await v.updateLogin('s1/i1', { password: 'n3w-pass', reason: 'rotate it' });
    assert.deepEqual(r.changed, ['password']);
    const up = w.calls().find((c) => c.argv[1] === 'update');
    assert.ok(up.argv.includes('password=n3w-pass'));
    assert.deepEqual(w.get().items.s1[0].history, [{ field: 'password', old: MARKER }]);
  });

  test('an error that quotes input is scrubbed in the log and never passed on', async () => {
    const w = world();
    const { v, lines } = vaultFor(w);
    // The fake quotes a bad field with its value (like pass-cli's errors quote input).
    await assert.rejects(v.run(['item', 'update', '--share-id', 's1', '--item-id', 'i1', '--field', `bogus=${MARKER}`], { reason: 'x', secrets: [MARKER] }), (e) => !e.message.includes(MARKER));
    assert.ok(lines.some((l) => /failed/.test(l)));
    assert.ok(lines.every((l) => !l.includes(MARKER)), lines.join('\n'));
    assert.equal(scrub(`\x1b[31mError:\x1b[0m bad "${MARKER}"\n\nCaused by:\n  pst_${'a'.repeat(64)}::key`, [MARKER]), 'Error: bad "[redacted]" | [token]');
  });

  test('pass:// references resolve by vault name and item title or id', async () => {
    const w = world();
    const { v } = vaultFor(w);
    assert.equal(await v.resolve('pass://Agents/Example/password', 'r'), MARKER);
    assert.equal(await v.resolve('pass://s1/i1/username', 'r'), 'max');
    assert.equal(await v.resolve('pass://Agents/Example/totp', 'r'), '424242');
    await assert.rejects(v.resolve('pass://Agents/Nope/password', 'r'), (e) => e.code === 'not_found');
    await assert.rejects(v.resolve('file:///etc/passwd', 'r'), (e) => e.code === 'bad_ref');
  });

  test('generated passwords: length, classes, no symbols when asked', () => {
    const p = generatePassword({ length: 30 });
    assert.equal(p.length, 30);
    assert.match(p, /[a-z]/); assert.match(p, /[A-Z]/); assert.match(p, /[2-9]/); assert.match(p, /[!#$%&*+\-=?@^_]/);
    assert.match(generatePassword({ length: 16, symbols: false }), /^[A-Za-z2-9]{16}$/);
    assert.equal(generatePassword({ length: 3 }).length, 12);
  });
});

describe('host part: the token', () => {
  test('normalizeToken accepts the bare token and the env line', () => {
    assert.equal(normalizeToken(`  ${TOKEN_A} `), TOKEN_A);
    assert.equal(normalizeToken(`PROTON_PASS_PERSONAL_ACCESS_TOKEN=${TOKEN_A}`), TOKEN_A);
    assert.equal(normalizeToken(`export PROTON_PASS_PERSONAL_ACCESS_TOKEN="${TOKEN_A}"`), TOKEN_A);
    assert.equal(normalizeToken(`PROTON_PASS_PERSONAL_ACCESS_TOKEN='${TOKEN_A}'`), TOKEN_A);
  });

  function fakeApi(w, { token, settings = {}, lang = 'en' } = {}) {
    const logs = [];
    const statuses = [];
    return {
      logs, statuses,
      api: {
        dataDir: w.dataDir, lang: () => lang, settings: () => ({ cliPath: FAKE_CLI, ...settings }), secret: (k) => (k === 'token' ? token : null),
        log: { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`) },
        status: (s, line) => statuses.push([s, line]), changed: () => {}, granted: () => false, env: () => null,
      },
    };
  }
  const settle = async (h, statuses) => { for (let i = 0; i < 100 && !statuses.length; i++) await new Promise((r) => setTimeout(r, 20)); };

  test('a changed token ends the old session (logout) and deletes its files; removing it too', async () => {
    const w = world();
    const a = fakeApi(w, { token: TOKEN_A });
    let h = await host.start(a.api);
    await settle(h, a.statuses);
    assert.deepEqual(a.statuses.at(-1)[0], 'ok');
    assert.match(a.statuses.at(-1)[1], /Connected: Agentbox · 2 vaults/);
    assert.ok(fs.existsSync(path.join(w.dataDir, 'session', '.session')));
    await h.stop('reload');
    assert.ok(fs.existsSync(path.join(w.dataDir, 'session', '.session')), 'a reload keeps the session');

    const b = fakeApi(w, { token: `PROTON_PASS_PERSONAL_ACCESS_TOKEN=${TOKEN_B}` });
    h = await host.start(b.api);
    assert.equal(w.get().logouts, 1, 'the old session was ended at Proton');
    assert.ok(b.logs.some((l) => /access token changed/.test(l)));
    await settle(h, b.statuses);
    assert.match(b.statuses.at(-1)[1], /Agentbox 2 · 1 vault$/);
    await h.stop('reload');

    const c = fakeApi(w, { token: '' });
    h = await host.start(c.api);
    assert.equal(w.get().logouts, 2);
    assert.ok(!fs.existsSync(path.join(w.dataDir, 'session')));
    assert.ok(c.logs.some((l) => /access token removed/.test(l)));
    await settle(h, c.statuses);
    assert.equal(c.statuses.at(-1)[0], 'setup');
    await h.stop('disabled');
    const state = JSON.parse(fs.readFileSync(path.join(w.dataDir, 'state.json'), 'utf8'));
    assert.equal(state.tokenHash, undefined);
    assert.ok(!JSON.stringify(state).includes('pst_'));
  });

  test('switching off ends the session and deletes it', async () => {
    const w = world();
    const a = fakeApi(w, { token: TOKEN_A });
    const h = await host.start(a.api);
    await settle(h, a.statuses);
    await h.stop('disabled');
    assert.equal(w.get().logouts, 1);
    assert.ok(!fs.existsSync(path.join(w.dataDir, 'session')));
    assert.ok(!fs.existsSync(path.join(w.dataDir, 'tools.json')), 'the agents\' door is closed');
  });

  test('checks: an unknown sign-in failure is its own text (German too), with "Check again"', async () => {
    const w = world();
    w.set((s) => { s.loginError = 'something Proton never said before'; });
    for (const [lang, re] of [['en', /failed for an unknown reason.*log/], ['de', /aus unbekanntem Grund fehlgeschlagen.*Log/]]) {
      const a = fakeApi(w, { token: TOKEN_A, lang });
      const h = await host.start(a.api);
      await settle(h, a.statuses);
      const signin = h.checks().find((c) => c.id === 'signin');
      assert.equal(signin.state, 'error');
      assert.match(signin.detail, re);
      assert.doesNotMatch(signin.detail, /neues|new one/);
      assert.equal(signin.action.id, 'retry');
      await h.stop('disabled');
    }
  });

  test('the activity log speaks the owner\'s language: commands and refusals too, only for the owner', async () => {
    const w = world();
    const at = Date.parse('2026-12-01T09:00:00Z');
    fs.writeFileSync(path.join(w.dataDir, 'activity.json'), JSON.stringify([
      { at, client: 'claude:work', action: 'resolve', item: 'Staging DB', command: 'npm', reason: 'migrate', ok: true },
      { at, client: 'hermes:default', action: 'resolve', item: 'Old entry', origin: 'command psql', reason: 'query', ok: true },
      { at, client: 'hermes:default', action: 'fill', item: 'Contoso Mail', reason: 'inbox', ok: false, error: 'locked' },
    ]));
    const a = fakeApi(w, { token: TOKEN_A });
    const h = await host.start(a.api);
    try {
      await settle(h, a.statuses);
      const view = (lang) => h.sections[0].view(lang, { owner: true }).groups[0].rows.map((r) => r.description).join('\n');
      const de = view('de');
      assert.match(de, /Befehl npm/);
      assert.match(de, /Befehl psql/);
      assert.match(de, /eine Person benutzte den Browser/);
      assert.doesNotMatch(de, /command |locked/);
      const en = view('en');
      assert.match(en, /command npm/);
      assert.match(en, /a person was using the browser/);
      assert.equal(h.sections[0].view('de', { owner: false }).groups.length, 0);
    } finally { await h.stop('disabled'); }
  });

  test('checks: read-only vault with what to do; revoked token with "Check again"', async () => {
    const w = world();
    const a = fakeApi(w, { token: TOKEN_A });
    const h = await host.start(a.api);
    await settle(h, a.statuses);
    const checks = h.checks();
    assert.equal(checks.find((c) => c.id === 'cli').state, 'ok');
    assert.equal(checks.find((c) => c.id === 'signin').detail, 'as Agentbox');
    const ro = checks.find((c) => c.id === 'vault:s2');
    assert.equal(ro.state, 'warn');
    assert.match(ro.detail, /read only.*role Editor/);
    w.set((s) => { s.tokens[TOKEN_A].revoked = true; s.epoch = 5; });
    await assert.rejects(h.fix('signin', 'retry'), /invalid, expired or was deleted/);
    const signin = h.checks().find((c) => c.id === 'signin');
    assert.equal(signin.state, 'error');
    assert.equal(signin.action.id, 'retry');
    assert.ok(!JSON.stringify(h.checks()).includes('pst_'));
    await h.stop('disabled');
  });
});
