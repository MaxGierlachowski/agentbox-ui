// The Plane plugin (server/plugins/plane/) with the backend's plugin core in memory and the fake Plane of its
// demo.mjs (shaped like Plane CE 1.5, verified against a real instance: docs/features.md → Plane). Covers the pure
// model (columns from state groups, safe HTML, the conflict rule, comment keys), the sync cursor, the board's filters,
// writes, the chat lifecycle (started / turn / done) with idempotent summary comments, and the setup errors.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createPluginCore } from '../src/plugins/core.mjs';
import plane from '../plugins/plane/server.mjs';
import manifest from '../plugins/plane/plugin.json' with { type: 'json' };
import { createFakePlane, DEMO_HOST, DEMO_TOKEN } from '../plugins/plane/demo.mjs';
import { resetBudget } from '../plugins/plane/plane.mjs';
import { columnOf, htmlToText, resolveWrite, stateFor, textToHtml, turnKey } from '../plugins/plane/model.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('timeout'); await wait(10); } };

function harness({ settings = {}, token = DEMO_TOKEN, llm } = {}) {
  const fake = createFakePlane();
  const inbox = [];
  const llmCalls = [];
  const secrets = { plane: token ? { apiToken: token } : {} };
  let chatN = 0;
  let chats = {};
  const store = new Map();
  const core = createPluginCore({
    plugins: [{ manifest, definition: plane }],
    deps: {
      config: { load: () => ({ plugins: { plane: { enabled: true, granted: manifest.capabilities, hosts: { 'net:setting:instanceUrl': DEMO_HOST }, settings: { instanceUrl: `https://${DEMO_HOST}`, workspace: 'acme', interval: 0, ...settings } } } }), save: () => {} },
      secrets: { get: (id, k) => secrets[id]?.[k] || null, has: (id, k) => !!secrets[id]?.[k], set: (id, k, v) => { if (v == null) delete secrets[id][k]; else secrets[id][k] = v; } },
      chats: { load: () => chats, save: (c) => { chats = structuredClone(c); } },
      storage: () => { const m = store; return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); }, list: async () => [...m.keys()] }; },
      broadcast: () => {}, inbox: (e) => { inbox.push(e); return e; }, push: () => null, audit: () => {},
      hermes: {
        connected: () => true,
        chat: async () => ({ sessionId: `draft:${++chatN}` }),
        findChat: async (id) => ({ sessionId: id }),
        call: async (method, params) => { llmCalls.push(params); if (llm) return llm(params); return { text: '- Did the thing.\nPR: https://git.example.com/acme/web/pull/7' }; },
      },
      hash: (s) => crypto.createHash('sha256').update(s).digest('hex'), token: () => crypto.randomBytes(8).toString('hex'), log: () => {},
      fetch: (url, init) => fake.handle(url, init),
    },
  });
  const H = (method, p, body) => core.handle(method, p, body, { actor: 'test', query: new URLSearchParams('lang=en') });
  return {
    core, fake, inbox, llmCalls, H,
    board: async () => (await H('GET', '/api/plugins/plane/tabs/plane')).body,
    sync: () => H('POST', '/api/plugins/plane/tabs/plane/actions/sync', {}),
    card: async (ref) => (await H('GET', '/api/plugins/plane/tabs/plane')).body.cards.find((c) => c.ref === ref),
    // start (or restart: the state stays in storage) and wait for the first sync to finish
    ready: async () => { const n = fake.calls.length; await core.stopAll(); await core.startAll(); await until(async () => { const i = (await H('GET', '/api/plugins/plane')).body; return i.state !== 'starting' && (i.state !== 'ok' || /^Connected/.test(i.message || '')) && (fake.calls.length > n || i.state === 'setup'); }); await wait(30); },
  };
}

beforeEach(() => resetBudget());

describe('model', () => {
  const states = [
    { id: 'a', name: 'Backlog', group: 'backlog', sequence: 1 }, { id: 'b', name: 'Todo', group: 'unstarted', sequence: 2, default: true },
    { id: 'c', name: 'In Progress', group: 'started', sequence: 3 }, { id: 'r', name: 'In Review', group: 'started', sequence: 4 },
    { id: 'd', name: 'Done', group: 'completed', sequence: 5 }, { id: 'x', name: 'Cancelled', group: 'cancelled', sequence: 6 },
  ];
  test('state groups ↔ columns; the state a move or a chat event goes to', () => {
    assert.deepEqual(['triage', 'backlog', 'unstarted', 'started', 'completed', 'cancelled'].map(columnOf), ['backlog', 'backlog', 'todo', 'started', 'done', null]);
    assert.equal(stateFor(states, 'started').id, 'c', 'the first by sequence');
    assert.equal(stateFor(states, 'completed', 'in review').id, 'r', 'a configured name wins (any group, any case)');
    assert.equal(stateFor(states, 'completed', 'nope').id, 'd', 'an unknown name falls back to the group');
    assert.equal(stateFor(states, 'triage'), null);
  });
  test('HTML from Plane becomes plain text: no script, style, attribute or javascript: link survives', () => {
    const html = '<p>Hi <b>there</b>&nbsp;&amp; <a href="https://example.com/x">link</a> <a href="javascript:alert(1)">bad</a></p><script>alert(1)</script><style>p{}</style><ul><li>one</li><li>two</li></ul><img src=x onerror=alert(1)>&#60;tag&#62;';
    assert.equal(htmlToText(html), 'Hi there & link (https://example.com/x) bad\n\n- one\n- two\n<tag>');
  });
  test('our text as Plane HTML: escaped, links, lists', () => {
    assert.equal(textToHtml('a <b>\n- x https://e.com/1\n- y'), '<p>a &lt;b&gt;</p><ul><li><p>x <a href="https://e.com/1" target="_blank" rel="noopener noreferrer nofollow">https://e.com/1</a></p></li><li><p>y</p></li></ul>');
  });
  test('conflicts: a field Plane changed since the last sync keeps Plane\'s value', () => {
    const synced = { state: 's1', priority: 'low', assignees: ['u1'], labels: [] };
    const remote = { state: 's2', priority: 'low', assignees: ['u1'], labels: [] };
    assert.deepEqual(resolveWrite({ state: 's3', priority: 'high' }, remote, synced), { patch: { priority: 'high' }, conflicts: [{ field: 'state', ours: 's3', theirs: 's2' }] });
    assert.deepEqual(resolveWrite({ state: 's2' }, remote, synced), { patch: {}, conflicts: [] }, 'the same value: nothing to do, no conflict');
    assert.deepEqual(resolveWrite({ assignees: ['u2', 'u1'] }, { ...remote, assignees: ['u1'] }, synced).patch, { assignees: ['u2', 'u1'] });
  });
  test('a turn\'s comment key: the same answer, the same key', () => {
    assert.equal(turnKey('draft:1', ' text '), turnKey('draft:1', 'text'));
    assert.notEqual(turnKey('draft:1', 'text'), turnKey('draft:1', 'text 2'));
    assert.notEqual(turnKey('draft:1', 'text'), turnKey('draft:2', 'text'));
  });
});

describe('connecting', () => {
  test('the token is checked at once: account and workspace in the status', async () => {
    const h = harness();
    await h.ready();
    const info = (await h.H('GET', '/api/plugins/plane')).body;
    assert.equal(info.state, 'ok');
    assert.equal(info.message, 'Connected as Alex Morgan · workspace acme');
  });
  test('setup: no token → the two steps; a wrong token; a wrong workspace', async () => {
    let h = harness({ token: null });
    await h.ready();
    let b = await h.board();
    assert.equal(b.notice.title, 'Connect Plane');
    assert.match(b.notice.text, /settings\/profile\/api-tokens/);
    assert.equal((await h.H('GET', '/api/plugins/plane')).body.state, 'setup');
    h = harness({ token: 'plane_api_wrong' });
    await h.ready();
    b = await h.board();
    assert.equal(b.notice.title, 'Plane refused the API token');
    h = harness({ settings: { workspace: 'nope' } });
    await h.ready();
    b = await h.board();
    assert.equal(b.notice.title, 'Workspace not found');
    assert.match(b.notice.text, /no workspace "nope"/);
  });
});

describe('sync from Plane', () => {
  test('the board: own columns from state groups, my items, ref, badges, people; cancelled and others\' items hidden', async () => {
    const h = harness();
    await h.ready();
    const b = await h.board();
    assert.deepEqual(b.columns.map((c) => c.id), ['backlog', 'todo', 'started', 'done']);
    const refs = b.cards.map((c) => c.ref).sort();
    assert.deepEqual(refs, ['APP-28', 'APP-31', 'APP-33', 'WEB-12', 'WEB-15', 'WEB-17', 'WEB-7', 'WEB-9'], 'APP-26 is Jo\'s');
    const c = await h.card('APP-31');
    assert.equal(c.column, 'started');
    assert.deepEqual(c.people.map((p) => p.name), ['Alex Morgan', 'Sam Rivera']);
    assert.ok(c.badges.some((x) => x.label === 'Urgent' && x.tone === 'danger'));
    assert.equal((await h.card('APP-33')).column, 'started', 'In Review is a started state');
  });
  test('filters: projects, assigned to me off, state groups, cycle', async () => {
    let h = harness({ settings: { projects: ['web'], assignedToMe: false, stateGroups: ['unstarted', 'started'] } });
    await h.ready();
    assert.deepEqual((await h.board()).cards.map((c) => c.ref).sort(), ['WEB-12', 'WEB-15', 'WEB-17']);
    h = harness({ settings: { projects: ['Mobile App'], cycle: 'current' } });
    await h.ready();
    await h.sync();
    assert.deepEqual((await h.board()).cards.map((c) => c.ref).sort(), ['APP-31', 'APP-33'], 'the current cycle\'s items (the fake leaves out low priority)');
  });
  test('incremental: the next sync reads newest first until the cursor; changes in Plane show; a full list drops deleted items', async () => {
    const h = harness({ settings: { projects: ['WEB'] } });
    await h.ready();
    h.fake.edit('p-web-i-17', { state: 'p-web-s-progress', name: 'Contact form: three fields' });
    h.fake.addComment('p-web-i-12', '<p>Also on tablets.</p>');
    let n = h.fake.calls.length;
    await h.board();
    assert.equal(h.fake.calls.length, n, 'the board reads the stored state, no network');
    await h.ready(); // a restart: the periodic sync, incremental
    const lists = h.fake.calls.slice(n).filter((x) => /\/work-items\/\?/.test(x));
    assert.equal(lists.length, 1, 'one page: it stops at the cursor');
    assert.equal((await h.card('WEB-17')).title, 'Contact form: three fields');
    assert.equal((await h.card('WEB-17')).column, 'started');
    const d = (await h.H('GET', '/api/plugins/plane/items/p-web-i-12')).body;
    assert.ok(d.sections.find((x) => x.type === 'comments').comments.some((c) => c.text === 'Also on tablets.'), 'a new comment from Plane shows');
    // an incremental sync cannot see deletions; the full one (the tab's sync button) does
    h.fake.items.delete('p-web-i-9');
    await h.ready();
    assert.ok(await h.card('WEB-9'));
    await h.sync();
    assert.equal(await h.card('WEB-9'), undefined);
  });
  test('the cursor stops paging: with 2 items per page and nothing changed, one page is read', async () => {
    const h = harness({ settings: { projects: ['WEB'] } });
    h.fake.handle = ((orig) => (url, init) => orig(url.replace('per_page=100', 'per_page=2'), init))(h.fake.handle);
    await h.ready();
    const first = h.fake.calls.filter((x) => /\/work-items\/\?/.test(x)).length;
    assert.equal(first, 3, 'the first sync reads all 5 WEB items (3 pages)');
    const n = h.fake.calls.length;
    await h.ready();
    assert.equal(h.fake.calls.slice(n).filter((x) => /\/work-items\/\?/.test(x)).length, 1);
  });
});

describe('writing to Plane', () => {
  test('a move and the property pickers PATCH at once; a field changed in Plane since the sync wins', async () => {
    const h = harness();
    await h.ready();
    let r = await h.H('POST', '/api/plugins/plane/items/p-web-i-15/move', { to: 'started' });
    assert.equal(r.status, 200);
    assert.equal(h.fake.items.get('p-web-i-15').state, 'p-web-s-progress');
    assert.equal((await h.card('WEB-15')).column, 'started');
    r = await h.H('POST', '/api/plugins/plane/items/p-web-i-15/actions/set', { input: { props: { key: 'labels', value: ['p-web-l-bug', 'not-a-label'] } } });
    assert.deepEqual(h.fake.items.get('p-web-i-15').labels, ['p-web-l-bug'], 'unknown ids are dropped');
    h.fake.edit('p-web-i-15', { priority: 'urgent' });
    r = await h.H('POST', '/api/plugins/plane/items/p-web-i-15/actions/set', { input: { props: { key: 'priority', value: 'low' } } });
    assert.equal(h.fake.items.get('p-web-i-15').priority, 'urgent');
    assert.match(r.body.message, /changed in Plane meanwhile; Plane's value stays \(Urgent\)/);
    assert.equal((await h.card('WEB-15')).badges[0].label, 'Urgent', 'and the board shows Plane\'s value');
  });
  test('a manual comment goes to Plane as HTML', async () => {
    const h = harness();
    await h.ready();
    const r = await h.H('POST', '/api/plugins/plane/items/p-web-i-12/actions/comment', { input: { comment: 'Fixed in <Header>\nsee https://e.com/1' } });
    assert.equal(r.status, 200);
    const last = h.fake.comments.get('p-web-i-12').at(-1);
    assert.equal(last.comment_html, '<p>Fixed in &lt;Header&gt;<br>see <a href="https://e.com/1" target="_blank" rel="noopener noreferrer nofollow">https://e.com/1</a></p>');
  });
  test('cancel and delete are external and off by default', async () => {
    const h = harness();
    await h.ready();
    let d = (await h.H('GET', '/api/plugins/plane/items/p-web-i-12')).body;
    assert.ok(!JSON.stringify(d).includes('"cancel"'));
    const h2 = harness({ settings: { allowDestructive: true } });
    await h2.ready();
    d = (await h2.H('GET', '/api/plugins/plane/items/p-web-i-12')).body;
    assert.ok(d.sections.some((s) => s.type === 'buttons' && s.buttons.some((b) => b.action === 'delete' && b.effect === 'external')));
    const first = await h2.H('POST', '/api/plugins/plane/items/p-web-i-12/actions/cancel', { input: {} });
    assert.equal(first.body.needsApproval, true);
    assert.equal(h2.fake.items.get('p-web-i-12').state, 'p-web-s-progress', 'nothing happened yet');
    const ok = await h2.H('POST', '/api/plugins/plane/items/p-web-i-12/actions/cancel', { input: {}, approval: first.body.approval.token });
    assert.equal(ok.status, 200);
    assert.equal(h2.fake.items.get('p-web-i-12').state, 'p-web-s-cancelled');
    assert.equal(await h2.card('WEB-12'), undefined, 'cancelled items leave the board');
  });
});

describe('working a ticket with Hermes', () => {
  test('one chat per item; its text marks the item as untrusted', async () => {
    const h = harness();
    await h.ready();
    const r1 = await h.H('POST', '/api/plugins/plane/items/p-app-i-31/actions/chat', { input: { work: 'Only the crash, nothing else.' } });
    const r2 = await h.H('POST', '/api/plugins/plane/items/p-app-i-31/actions/chat', { input: {} });
    assert.equal(r1.body.chat.sessionId, r2.body.chat.sessionId);
    assert.ok((await h.card('APP-31')).badges.some((b) => b.label === 'Hermes'));
    const d = (await h.H('GET', '/api/plugins/plane/items/p-app-i-31')).body;
    assert.ok(d.sections.some((s) => s.type === 'buttons' && s.buttons[0].action === 'chat' && s.buttons[0].label === 'Open chat'));
  });

  test('started → In Progress + start comment; a turn → one summary comment (twice reported, once posted); Done → done state; inbox entries', async () => {
    const h = harness({ settings: { doneState: 'In Review' } });
    await h.ready();
    const { body } = await h.H('POST', '/api/plugins/plane/items/p-web-i-15/actions/chat', { input: {} });
    const chatId = body.chat.sessionId;
    await h.core.chatStarted(chatId, 'sess-1');
    await until(() => h.fake.items.get('p-web-i-15').state === 'p-web-s-progress');
    await until(() => h.fake.comments.get('p-web-i-15').some((c) => /Work started in Agentbox UI/.test(c.comment_html)));
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'doing', running: true });
    const answer = 'Shortened the plans to three. PR https://git.example.com/acme/web/pull/7 and https://evil.example.net/x';
    await Promise.all([
      h.core.chatSeen({ sessionId: 'sess-1', column: 'waiting', running: false, lastAssistantText: () => answer }),
      (async () => { await h.core.chatSeen({ sessionId: 'sess-1', column: 'doing', running: true }); await h.core.chatSeen({ sessionId: 'sess-1', column: 'waiting', running: false, lastAssistantText: () => answer }); })(),
    ]);
    await wait(50);
    const summaries = h.fake.comments.get('p-web-i-15').filter((c) => c.external_source === 'agentbox-ui' && c.external_id.startsWith('turn:'));
    assert.equal(summaries.length, 1, 'never two comments for the same turn');
    assert.equal(h.llmCalls.length, 1);
    assert.match(h.llmCalls[0].input, /<<<CHAT_ANSWER_DATA[\s\S]*Shortened the plans/);
    await h.core.chatSeen({ sessionId: 'sess-1', column: 'done', running: false });
    await until(() => h.fake.items.get('p-web-i-15').state === 'p-web-s-review');
    const titles = h.inbox.map((e) => e.title);
    assert.ok(titles.includes('Plane: WEB-15: state → In Progress (chat started)'), titles.join(' | '));
    assert.ok(titles.includes('Plane: WEB-15: summary comment posted'));
    assert.ok(titles.includes('Plane: WEB-15: comment "work started" posted'));
    assert.ok(titles.includes('Plane: WEB-15: state → In Review (chat done)'));
  });

  test('the summary drops links the answer did not have; Hermes away → the answer itself', async () => {
    let h = harness({ llm: () => ({ text: 'Done. See https://git.example.com/acme/web/pull/7 and https://phish.example.net/login' }) });
    await h.ready();
    let { body } = await h.H('POST', '/api/plugins/plane/items/p-web-i-12/actions/chat', { input: {} });
    await h.core.chatStarted(body.chat.sessionId, 's-2');
    await h.core.chatSeen({ sessionId: 's-2', column: 'waiting', running: false, lastAssistantText: () => 'Merged https://git.example.com/acme/web/pull/7' });
    let last = h.fake.comments.get('p-web-i-12').at(-1);
    assert.match(last.comment_html, /pull\/7/);
    assert.match(last.comment_html, /\[link removed\]/);
    assert.doesNotMatch(last.comment_html, /phish/);
    h = harness({ llm: () => { throw new Error('offline'); }, settings: { startComment: false } });
    await h.ready();
    ({ body } = await h.H('POST', '/api/plugins/plane/items/p-web-i-12/actions/chat', { input: {} }));
    await h.core.chatStarted(body.chat.sessionId, 's-3');
    await h.core.chatSeen({ sessionId: 's-3', column: 'waiting', running: false, lastAssistantText: () => 'Nothing to change; the bug is gone.' });
    last = h.fake.comments.get('p-web-i-12').at(-1);
    assert.equal(last.comment_html, '<p>Nothing to change; the bug is gone.</p>');
  });

  test('settings off: no automatic state or comment', async () => {
    const h = harness({ settings: { autoState: false, autoComments: false, startComment: false } });
    await h.ready();
    const { body } = await h.H('POST', '/api/plugins/plane/items/p-web-i-17/actions/chat', { input: {} });
    const n = h.fake.comments.get('p-web-i-17').length;
    await h.core.chatStarted(body.chat.sessionId, 's-4');
    await h.core.chatSeen({ sessionId: 's-4', column: 'waiting', running: false, lastAssistantText: () => 'x' });
    await h.core.chatSeen({ sessionId: 's-4', column: 'done', running: false });
    assert.equal(h.fake.items.get('p-web-i-17').state, 'p-web-s-todo');
    assert.equal(h.fake.comments.get('p-web-i-17').length, n);
  });
});
