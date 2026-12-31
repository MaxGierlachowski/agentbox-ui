// Slash commands in a chat (docs/features.md "Slash commands"): the menu from Hermes' catalog, and a picked entry
// that really runs. The run tests go through the real server and a fake Hermes gateway (helpers/fake-gateway.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { slashMenu } from '../src/slash-commands.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const CATALOG = {
  pairs: [
    ['/status', 'Show what Hermes is doing (usage: /status [all])'], ['/clear', 'Clear the screen'], ['/logs', 'Recent log lines'],
    ['/standup', 'Our own command'], ['/release-notes', 'Write the release notes.'], ['/wrap-up', 'Close what is open.'],
  ],
  commands: { '/status': { slash_exec: true }, '/clear': { slash_exec: false } },
  categories: [{ name: 'Session', pairs: [['/status', ''], ['/clear', '']] }, { name: 'TUI', pairs: [['/logs', '']] }],
  skills: { '/release-notes': { usage: 3 }, '/wrap-up': { usage: 0 } },
};
const SKILLS = [{ name: 'release-notes', category: 'writing' }, { name: 'Wrap_Up', category: 'shortcuts' }];
const MENU = [
  { name: 'wrap-up', description: 'Close what is open.', kind: 'shortcut' },
  { name: 'release-notes', description: 'Write the release notes.', kind: 'skill' },
  { name: 'status', description: 'Show what Agentbox is doing', kind: 'command' },
  { name: 'standup', description: 'Our own command', kind: 'command' },
];

test('menu: shortcuts first, then skills, then the commands this session can run', () => {
  assert.deepEqual(slashMenu(CATALOG, SKILLS), MENU);
});

test('menu: without the skill list the skills stay, in one group', () => {
  assert.deepEqual(slashMenu(CATALOG).map((entry) => `${entry.kind}:${entry.name}`), ['skill:release-notes', 'skill:wrap-up', 'command:status', 'command:standup']);
  assert.deepEqual(slashMenu(null), []);
});

const TOKEN = 'test-token-slash';
const api = (srv, url, { json, token = TOKEN } = {}) => fetch(`${srv.base}${url}`, { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(json ? { method: 'POST', body: JSON.stringify(json) } : {}) });
async function until(srv, check, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log()}`);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

const expanded = (words) => `[IMPORTANT: The user has invoked the "wrap-up" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]\n\nStep one.\n\n---\n\nStep two.\n\nThe user has provided the following instruction alongside the skill invocation: ${words}`;
const refusal = (reason) => { throw Object.assign(new Error(reason), { code: 4001, data: { reason } }); };
/** Hermes' slash.exec, as far as the tests need it. */
const slashExec = ({ command }) => {
  if (command.startsWith('/wrap-up')) return { type: 'skill', name: 'wrap-up', message: expanded(command.slice(9)), display: command };
  if (command === '/status') return { type: 'exec', output: 'Hermes is idle' };
  if (command === '/broken') return refusal('admission_closed');
  return refusal('unsupported_command');
};

/** The server with one chat whose first turn is over. */
async function withChat(run) {
  let started;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers: { 'slash.exec': slashExec, 'commands.catalog': () => CATALOG }, skills: SKILLS }); },
  });
  const gw = await started;
  try {
    await until(srv, async () => (await (await api(srv, '/api/health')).json()).gateway);
    const { session } = await (await api(srv, '/api/sessions', { json: { text: 'Start', images: [], audio: null } })).json();
    await until(srv, () => gw.submitted().find((sent) => sent.session_id === session.id));
    gw.emit({ type: 'message.complete', session_id: session.id, payload: {} });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const write = (text, more = {}) => api(srv, `/api/sessions/${encodeURIComponent(session.id)}/messages`, { json: { text, images: [], audio: null, ...more.body }, token: more.token });
    await run({ srv, gw, id: session.id, write, later: () => gw.submitted().slice(1), ran: () => gw.calls.filter((call) => call.method === 'slash.exec').map((call) => call.params.command) });
  } finally { await gw.close(); await srv.stop(); }
}

test('GET /api/sessions/:id/commands: the menu of that chat', () => withChat(async ({ srv, id }) => {
  const res = await api(srv, `/api/sessions/${encodeURIComponent(id)}/commands`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { commands: MENU });
  assert.equal((await api(srv, '/api/sessions/unknown/commands')).status, 404);
}));

test('a skill with words: its instructions start the turn, the thread shows what was typed', () => withChat(async ({ write, later, ran }) => {
  const res = await write('/wrap-up only the open tasks');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(ran(), ['/wrap-up only the open tasks']);
  assert.deepEqual(later().map((sent) => [sent.text, sent.title_preview]), [[expanded('only the open tasks'), '/wrap-up only the open tasks']]);
  const mine = body.messages.filter((message) => message.role === 'user').slice(1);
  assert.deepEqual(mine.map((message) => message.text), ['/wrap-up only the open tasks'], 'once: the outbox entry found its row');
  assert.equal(body.command, undefined);
}));

test('a skill with a document: both arrive, and the words stay the words', () => withChat(async ({ write, later }) => {
  const body = await (await write('/wrap-up with this', { body: { files: [{ name: 'plan.txt', type: 'text/plain', data: Buffer.from('plan').toString('base64') }] } })).json();
  assert.ok(later()[0].text.startsWith(expanded('with this')));
  assert.match(later()[0].text, /plan.*\.txt/);
  const message = body.messages.filter((entry) => entry.role === 'user').at(-1);
  assert.equal(message.text, '/wrap-up with this');
  assert.equal(message.attachments.length, 1);
}));

test('a command that only answers: the answer comes back, no turn starts', () => withChat(async ({ write, later }) => {
  const res = await write('/status', { body: { images: [{ name: 'a.png', type: 'image/png', data: 'AAAA' }] } });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body.command, { name: '/status', output: 'Agentbox is idle', attachmentsUnused: true });
  assert.equal(body.session.running, false);
  assert.equal(body.messages.filter((message) => message.role === 'user').length, 1);
  assert.equal(later().length, 0);
}));

test('a command Hermes runs only as a sent message goes there as typed; a path is no command', () => withChat(async ({ write, later, ran }) => {
  await write('/compact');
  await write('/srv/app is broken');
  assert.deepEqual(later().map((sent) => sent.text), ['/compact', '/srv/app is broken']);
  assert.deepEqual(ran(), ['/compact']);
}));

test('a refused command is an error, never sent as text', () => withChat(async ({ write, later }) => {
  const res = await write('/broken');
  assert.equal(res.status, 502);
  assert.equal(later().length, 0);
}));

test('text of an agent (MCP token) never runs a command through slash.exec', () => withChat(async ({ srv, write, ran }) => {
  const token = fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim();
  assert.equal((await write('/status', { token, body: { images: undefined, audio: undefined } })).status, 200);
  assert.deepEqual(ran(), []);
}));
