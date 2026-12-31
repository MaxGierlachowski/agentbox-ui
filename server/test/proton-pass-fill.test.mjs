// Filling logins over the DevTools protocol (server/plugins/proton-pass/host/fill.mjs, ADR 0058) in a headless
// Chromium of the test's own (Playwright's build, never the box's shared Chrome), against pages served here:
// https via a throwaway self-signed certificate and host names mapped to 127.0.0.1 inside that browser only.
// The origin rules (exact origin, https, lookalikes, subdomains), React-style controlled inputs, two-step logins,
// sign-up forms, one-time codes, a navigation between the check and the write, and the browser lock.
// Skipped when no Chromium build is installed.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fillTab, cdpBase, listTabs } from '../plugins/proton-pass/host/fill.mjs';
import { fillableOrigin, itemOrigins, originRefusal } from '../plugins/proton-pass/host/origins.mjs';

describe('origins', () => {
  const urls = ['https://example.com', 'app.example.org', 'http://127.0.0.1:8080/login'];
  test('exact origins only', () => {
    assert.deepEqual(itemOrigins(urls), ['https://example.com', 'https://app.example.org', 'http://127.0.0.1:8080']);
    assert.equal(originRefusal('https://example.com/login?x=1', urls), null);
    assert.equal(originRefusal('https://app.example.org/', urls), null);
    assert.equal(originRefusal('http://127.0.0.1:8080/x', urls), null);
  });
  test('lookalikes, subdomains, parents, other ports and schemes are refused', () => {
    for (const page of ['https://example.com.evil.net/', 'https://examp1e.com/', 'https://login.example.com/', 'https://www.example.com/', 'https://example.org/', 'https://example.com:8443/', 'https://xn--exmple-cua.com/', 'http://127.0.0.1:8081/', 'http://localhost:8080/']) {
      assert.match(originRefusal(page, urls), /not one of the item's websites/, page);
    }
  });
  test('http only on this machine; no credentials in URLs; no items without websites', () => {
    assert.match(originRefusal('http://example.com/', urls), /not https/);
    assert.match(originRefusal('http://example.com/', ['http://example.com']), /not https/);
    assert.equal(fillableOrigin('https://user:pw@example.com/'), null);
    assert.match(originRefusal('chrome://settings', urls), /not show a web page/);
    assert.match(originRefusal('https://example.com/', []), /no website/);
    assert.deepEqual(itemOrigins(['javascript:alert(1)', 'ftp://example.com', 'http://example.com']), []);
  });
  test('the browser address is loopback http only', () => {
    assert.equal(cdpBase(''), 'http://127.0.0.1:9333');
    assert.equal(cdpBase('http://localhost:9222/'), 'http://localhost:9222');
    for (const bad of ['http://10.1.2.3:9222', 'https://127.0.0.1:9333', 'ws://127.0.0.1:9333', 'http://u:p@127.0.0.1:9333', 'not a url']) assert.throws(() => cdpBase(bad), bad);
  });
});

const CHROME = [
  path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'),
  ...(() => { try { return fs.readdirSync(path.join(os.homedir(), '.cache/ms-playwright')).filter((d) => d.startsWith('chromium_headless_shell-')).map((d) => path.join(os.homedir(), '.cache/ms-playwright', d, 'chrome-headless-shell-linux64/chrome-headless-shell')); } catch { return []; } })(),
].find((f) => fs.existsSync(f));
let opensslOk = false;
try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); opensslOk = true; } catch { /* none */ }

const PAGES = {
  '/login': `<form><input name="username" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>Sign in</button></form>`,
  '/react': `<form><input name="email" type="email"><input name="password" type="password"></form>
    <script>
      // Like React's value tracker: a change counts only when an input event brings a value the tracker has not seen.
      window.state = {};
      for (const el of document.querySelectorAll('input')) {
        const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        let tracked = el.value;
        Object.defineProperty(el, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { tracked = String(v); d.set.call(this, v); } });
        el.addEventListener('input', () => { if (el.value !== tracked) { tracked = el.value; window.state[el.name] = el.value; } });
      }
    </script>`,
  '/step1': `<form><input name="identifier" type="email" autocomplete="username"><button>Next</button></form>`,
  '/signup': `<form><input name="email" type="email"><input name="password" type="password" autocomplete="new-password"><input name="confirm" type="password" autocomplete="new-password"></form>`,
  '/otp': `<form>${[1, 2, 3, 4, 5, 6].map((i) => `<input name="d${i}" maxlength="1" inputmode="numeric">`).join('')}</form>`,
  '/otp1': `<form><input name="code" autocomplete="one-time-code"></form>`,
  '/iframe': `<iframe src="/login" width="400" height="200"></iframe>`,
};

describe('filling in a real browser', { skip: !CHROME ? 'no Chromium build (npx playwright install chromium-headless-shell)' : !opensslOk ? 'no openssl' : false }, () => {
  let tmp; let srv; let plain; let chrome; let base; let port; let plainPort;
  const at = (host, p) => `https://${host}:${port}${p}`;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-pass-fill-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(tmp, 'key.pem'), '-out', path.join(tmp, 'cert.pem'), '-days', '1', '-subj', '/CN=example.test'], { stdio: 'ignore' });
    const handler = (req, res) => { const body = PAGES[new URL(req.url, 'http://x').pathname]; res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(`<!doctype html><html><body>${body || 'nothing'}</body></html>`); };
    srv = https.createServer({ key: fs.readFileSync(path.join(tmp, 'key.pem')), cert: fs.readFileSync(path.join(tmp, 'cert.pem')) }, handler);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    port = srv.address().port;
    plain = http.createServer(handler);
    await new Promise((r) => plain.listen(0, '127.0.0.1', r));
    plainPort = plain.address().port;
    chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'profile')}`, '--ignore-certificate-errors', '--host-resolver-rules=MAP *.test 127.0.0.1', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
    const portFile = path.join(tmp, 'profile', 'DevToolsActivePort');
    for (let i = 0; i < 200 && !fs.existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 50));
    base = `http://127.0.0.1:${fs.readFileSync(portFile, 'utf8').split('\n')[0]}`;
  });
  after(async () => {
    chrome?.kill('SIGKILL');
    srv?.close(); plain?.close();
    await new Promise((r) => setTimeout(r, 100));
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  /** A tab showing `url`, loaded; returns its id and an evaluate() in the page's own world. */
  async function tab(url) {
    const t = await (await fetch(`${base}/json/new?${url}`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    let n = 0;
    const send = (method, params = {}) => new Promise((resolve) => {
      const id = ++n;
      const on = (ev) => { const m = JSON.parse(ev.data); if (m.id === id) { ws.removeEventListener('message', on); resolve(m.result); } };
      ws.addEventListener('message', on);
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true }))?.result?.value;
    const ready = async () => { for (let i = 0; i < 100; i++) { if (await evaluate('document.readyState === "complete" && location.href !== "about:blank"')) return; await new Promise((r) => setTimeout(r, 30)); } };
    await ready();
    return { id: t.id, evaluate, navigate: async (u) => { await send('Page.navigate', { url: u }); await new Promise((r) => setTimeout(r, 50)); await ready(); }, close: async () => { ws.close(); await fetch(`${base}/json/close/${t.id}`); } };
  }
  const values = (o) => async () => o;
  const fill = (t, urls, o = {}) => fillTab({ base, tabId: t.id, urls, values: values({ username: 'max@example.test', password: 'pw-Secret-1' }), lockFile: path.join(tmp, 'browser.lock'), ...o });

  test('fills username and current password on the exact origin; the result has no value', async () => {
    const t = await tab(at('example.test', '/login'));
    try {
      const r = await fill(t, [at('example.test', '/')]);
      assert.deepEqual(r, { origin: `https://example.test:${port}`, filled: { username: true, password: 1 } });
      assert.ok(!JSON.stringify(r).includes('pw-Secret-1'));
      assert.equal(await t.evaluate('document.querySelector("[name=username]").value === "max@example.test" && document.querySelector("[name=password]").value === "pw-Secret-1"'), true);
      assert.deepEqual((await listTabs(base)).some((x) => x.id === t.id), true);
    } finally { await t.close(); }
  });

  test('React-style controlled inputs see the change', async () => {
    const t = await tab(at('example.test', '/react'));
    try {
      await fill(t, [`example.test:${port}`]);
      assert.equal(await t.evaluate('window.state.email === "max@example.test" && window.state.password === "pw-Secret-1"'), true);
    } finally { await t.close(); }
  });

  test('lookalike, sub- and parent domains, another port and http are refused, nothing typed', async () => {
    for (const [host, items] of [
      ['login.example.test', [at('example.test', '/')]],
      ['example.test', [at('login.example.test', '/')]],
      ['example.test.evil.test', [at('example.test', '/')]],
      ['examp1e.test', [at('example.test', '/')]],
    ]) {
      const t = await tab(at(host, '/login'));
      try {
        await assert.rejects(fill(t, items), /not one of the item's websites/, host);
        assert.equal(await t.evaluate('document.querySelector("[name=password]").value'), '', host);
      } finally { await t.close(); }
    }
    const t = await tab(`http://example.test:${plainPort}/login`);
    try {
      await assert.rejects(fill(t, [`http://example.test:${plainPort}`]), /not https/);
      assert.equal(await t.evaluate('document.querySelector("[name=password]").value'), '');
    } finally { await t.close(); }
  });

  test('plain http on this machine is allowed', async () => {
    const t = await tab(`http://127.0.0.1:${plainPort}/login`);
    try { assert.equal((await fill(t, [`http://127.0.0.1:${plainPort}`])).filled.password, 1); } finally { await t.close(); }
  });

  test('a navigation between the check and the write: nothing is filled', async () => {
    const t = await tab(at('example.test', '/login'));
    try {
      const sneaky = async () => { await t.navigate(at('evil.test', '/login')); return { username: 'max@example.test', password: 'pw-Secret-1' }; };
      await assert.rejects(fill(t, [at('example.test', '/')], { values: sneaky }), /nothing was filled|tab moved|browser:|went away/);
      assert.equal(await t.evaluate('location.host'), `evil.test:${port}`);
      assert.equal(await t.evaluate('document.querySelector("[name=password]").value'), '');
      assert.equal(await t.evaluate('document.querySelector("[name=username]").value'), '');
    } finally { await t.close(); }
  });

  test('the browser lock: refused up front, and when a person takes the browser right before the write', async () => {
    const lock = path.join(tmp, 'browser.lock');
    const t = await tab(at('example.test', '/login'));
    try {
      fs.writeFileSync(lock, '');
      await assert.rejects(fill(t, [at('example.test', '/')]), (e) => e.status === 423);
      fs.rmSync(lock);
      const grab = async () => { fs.writeFileSync(lock, ''); return { username: 'x', password: 'y' }; };
      await assert.rejects(fill(t, [at('example.test', '/')], { values: grab }), (e) => e.status === 423);
      assert.equal(await t.evaluate('document.querySelector("[name=password]").value'), '');
    } finally { fs.rmSync(lock, { force: true }); await t.close(); }
  });

  test('two-step login: the username page alone, with a note to continue', async () => {
    const t = await tab(at('example.test', '/step1'));
    try {
      const r = await fill(t, [at('example.test', '/')]);
      assert.deepEqual(r.filled, { username: true, password: 0 });
      assert.match(r.note, /two-step/);
    } finally { await t.close(); }
  });

  test('sign-up: the new password and its confirmation', async () => {
    const t = await tab(at('example.test', '/signup'));
    try {
      const r = await fill(t, [at('example.test', '/')], { purpose: 'sign_up' });
      assert.deepEqual(r.filled, { username: true, password: 2 });
      assert.equal(await t.evaluate('document.querySelector("[name=password]").value === "pw-Secret-1" && document.querySelector("[name=confirm]").value === "pw-Secret-1"'), true);
    } finally { await t.close(); }
  });

  test('one-time codes: split digit fields and a single field', async () => {
    const t = await tab(at('example.test', '/otp'));
    try {
      const r = await fillTab({ base, tabId: t.id, urls: [at('example.test', '/')], kind: 'code', values: values({ code: '424242' }), lockFile: path.join(tmp, 'browser.lock') });
      assert.deepEqual(r.filled, { code: true });
      assert.equal(await t.evaluate('[...document.querySelectorAll("input")].map((i) => i.value).join("")'), '424242');
      await t.navigate(at('example.test', '/otp1'));
      await fillTab({ base, tabId: t.id, urls: [at('example.test', '/')], kind: 'code', values: values({ code: '135790' }), lockFile: path.join(tmp, 'browser.lock') });
      assert.equal(await t.evaluate('document.querySelector("[name=code]").value'), '135790');
    } finally { await t.close(); }
  });

  test('a login form inside an iframe is not filled (top frame only)', async () => {
    const t = await tab(at('example.test', '/iframe'));
    try {
      await assert.rejects(fill(t, [at('example.test', '/')]), /no username or password field/);
    } finally { await t.close(); }
  });

  test('several tabs: the caller must say which', async () => {
    const a = await tab(at('example.test', '/login'));
    const b = await tab(at('example.test', '/login'));
    try {
      await assert.rejects(fillTab({ base, urls: [at('example.test', '/')], values: values({}), lockFile: path.join(tmp, 'browser.lock') }), /say which tab/);
      await assert.rejects(fillTab({ base, tabId: 'nope', urls: [at('example.test', '/')], values: values({}), lockFile: path.join(tmp, 'browser.lock') }), /no such tab/);
    } finally { await a.close(); await b.close(); }
  });
});
