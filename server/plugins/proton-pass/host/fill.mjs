// Fills a login or a one-time code into a tab of the box's shared Chrome over the DevTools protocol (ADR 0058),
// without the value ever coming back to the caller. The rules (compare Hermes' browser_vault tool):
//
//   1. The DevTools address is loopback only (a setting, default http://127.0.0.1:9333), and so is every WebSocket
//      address Chrome hands out.
//   2. While a person holds the browser (/var/lib/agentbox/state/browser.lock exists) nothing is filled.
//   3. The tab's origin must be exactly one of the item's URL origins, https only (http only on loopback):
//      checked on the tab list, again on the main frame, and a third time inside the page, in the same synchronous
//      script that writes, so a navigation between the check and the write makes the write fail (another
//      document, another context, another origin).
//   4. The script runs in an isolated world: the page's own JavaScript cannot replace the setters, getters or
//      `location` it uses, and does not see the script. Values are passed as call arguments, never pasted into
//      source text.
//   5. Values are set through the native value setter plus input / change events, which React-style controlled
//      inputs pick up, then read back; the result says which fields took a value, never what it was.
//   6. The main frame only: a login form inside an iframe of another origin is not filled.

import fs from 'node:fs';
import { isLoopbackHost, originRefusal } from './origins.mjs';

export const DEFAULT_CDP = 'http://127.0.0.1:9333';
export const BROWSER_LOCK = '/var/lib/agentbox/state/browser.lock';

const fail = (message, status = 409) => Object.assign(new Error(message), { status });

/** The DevTools base URL from the setting, or an error: http on loopback only. */
export function cdpBase(raw) {
  const s = String(raw || '').trim() || DEFAULT_CDP;
  let u;
  try { u = new URL(s); } catch { throw fail(`the browser address "${s}" is not a URL`, 400); }
  if (u.protocol !== 'http:' || !isLoopbackHost(u.hostname) || u.username || u.password) throw fail('the browser address must be http on this machine (127.0.0.1, localhost or [::1])', 400);
  return u.origin;
}

export function browserLocked(lockFile = BROWSER_LOCK) {
  try { fs.statSync(lockFile); return true; } catch { return false; }
}

const lockedText = 'a person is using the shared browser right now (browser.lock): nothing was filled. Ask the user, or try again once they are done';

/** Open tabs of the browser: { id, url, title }. */
export async function listTabs(base, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  let res;
  try { res = await fetchImpl(`${base}/json/list`, { signal: AbortSignal.timeout(timeoutMs) }); } catch (err) {
    throw fail(`the shared browser is not reachable at ${base} (${err.cause?.code || err.name})`, 503);
  }
  if (!res.ok) throw fail(`the shared browser answered ${res.status} at ${base}`, 503);
  const list = await res.json().catch(() => []);
  return (Array.isArray(list) ? list : []).filter((t) => t && t.type === 'page' && typeof t.id === 'string')
    .map((t) => ({ id: t.id, url: String(t.url || ''), title: String(t.title || '').slice(0, 200), ws: String(t.webSocketDebuggerUrl || '') }));
}

/** A small DevTools session over one WebSocket. */
async function session(wsUrl, base, { timeoutMs = 10_000 } = {}) {
  let u;
  try { u = new URL(wsUrl); } catch { throw fail('the browser gave no address for this tab', 503); }
  const b = new URL(base);
  if (u.protocol !== 'ws:' || !isLoopbackHost(u.hostname) || u.port !== b.port) throw fail('the browser handed out an address that is not on this machine; refused', 409);
  const ws = new WebSocket(u.href);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(fail('the tab did not answer in time', 504)), timeoutMs);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); reject(fail('could not attach to the tab', 503)); }, { once: true });
  });
  let next = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch { return; }
    const p = msg.id != null && pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.t);
    if (msg.error) p.reject(fail(`browser: ${String(msg.error.message || 'error').slice(0, 200)}`, 409));
    else p.resolve(msg.result);
  });
  ws.addEventListener('close', () => { for (const p of pending.values()) { clearTimeout(p.t); p.reject(fail('the tab went away', 409)); } pending.clear(); });
  return {
    send(method, params = {}) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => { pending.delete(id); reject(fail(`the tab did not answer ${method} in time`, 504)); }, timeoutMs);
        pending.set(id, { resolve, reject, t });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { try { ws.close(); } catch { /* gone */ } },
  };
}

/**
 * Runs inside the page (isolated world). Never returns a value it wrote; only which fields took one.
 * kind: 'login' (purpose 'sign_in' | 'sign_up') or 'code'. `want`: 'auto' | 'username' | 'password'.
 */
function pageFill(expected, kind, purpose, want, user, pass, code) {
  if (location.origin !== expected) return { ok: false, reason: 'origin', origin: location.origin };
  if (window.top !== window) return { ok: false, reason: 'frame' };
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const shown = (el) => {
    if (!el || el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && el.type !== 'hidden';
  };
  const put = (el, v) => {
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value === v;
  };
  const ac = (el) => String(el.getAttribute('autocomplete') || '').toLowerCase();
  const words = (el) => `${el.name} ${el.id} ${el.getAttribute('aria-label') || ''} ${el.placeholder || ''} ${ac(el)}`.toLowerCase();
  const inputs = [...document.querySelectorAll('input')].filter(shown);
  if (kind === 'code') {
    const otp = inputs.filter((el) => ac(el).includes('one-time-code') || (['text', 'tel', 'number', ''].includes(el.type) && /otp|totp|2fa|mfa|one.?time|verification|auth.?code|security.?code|\bcode\b/.test(words(el))));
    const singles = inputs.filter((el) => ['text', 'tel', 'number', ''].includes(el.type) && Number(el.maxLength) === 1);
    if (singles.length >= code.length && (otp.length !== 1 || Number(otp[0].maxLength) === 1)) {
      let ok = true;
      for (let i = 0; i < code.length; i++) ok = put(singles[i], code[i]) && ok;
      return { ok, filled: { code: ok }, split: true, reason: ok ? null : 'readback' };
    }
    if (!otp.length) return { ok: false, reason: 'nofield' };
    const ok = put(otp[0], code);
    return { ok, filled: { code: ok }, reason: ok ? null : 'readback' };
  }
  const pwAll = inputs.filter((el) => el.type === 'password' && !ac(el).includes('one-time-code'));
  let pw = [];
  if (purpose === 'sign_up') {
    const fresh = pwAll.filter((el) => ac(el).includes('new-password'));
    pw = (fresh.length ? fresh : pwAll).slice(0, 2);
  } else {
    const current = pwAll.filter((el) => ac(el).includes('current-password'));
    const notNew = pwAll.filter((el) => !ac(el).includes('new-password'));
    pw = (current.length ? current : notNew.length ? notNew : pwAll).slice(0, 1);
  }
  const textish = (el) => ['text', 'email', 'tel', ''].includes(el.type);
  const userLike = (el) => textish(el) && (ac(el).includes('username') || ac(el) === 'email' || el.type === 'email' || /user|e-?mail|login|account|identifier|benutzer/.test(words(el)));
  let userEl = null;
  if (pw.length) {
    const form = pw[0].form;
    const before = inputs.filter((el) => textish(el) && (el.compareDocumentPosition(pw[0]) & Node.DOCUMENT_POSITION_FOLLOWING));
    userEl = before.filter((el) => (!form || el.form === form) && userLike(el)).pop() || before.filter((el) => !form || el.form === form).pop() || null;
  } else {
    userEl = inputs.find((el) => userLike(el)) || null;
  }
  const filled = { username: false, password: 0 };
  let ok = true;
  if (want !== 'password' && userEl && user) { filled.username = put(userEl, user); ok = filled.username && ok; }
  if (want !== 'username' && pw.length && pass) for (const el of pw) { const r = put(el, pass); if (r) filled.password++; ok = r && ok; }
  if (!filled.username && !filled.password) return { ok: false, reason: pw.length || userEl ? 'readback' : 'nofield', filled };
  return { ok, filled, reason: ok ? null : 'readback', twoStep: !pw.length || !userEl };
}

/**
 * Fills into one tab. `values()` is called only after every check passed, right before the write, and returns
 * { username?, password?, code? }.
 * @returns {Promise<{ origin: string, filled: object, note?: string }>}
 */
export async function fillTab({ base, tabId, urls, kind = 'login', purpose = 'sign_in', want = 'auto', values, lockFile = BROWSER_LOCK, fetchImpl = fetch }) {
  if (browserLocked(lockFile)) throw fail(lockedText, 423);
  const tabs = await listTabs(base, { fetchImpl });
  let tab = tabId ? tabs.find((t) => t.id === tabId) : null;
  if (!tabId) {
    if (tabs.length === 1) [tab] = tabs;
    else throw fail(`say which tab (tab_id): ${tabs.length ? tabs.map((t) => `${t.id} ${safeOrigin(t.url)}`).join('; ') : 'no tab is open'}`, 400);
  }
  if (!tab) throw fail('no such tab in the shared browser (it may have been closed); list the tabs again', 404);
  const why = originRefusal(tab.url, urls);
  if (why) throw fail(why, 409);
  const s = await session(tab.ws, base);
  try {
    const { frameTree } = await s.send('Page.getFrameTree');
    const frame = frameTree?.frame;
    const why2 = originRefusal(frame?.url, urls);
    if (why2) throw fail(why2, 409);
    const expected = new URL(frame.url).origin;
    const { executionContextId } = await s.send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'agentbox-pass', grantUniveralAccess: false });
    const v = await values();
    if (browserLocked(lockFile)) throw fail(lockedText, 423);
    const args = [expected, kind, purpose, want, v.username || '', v.password || '', v.code || ''].map((value) => ({ value }));
    const r = await s.send('Runtime.callFunctionOn', { functionDeclaration: pageFill.toString(), executionContextId, arguments: args, returnByValue: true, silent: true });
    const out = r?.result?.value;
    if (!out || typeof out !== 'object') throw fail('the page did not run the fill (it may have navigated meanwhile); nothing was filled', 409);
    if (out.reason === 'origin') throw fail(`the tab moved to ${safeOrigin(String(out.origin || ''))} before the fill; nothing was filled`, 409);
    if (out.reason === 'frame') throw fail('not the top frame; nothing was filled', 409);
    if (out.reason === 'nofield') throw fail(kind === 'code' ? 'no field for a one-time code found on the page' : 'no username or password field found on the page (open the login form first)', 409);
    const filled = out.filled && typeof out.filled === 'object' ? { ...(kind === 'code' ? { code: !!out.filled.code } : { username: !!out.filled.username, password: Number(out.filled.password) || 0 }) } : {};
    if (!out.ok) throw Object.assign(fail('a field did not keep the value (read back differently); check the page and try again', 409), { filled });
    const note = out.twoStep && kind === 'login' ? 'Only part of the login was on this page (a two-step login?): continue to the next step, then fill again.' : undefined;
    return { origin: expected, filled, ...(note ? { note } : {}) };
  } finally { s.close(); }
}

const safeOrigin = (u) => { try { return new URL(u).origin; } catch { return '(no page)'; } };
export { pageFill };
