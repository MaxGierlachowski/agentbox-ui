// Ace's suggestions (ADR 0050) through the real backend on a box: a fake `agentbox` command, a fake Hermes gateway
// and a day of five seconds. Introduction → daily look → one post → later → set up. Nothing is ever installed here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, fakeHermesState } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const SECRET = 'test-proxy-secret-0123456789abcdef';
const headers = { 'X-Agentbox-User': 'owner', 'X-Agentbox-Proxy-Secret': SECRET, 'Content-Type': 'application/json' };
const prompts = [];
const created = [];
let srv; let gw; let box;

// Answers from box.json and writes down every call.
const CLI = `#!${process.execPath}
const fs = require('node:fs'); const path = require('node:path');
const [, procedure, , input = '{}'] = process.argv.slice(2);
fs.appendFileSync(path.join(__dirname, 'calls'), procedure + '\\n');
const box = JSON.parse(fs.readFileSync(path.join(__dirname, 'box.json'), 'utf8'));
const kind = JSON.parse(input).kind;
console.log(JSON.stringify(procedure === 'catalog.find' ? { hits: box.items.filter((i) => i.kind === kind), offline: false } : box[procedure]));
`;
const writeBox = (installed) => fs.writeFileSync(path.join(box, 'box.json'), JSON.stringify({
  'onboarding.get': { finishedAt: '2026-12-01T10:00:00Z', language: 'English', roles: ['developer'], about: '' },
  'skills.table': { targets: [] },
  'soul.rules': { rules: ['Never write mails'] },
  'workflows.list': [],
  items: [{ id: 'mcp.sentry', kind: 'mcp', name: 'Sentry', summary: 'Errors of your apps', trust: 'verified', installed, blocked: null }],
}));

async function until(fn, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`timed out:\n${srv.log().slice(-3000)}`);
}
const api = async (p, method = 'GET', body) => {
  const res = await fetch(srv.base + p, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const status = async () => (await api('/api/settings')).body.systemBot.suggestions;
const answer = (id, choice) => api(`/api/system-bot/posts/${encodeURIComponent(id)}/${choice}`, 'POST', {});

test.before(async () => {
  let started;
  const env = {
    AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET, AGENTBOX_UI_SUGGEST_DAY: '5',
    get PATH() { return `${box}:${process.env.PATH}`; },
  };
  srv = await startServer(env, {
    data: { 'settings.json': { systemBot: { enabled: true, quietHours: null } } },
    home: (dir) => {
      box = path.join(dir, 'box');
      fs.mkdirSync(box);
      fs.writeFileSync(path.join(box, 'agentbox'), CLI, { mode: 0o755 });
      writeBox(false);
      const hermes = path.join(dir, 'hermes');
      fs.mkdirSync(hermes);
      started = fakeGateway(hermes, {
        handlers: {
          'profiles.create': ({ name, soul }) => {
            const home = path.join(hermes, 'profiles', name);
            fs.mkdirSync(home, { recursive: true });
            fs.writeFileSync(path.join(home, 'SOUL.md'), soul || '');
            return { ok: true, name, path: home, soul_written: true, model_set: false, mirrored: {}, warnings: [] };
          },
          'session.create': (params) => { created.push(params); return { session_id: `look-${created.length}` }; },
          'prompt.submit': ({ session_id, text }) => {
            prompts.push(text);
            setTimeout(() => {
              gw.emit({ type: 'message.delta', session_id, payload: { text: '{"offer":"mcp.sentry","tasks":["t1","t2"],"message":"You asked for errors twice. With Sentry I see them myself."}' } });
              gw.emit({ type: 'message.complete', session_id, payload: {} });
            }, 20);
            return { status: 'streaming' };
          },
        },
      });
    },
    stateDb: (file) => fakeHermesState(file, ['Find the errors in the shop', 'Any new errors today?', 'Write the release notes']
      .map((title, i) => ({ id: `s-${i}`, title, messages: [{ role: 'user', content: title }] }))),
  });
  gw = await started;
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

test('introduction, look, suggestion, later, set up', async () => {
  const { until: end } = await until(async () => { const s = await status(); return s.until && s; });
  assert.ok(end - Date.now() <= 14 * 5000);
  assert.equal(prompts.length, 0, 'the introduction comes before the first look');

  const made = await until(async () => (await status()).made[0]);
  assert.equal(made.id, 'mcp.sentry');
  assert.match(prompts[0], /Find the errors in the shop/);
  assert.match(prompts[0], /Never write mails/);
  assert.deepEqual(created[0].toolsets, [], 'the look has no tools');

  const feed = (await api('/api/quick')).body;
  const { items } = feed;
  const post = items.find((i) => i.bot?.suggestion?.id === 'mcp.sentry');
  const intro = items.find((i) => i.bot?.suggestion?.kind === 'intro');
  assert.ok(post && intro, JSON.stringify(items));
  assert.deepEqual(post.bot.suggestion.seen.map((s) => s.id).length, 2);

  assert.equal((await answer(intro.id, 'yes')).status, 200);
  assert.equal((await answer(post.id, 'yes')).status, 409, 'not set up yet');
  assert.equal((await answer(post.id, 'later')).status, 200);
  assert.equal((await status()).made[0].state, 'later');
  writeBox(true);
  assert.equal((await answer(post.id, 'yes')).status, 200);
  assert.equal((await answer(post.id, 'no')).status, 409, 'answered once');
  assert.equal((await status()).made[0].state, 'yes');

  const calls = new Set(fs.readFileSync(path.join(box, 'calls'), 'utf8').trim().split('\n'));
  assert.deepEqual([...calls].sort(), ['catalog.find', 'onboarding.get', 'skills.table', 'soul.rules', 'workflows.list']);
});

test('switched off: no more looks', async () => {
  await api('/api/settings', 'PUT', { systemBot: { suggest: false } });
  const { lastLook } = await status();
  await new Promise((r) => setTimeout(r, 7000));
  assert.deepEqual((await status()).lastLook, lastLook);
});
