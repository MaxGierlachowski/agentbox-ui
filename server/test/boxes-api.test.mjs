// The routes, the live event and the board of connected boxes (ADR 0055), on the real server with a fake agentbox.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { SECRET, person, startTeam, until } from './helpers/team.mjs';

const [olga, mia, vic] = [person('olga', 'owner'), person('mia', 'member'), person('vic', 'viewer')];
const link = { id: 'link', name: 'CFO box', state: 'active', person: 'Anna', contact: 'mia', online: true, seenAt: null, outdated: false };
const agentbox = { sent: [], calls: [] };
let box;

before(async () => {
  agentbox.server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    agentbox.calls.push([req.method, req.url, req.headers['x-agentbox-proxy-secret'] === SECRET, req.headers['x-agentbox-via']]);
    if (req.method === 'POST') agentbox.sent.push(JSON.parse(body));
    res.end(JSON.stringify(req.method === 'GET' ? { connections: [link] } : { ok: true }));
  });
  await new Promise((resolve) => agentbox.server.listen(0, '127.0.0.1', resolve));
  const env = { AGENTBOX_UI_BOXES: '1', AGENTBOX_UI_BOX_URL: `http://127.0.0.1:${agentbox.server.address().port}` };
  box = await startTeam(env, { sessions: [{ id: 'card', title: 'Set up monitoring', messages: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }] }] });
  for (const who of [olga, mia, vic]) await box.api(who, 'GET', '/api/health');
  await until(async () => (await box.api(mia, 'GET', '/api/boxes')).body.boxes.length, 'the connections');
});
after(async () => { await box?.stop(); agentbox.server.close(); });

const news = async (body) => { const r = await box.internal('POST', '/api/internal/boxes', body); return { status: r.status, body: await r.json() }; };
const ask = (more = {}) => ({ id: crypto.randomUUID(), question: crypto.randomUUID(), at: new Date().toISOString(), from: { kind: 'ace', name: 'Ace' }, type: 'ask', kind: 'question', text: 'Which cost centre?', state: 'open', ...more });

test('it reads the connections with the secret and names no person', () => {
  assert.deepEqual(agentbox.calls[0], ['GET', '/api/internal/boxes', true, undefined]);
});

test('somebody asks for a card: agentbox gets it, the card waits, the answer comes back live', async () => {
  const stream = await box.listen(olga);
  const other = await box.listen(vic);
  const asked = await box.api(olga, 'POST', '/api/boxes/link/questions', { text: 'Which cost centre?', card: 'card' });
  assert.equal(asked.status, 200);
  const { id } = asked.body.question;
  const { connection, message } = await until(() => agentbox.sent[0], 'the message');
  assert.deepEqual([connection, message.type, message.text, message.card, message.from, message.question], ['link', 'ask', 'Which cost centre?', 'Set up monitoring', { kind: 'person', name: 'Olga' }, id]);
  const card = async () => (await box.api(olga, 'GET', '/api/sessions/card')).body;
  const { asks } = (await card()).session ?? await card();
  assert.deepEqual([asks.question, asks.box, asks.person], [id, 'CFO box', 'Anna']);
  assert.deepEqual((await box.api(olga, 'GET', '/api/boxes/questions?card=card')).body.questions.map((q) => q.id), [id]);

  const answer = ask({ question: id, type: 'answer', kind: undefined, text: 'It is 4210.', by: 'Anna', state: 'answered' });
  assert.deepEqual((await news({ connection: 'link', messages: [answer] })).body, { results: [{ id: answer.id, result: 'ok' }] });
  assert.deepEqual((await news({ connection: 'link', messages: [answer] })).body, { results: [{ id: answer.id, result: 'known' }] });
  await until(() => stream.events.some((e) => e.event === 'boxes' && e.data.question?.state === 'answered'), 'the live event');
  await until(() => stream.events.some((e) => e.event === 'session' && e.data.id === 'card' && !e.data.asks), 'the card');
  assert.ok(other.events.every((e) => e.event !== 'boxes' || !e.data.question), 'nobody else gets the question');
  stream.stop(); other.stop();
});

test('they ask: only the person in charge has it in the inbox, and answers', async () => {
  const m = ask();
  await news({ connection: 'link', messages: [m] });
  const inbox = async (who) => (await box.api(who, 'GET', '/api/inbox')).body;
  assert.deepEqual((await inbox(mia)).boxes.open.map((q) => q.id), [m.question]);
  assert.deepEqual([(await inbox(olga)).boxes.open, (await inbox(vic)).boxes.open, (await inbox(mia)).open], [[], [], []]);
  assert.equal((await box.api(vic, 'GET', `/api/boxes/questions/${m.question}`)).status, 404);
  const no = await box.api(vic, 'POST', `/api/boxes/questions/${m.question}/answer`, { action: 'decline' });
  assert.deepEqual([no.status, no.body.code], [409, 'missing_right']);
  const yes = await box.api(mia, 'POST', `/api/boxes/questions/${m.question}/answer`, { action: 'send', text: 'It is 4210.', release: 'Cost centre: 4210' });
  assert.equal(yes.body.question.state, 'answered');
  const over = await box.api(mia, 'POST', `/api/boxes/questions/${m.question}/answer`, { action: 'decline' });
  assert.deepEqual([over.status, over.body.code], [409, 'over']);
  const { facts } = (await box.api(mia, 'GET', '/api/boxes/link/released')).body;
  assert.equal((await box.api(mia, 'PATCH', `/api/boxes/link/released/${facts[0].id}`, { text: 'Cost centre: 4300' })).body.fact.text, 'Cost centre: 4300');
  assert.equal((await box.api(mia, 'DELETE', `/api/boxes/link/released/${facts[0].id}`)).status, 200);
  assert.deepEqual((await box.api(mia, 'GET', '/api/boxes/link/released')).body.facts, []);
});

test('the way in is for agentbox alone', async () => {
  for (const headers of [{}, { 'X-Agentbox-Proxy-Secret': 'wrong-secret-000000' }]) assert.equal((await box.internal('POST', '/api/internal/boxes', { connections: [] }, headers)).status, 404);
  assert.equal((await news({})).status, 400);
  assert.equal((await box.api(olga, 'GET', '/api/boxes/ace')).status, 409, 'nor are the tools of Ace for people');
});
