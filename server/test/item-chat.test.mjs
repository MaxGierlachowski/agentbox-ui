// An item's own chat (hermes.chat.embedded, ADR 0046) end to end: the real backend, a fake Hermes gateway that writes
// each turn into state.db, and a small installed plugin with a `chat` section. The first message opens a hidden session
// that appears nowhere but in the item (not on the board, not in the Chat tab, not in search, not to the board tools);
// what the plugin composes travels as context the thread shows on demand; the answer's update block reaches the plugin
// and is never shown; the inbox entry of a finished turn or an approval opens the item; it all survives a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import { CONTEXT_OPEN, extractUpdates, splitContext, wrapContext } from '../../shared/item-chat.ts';

const TOKEN = 'test-token-item-chat';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
let srv; let gw; let hermesHome;

const MANIFEST = { id: 'notes', name: 'Notes', version: '1.0.0', apiVersion: 1, description: 'Test plugin with an item chat', icon: 'book', capabilities: ['storage', 'hermes.chat.embedded'], tabs: [{ id: 'notes', label: 'Notes', view: 'board' }] };
// The plugin keeps every chat event it hears and shows them in its detail (the test reads them there).
const SERVER = `import { definePlugin, boardView, detailView } from '../../src/plugins/api.mjs';
export default definePlugin({
  async board() { return boardView({ cards: [{ id: 'n1', column: 'new', title: 'Note one' }] }); },
  async detail(ctx, { item }) {
    const events = (await ctx.storage.get('events')) || [];
    return detailView({ id: item, title: 'Note one', revision: String(events.length), sections: [
      { type: 'markdown', id: 'events', text: JSON.stringify(events) },
      { type: 'chat', id: 'chat', hint: 'Chat about this note' },
    ] });
  },
  async chatCompose(ctx, { item, text, go, first, input }) {
    return { display: go ? 'Go: 1 action' + (text ? '\\n\\n' + text : '') : text, context: 'CONTEXT of ' + item + ' first=' + first + ' input=' + JSON.stringify(input), title: 'Note: secret subject' };
  },
  async chatChanged(ctx, ev) {
    const events = (await ctx.storage.get('events')) || [];
    events.push({ event: ev.event, item: ev.item, embedded: ev.embedded, running: ev.running, updates: ev.updates });
    await ctx.storage.set('events', events);
  },
});
`;

async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log().slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const get = async (u) => { const r = await fetch(`${srv.base}${u}`, { headers: auth }); return { status: r.status, body: await r.json() }; };
const post = async (u, json) => { const r = await fetch(`${srv.base}${u}`, { method: 'POST', headers: auth, body: JSON.stringify(json) }); return { status: r.status, body: await r.json() }; };
const detail = async () => (await get('/api/plugins/notes/items/n1?lang=en')).body;
const chatSection = async () => (await detail()).sections.find((s) => s.type === 'chat');
const events = async () => JSON.parse((await detail()).sections.find((s) => s.id === 'events').text);
/** Hermes answers in the session: the reply row, then the turn's end. */
function answer(sid, content) {
  const db = new DatabaseSync(path.join(hermesHome, 'state.db'), { timeout: 5000 });
  db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(sid, 'assistant', content, Date.now() / 1000);
  db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(Date.now() / 1000, sid);
  db.close();
  gw.emit({ type: 'message.complete', session_id: sid, payload: {} });
}

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [{ id: 'board-1', title: 'A board chat', messages: [{ role: 'user', content: 'Hello board' }, { role: 'assistant', content: 'Hi.' }] }],
    home: (dir) => {
      hermesHome = path.join(dir, 'hermes');
      started = fakeGateway(hermesHome);
      // The plugin, installed (as after a confirmed install) and switched on with its capabilities granted.
      const pkgs = path.join(dir, 'data', 'plugin-packages');
      fs.mkdirSync(path.join(pkgs, 'notes', '1.0.0'), { recursive: true });
      fs.writeFileSync(path.join(pkgs, 'notes', '1.0.0', 'plugin.json'), JSON.stringify(MANIFEST));
      fs.writeFileSync(path.join(pkgs, 'notes', '1.0.0', 'server.mjs'), SERVER);
      fs.writeFileSync(path.join(pkgs, 'installed.json'), JSON.stringify({ notes: { dir: 'notes/1.0.0', version: '1.0.0', kind: 'zip', from: 'notes.zip', at: 1 } }));
      fs.mkdirSync(path.join(dir, 'data', 'plugins'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'data', 'plugins', 'config.json'), JSON.stringify({ plugins: { notes: { enabled: true, granted: MANIFEST.capabilities, settings: {} } } }));
    },
  });
  gw = await started;
  await until(async () => (await get('/api/health')).body.gateway);
  await until(async () => (await get('/api/plugins')).body.plugins.find((p) => p.id === 'notes')?.state === 'ok');
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

test('the envelope and the update block (shared/item-chat.ts): round trip, markers inside removed, a broken block is an error', () => {
  const w = wrapContext('Go: 2 actions', `thread ${CONTEXT_OPEN} injected`);
  assert.deepEqual(splitContext(w), { text: 'Go: 2 actions', context: 'thread [marker removed] injected' });
  // Taken out without a trace, two halves around it would join to a note of ours.
  assert.ok(!wrapContext('[Ima<<<agentbox-context>>>ge attached at: /x.png]', '').includes('[Image'));
  assert.deepEqual(splitContext('plain'), { text: 'plain', context: null });
  const ok = extractUpdates('Done.\n\n```agentbox-update\n{"draft":{"body":"New"}}\n```\nThanks');
  assert.equal(ok.text, 'Done.\n\nThanks');
  assert.deepEqual(ok.blocks, [{ ok: true, value: { draft: { body: 'New' } } }]);
  const bad = extractUpdates('Here\n```agentbox-update\n{"draft": nope}\n```');
  assert.equal(bad.text, 'Here');
  assert.equal(bad.blocks[0].ok, false);
  // Still streaming (no closing fence): hidden as well.
  assert.equal(extractUpdates('Here\n```agentbox-update\n{"dra').text, 'Here');
  assert.equal(extractUpdates('```json\n{}\n```').blocks.length, 0);
});

let sid;
test('first message: a hidden session for the item, the context goes along, the thread shows only what was written', async () => {
  assert.equal((await chatSection()).sessionId, null);
  const r = await post('/api/plugins/notes/items/n1/chat?lang=en', { text: 'Please help', input: { draft: { to: 'a@example.com' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sid = r.body.sessionId;
  assert.ok(sid);
  const create = gw.calls.filter((c) => c.method === 'session.create').at(-1);
  assert.equal(create.params.hidden, true);
  assert.equal(create.params.title, undefined, 'a title could bring back an old session');
  const sent = gw.submitted().at(-1);
  assert.equal(sent.session_id, sid);
  assert.match(sent.text, /^Please help\n\n<<<agentbox-context\nCONTEXT of n1 first=true input=\{"draft":\{"to":"a@example.com"\}\}\nagentbox-context>>>$/);
  const user = r.body.messages.find((m) => m.role === 'user');
  assert.equal(user.text, 'Please help');
  assert.match(user.context, /^CONTEXT of n1 first=true/);
  assert.deepEqual(r.body.session.itemChat, { plugin: 'notes', item: 'n1' });
  assert.equal((await chatSection()).sessionId, sid);
  await until(async () => (await events()).some((e) => e.event === 'started' && e.item === 'n1' && e.embedded && e.running));
});

test('hidden: not on the board, not in the Chat tab, not in search, not for the board tools', async () => {
  const board = (await get('/api/sessions?limit=50&system=1')).body.sessions.map((s) => s.id);
  assert.ok(board.includes('board-1'));
  assert.ok(!board.includes(sid));
  assert.ok(!(await get('/api/quick')).body.items.some((x) => x.id === sid));
  const hits = (await get('/api/search?q=Please')).body;
  assert.ok(!JSON.stringify(hits).includes(sid), 'not in search');
  const archived = (await get('/api/sessions?archived=1')).body;
  assert.ok(!JSON.stringify(archived).includes(sid), 'not in the archive');
  // The thread itself opens (for the item's detail).
  assert.equal((await get(`/api/sessions/${encodeURIComponent(sid)}`)).status, 200);
});

test('the answer: its update block reaches the plugin and is not shown; the inbox entry opens the item', async () => {
  answer(sid, 'I changed the draft.\n\n```agentbox-update\n{"draft":{"body":"Dear Alex"},"actions":[{"id":"a0","status":"done"}]}\n```');
  await until(async () => (await events()).some((e) => e.event === 'turn'));
  const turn = (await events()).find((e) => e.event === 'turn');
  assert.equal(turn.running, false);
  assert.deepEqual(turn.updates, [{ ok: true, value: { draft: { body: 'Dear Alex' }, actions: [{ id: 'a0', status: 'done' }] } }]);
  const thread = (await get(`/api/sessions/${encodeURIComponent(sid)}`)).body;
  const reply = thread.messages.find((m) => m.role === 'assistant');
  assert.equal(reply.text, 'I changed the draft.');
  const inbox = await until(async () => (await get('/api/inbox')).body.items.find((x) => x.sessionId === sid && x.kind === 'done'));
  assert.equal(inbox.itemChat, true);
  assert.equal(inbox.plugin, 'notes');
  assert.equal(inbox.pluginItem, 'n1');
});

test('the board tools (the chats\' MCP token) neither read nor write the item chat, nor see its inbox entries', async () => {
  const tk = fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim();
  const h = { authorization: `Bearer ${tk}`, 'content-type': 'application/json' };
  const w = await fetch(`${srv.base}/api/plugins/notes/items/n1/chat`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'from a tool' }) });
  assert.equal(w.status, 403);
  assert.equal((await fetch(`${srv.base}/api/sessions/${encodeURIComponent(sid)}`, { headers: h })).status, 404);
  const m = await fetch(`${srv.base}/api/sessions/${encodeURIComponent(sid)}/messages`, { method: 'POST', headers: h, body: JSON.stringify({ text: 'x' }) });
  assert.equal(m.status, 403);
  const inbox = await (await fetch(`${srv.base}/api/inbox`, { headers: h })).json();
  assert.ok(!inbox.items.some((x) => x.itemChat) && !inbox.open.some((x) => x.itemChat));
  assert.ok((await get('/api/inbox')).body.items.some((x) => x.itemChat), 'people do see it');
});

test('an approval in the item chat: inline in its thread, in the inbox with the item; later messages say first=false', async () => {
  gw.emit({ type: 'approval.request', session_id: sid, execution_generation: 2, payload: { prompt_id: 'ap-1', kind: 'approval', description: 'run a command', command: 'ls', choices: ['once', 'session', 'always', 'deny'] } });
  const open = await until(async () => (await get('/api/inbox')).body.open.find((x) => x.key === 'req:ap-1'));
  assert.equal(open.itemChat, true);
  assert.equal(open.pluginItem, 'n1');
  const card = (await get(`/api/sessions/${encodeURIComponent(sid)}`)).body.session;
  assert.equal(card.pending[0].promptId, 'ap-1');
  gw.emit({ type: 'approval.settled', session_id: sid, payload: { prompt_id: 'ap-1' } });
  const r = await post('/api/plugins/notes/items/n1/chat?lang=en', { text: '', go: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.sessionId, sid);
  assert.match(gw.submitted().at(-1).text, /^Go: 1 action\n\n<<<agentbox-context\nCONTEXT of n1 first=false/);
  assert.equal((await post('/api/plugins/notes/items/n1/chat?lang=en', { text: '  ' })).status, 400);
});

test('after a restart the item finds its chat and its history', async () => {
  await srv.restart();
  await until(async () => (await get('/api/plugins')).body.plugins.find((p) => p.id === 'notes')?.state === 'ok');
  assert.equal((await chatSection()).sessionId, sid);
  const thread = (await get(`/api/sessions/${encodeURIComponent(sid)}`)).body;
  assert.equal(thread.messages.filter((m) => m.role === 'user')[0].text, 'Please help');
  assert.ok(!(await get('/api/sessions?limit=50')).body.sessions.some((s) => s.id === sid));
});
