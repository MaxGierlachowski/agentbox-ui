// A question from a script: POST /api/system-bot/posts writes it as a post of the system bot in the Chat tab (no
// model run, no card). The user's reply opens a normal Hermes chat that carries the script's context, so the
// agent there can finish what the script was waiting for.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { QuickChats } from '../src/quick-chat.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'board-token-for-the-script-ask-test';
const prompts = [];
let srv; let gw;

const api = async (p, { json, ...opts } = {}) => {
  const res = await fetch(`${srv.base}${p}`, {
    ...opts,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...opts.headers },
    body: json ? JSON.stringify(json) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [],
    home: (dir) => {
      const hermesHome = path.join(dir, 'hermes');
      fs.mkdirSync(hermesHome, { recursive: true });
      started = fakeGateway(hermesHome, {
        handlers: { 'prompt.submit': (params) => { prompts.push(params); return { status: 'streaming' }; } },
      });
      return hermesHome;
    },
  });
  gw = await started;
});
test.after(async () => { await srv?.stop(); await gw?.close(); });

const ASK = { message: 'Deploy the hotfix now? I recommend yes.', context: 'Task t_1 waits. Call unblock(t_1) with the answer.' };
const post = async (body = ASK) => (await api('/api/system-bot/posts', { method: 'POST', json: body }));
const feed = async () => (await api('/api/quick')).body.items;

test('a script question is one open ask post: no card, no model run', async () => {
  const r = await post();
  assert.equal(r.status, 201, srv.log().slice(-2000));
  assert.match(r.body.id, /^sysbot:/);
  const item = (await feed()).find((i) => i.id === r.body.id);
  assert.equal(item.bot.involve, 'ask');
  assert.equal(item.bot.opensChat, true);
  assert.equal(item.message.text, ASK.message);
  assert.ok(!JSON.stringify(item).includes('unblock(t_1)'), 'the context is not shown in the feed');
  assert.deepEqual((await api('/api/sessions')).body.sessions.map((s) => s.id), []);
  assert.equal(prompts.length, 0);
  // It is one of the bot's own posts: a rating works on it.
  assert.equal((await api(`/api/system-bot/posts/${encodeURIComponent(r.body.id)}/up`, { method: 'POST' })).status, 200);
});

test('a reply opens a normal chat with the question and the context', async () => {
  const { body: { id } } = await post({ ...ASK, message: 'Second question?' });
  const r = await api(`/api/sessions/${encodeURIComponent(id)}/messages`, { method: 'POST', json: { text: 'yes' } });
  assert.equal(r.status, 200, srv.log().slice(-2000));
  assert.notEqual(r.body.session?.id, id);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0].text, /Second question\?[\s\S]*unblock\(t_1\)[\s\S]*\nyes$/);
  assert.ok(!(await feed()).some((i) => i.id === id), 'the post is replaced by the chat');
  assert.equal((await api(`/api/quick/${encodeURIComponent(id)}/archive`, { method: 'PUT' })).status, 404);
});

test('quiet hours hold the push back, an urgent question still pushes', async () => {
  const set = await api('/api/settings', { method: 'PUT', json: { systemBot: { quietHours: { from: '00:00', to: '23:59' } } } });
  assert.equal(set.status, 200);
  await post({ message: 'Calm question?' });
  await post({ message: 'Burning question?', urgent: true });
  assert.match(srv.log(), /Calm question\?" \(quiet\)/);
  assert.match(srv.log(), /Burning question\?"\n/);
});

test('a message is required, and the tools cannot write such posts', async () => {
  assert.equal((await post({ context: 'x' })).status, 400);
  assert.equal((await post({ message: 'x'.repeat(4001) })).status, 400);
  const res = await fetch(`${srv.base}/api/system-bot/posts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ASK) });
  assert.equal(res.status, 401);
  // The board tools' own token (the agents' MCP server): only a person's token or a script may ask through Ace.
  const tools = fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim();
  const before = (await feed()).length;
  assert.equal((await api('/api/system-bot/posts', { method: 'POST', json: ASK, headers: { Authorization: `Bearer ${tools}` } })).status, 403);
  assert.equal((await feed()).length, before);
});

const proposal = { message: 'Which build should ship?', key: 'release:stable', choices: ['First', 'Second', 'Third'] };
const configure = async (systemBot) => assert.equal((await api('/api/settings', { method: 'PUT', json: { systemBot } })).status, 200);
const resultPath = (id) => `/api/system-bot/posts/${encodeURIComponent(id)}`;

test('proposals require a key and one to three distinct plain labels', async () => {
  for (const invalid of [{ key: '' }, { key: undefined }, { choices: undefined }, { choices: [] },
    { choices: ['a', 'b', 'c', 'd'] }, { choices: ['a', ' a '] }, { choices: [' '] }, { choices: [{ do: 'send' }] }]) {
    assert.equal((await post({ ...proposal, ...invalid })).status, 400);
  }
});

test('proposals respect the switch, quiet hours and budget without queuing retries', async () => {
  await configure({ enabled: false });
  assert.equal((await post(proposal)).status, 403);
  await configure({ enabled: true, budgetPerDay: 1 });
  const results = await Promise.all([post({ ...proposal, urgent: true }), post(proposal)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 201]);
  const { id } = results[0].body;
  assert.equal(results[1].body.id, id);
  const path = resultPath(id);
  assert.deepEqual((await api(path)).body, { id, key: proposal.key, answer: null });
  const item = (await feed()).find(entry => entry.id === id);
  assert.equal(item.bot.involve, 'propose');
  assert.deepEqual(item.bot.choices.map(choice => choice.label), proposal.choices);
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await post({ ...proposal, key: 'another' })).status, 429);
  assert.equal((await api('/api/system-bot')).body.pending.length, 0);
  const tap = suffix => api(path + suffix, { method: 'POST' });
  assert.equal((await tap('/act/a9')).status, 409);
  assert.equal((await tap('/later')).status, 200);
  assert.equal((await api(path)).body.answer, null);
  const before = prompts.length;
  assert.equal((await tap('/act/a2')).status, 200);
  assert.equal(prompts.length, before);
  assert.equal((await tap('/no')).status, 409);
  assert.deepEqual((await api(path)).body.answer, { choice: 'Second' });
  assert.equal((await post(proposal)).body.id, id);
});

test('No is final, readable and exported as feedback', async () => {
  await configure({ enabled: true, budgetPerDay: 10 });
  const body = { ...proposal, key: 'declined' };
  const { id } = (await post(body)).body;
  const path = resultPath(id);
  assert.equal((await api(path + '/no', { method: 'POST' })).status, 200);
  assert.deepEqual((await api(path)).body.answer, { rejected: true });
  const { reactions } = (await api('/api/feedback')).body;
  assert.equal(reactions.find(entry => entry.postId === id).answer, 'no');
  assert.equal((await api(path + '/act/a1', { method: 'POST' })).status, 409);
  assert.equal((await post(body)).body.id, id);
  assert.equal((await api(resultPath('unknown'))).status, 404);
});

test('a chat reply resolves the proposal without disclosing its contents or context', async () => {
  await configure({ enabled: true, budgetPerDay: 10 });
  const body = { ...proposal, key: 'chat', context: 'private background' };
  const { id } = (await post(body)).body;
  const reply = await api(`/api/sessions/${encodeURIComponent(id)}/messages`, { method: 'POST', json: { text: 'Let us discuss' } });
  assert.equal(reply.status, 200);
  const chat = new QuickChats(srv.dataDir).get(prompts.at(-1).session_id);
  assert.deepEqual(chat.bot.choices, []);
  assert.equal(chat.bot.state, 'replied');
  assert.match(prompts.at(-1).text, /First[\s\S]*Second[\s\S]*Third/);
  assert.deepEqual((await api(resultPath(id))).body, { id, key: body.key, answer: { replied: true } });
  assert.equal((await post(body)).body.id, id);
});
