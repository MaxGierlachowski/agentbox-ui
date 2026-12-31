// Slash commands in a chat (docs/features.md "Slash commands"): the menu from Hermes' catalog, and a picked entry
// that really runs. The run tests go through the real server and a fake Hermes gateway (helpers/fake-gateway.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runSlashCommand, slashMenu } from '../src/slash-commands.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';
import { person, startTeam } from './helpers/team.mjs';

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

const expanded = (words) => `[IMPORTANT: The user has invoked the "wrap-up" skill, indicating they want you to follow its instructions. The full skill content is loaded below.]\n\nStep one.\n\n---\n\nStep two.${words && `\n\nThe user has provided the following instruction alongside the skill invocation: ${words}`}`; // without words, no marker
const refusal = (reason) => { throw Object.assign(new Error(reason), { code: 4001, data: { reason } }); };
/** Hermes' slash.exec, as far as the tests need it. */
const slashExec = ({ command }) => {
  if (command.startsWith('/wrap-up')) return { type: 'skill', name: 'wrap-up', message: expanded(command.slice(9)), display: command };
  if (command === '/status') return { type: 'exec', output: 'Hermes is idle' };
  if (command === '/broken') return refusal('admission_closed');
  if (command.startsWith('/plan')) return { type: 'send', message: `Plan it, do not build it.\n\n${command.slice(6)}`, notice: 'Planning' };
  if (command === '/3d-design' || command === '/übersetzen') return { type: 'exec', output: 'ok' };
  return refusal('unsupported_command');
};

/** The server with one chat whose first turn is over. */
async function withChat(run, handlers = {}) {
  let started;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    sessions: [],
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers: { 'slash.exec': slashExec, 'commands.catalog': () => CATALOG, ...handlers }, skills: SKILLS }); },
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

test('a skill whose name starts with a digit or has other letters runs too', () => withChat(async ({ write, ran }) => {
  await write('/3d-design');
  await write('/übersetzen');
  assert.deepEqual(ran(), ['/3d-design', '/übersetzen']);
}));

test('a command that sends a prompt of its own (/plan): the thread shows what was typed, also later', () => withChat(async ({ srv, id, write }) => {
  const mine = (body) => body.messages.filter((message) => message.role === 'user' && message.id).at(-1)?.text;
  assert.equal(mine(await (await write('/plan a shed')).json()), '/plan a shed');
  assert.equal(mine(await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json()), '/plan a shed');
}));

test('no answer is no refusal: the command may have run, and the answer says so', async () => {
  for (const error of ['slash.exec: timeout', 'gateway connection closed']) {
    assert.deepEqual(await runSlashCommand({ call: async () => { throw new Error(error); } }, 'one', '/review'), { unanswered: true, output: '' });
  }
  await assert.rejects(runSlashCommand({ call: async () => { throw new Error('Agentbox gateway not connected'); } }, 'one', '/review'), /not connected/);
});

test('the connection ends while a command runs: reported as unanswered, not as undelivered', async () => {
  let cut;
  await withChat(async ({ gw, write, later }) => {
    cut = () => gw.drop();
    const res = await write('/review');
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).command, { name: '/review', output: '', unanswered: true });
    assert.equal(later().length, 0);
  }, { 'slash.exec': () => { setTimeout(() => cut(), 20); return new Promise(() => {}); } });
});

const retryOf = (message) => `/api/outbox/${message.outbox.id}/retry`;
const outboxOf = (body) => body.messages.filter((message) => message.outbox && message.text !== 'Start');

test('sending again: a failure keeps the message, two clicks run it once, then it goes out', async () => {
  let broken = true;
  let refuse = false;
  let runs = 0;
  await withChat(async ({ srv, write }) => {
    const failed = outboxOf(await (await write('/wrap-up the rest')).json())[0];
    assert.deepEqual([failed.text, failed.outbox.status], ['/wrap-up the rest', 'failed']);
    refuse = true;
    const again = await api(srv, retryOf(failed), { json: {} });
    assert.equal(again.status, 502);
    assert.deepEqual(outboxOf(await again.json()).map((message) => [message.text, message.outbox.id]), [['/wrap-up the rest', failed.outbox.id]], 'still there');
    refuse = false;
    broken = false;
    runs = 0;
    const statuses = (await Promise.all([api(srv, retryOf(failed), { json: {} }), api(srv, retryOf(failed), { json: {} })])).map((res) => res.status).sort();
    assert.deepEqual([statuses, runs], [[200, 409], 1]);
  }, {
    'slash.exec': (params) => { runs += 1; return refuse ? refusal('admission_closed') : new Promise((resolve) => setTimeout(() => resolve(slashExec(params)), 50)); },
    'prompt.submit': ({ text }) => { if (broken && text !== 'Start') throw new Error('restarting'); return {}; },
  });
});

const hello = [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }];
/** A team whose admin sent a skill that could not start; `retry` sends it again as somebody. */
async function withFailedCommand(run) {
  const owner = person('owner', 'owner');
  const admin = person('admin', 'admin');
  const helper = person('helper', 'own', { rights: ['board.view', 'cards.create', 'cards.write', 'cards.all'] });
  let broken = true;
  const team = await startTeam({}, {
    data: { 'quick-chat.json': { sessions: { 'sysbot:one': { createdAt: Date.now() / 1000, text: 'Something is due', author: { kind: 'bot' }, bot: {} } } } },
    sessions: [{ id: 'old', messages: hello }, { id: 'other', messages: hello }],
    handlers: { 'slash.exec': slashExec, 'prompt.submit': () => { if (broken) throw new Error('restarting'); return {}; } },
  });
  try {
    await team.api(helper, 'GET', '/api/health');
    const [entry] = outboxOf((await team.api(admin, 'POST', '/api/sessions/old/messages', { text: '/wrap-up now' })).body);
    broken = false;
    await run({
      team, owner, admin, helper, entry,
      retry: (who) => team.api(who, 'POST', retryOf(entry)),
      left: async () => outboxOf((await team.api(owner, 'GET', '/api/sessions/old')).body).map((message) => message.outbox.id),
      runs: () => team.gw.calls.filter((call) => call.method === 'slash.exec').length,
    });
  } finally { await team.stop(); }
}

test('sending a command again needs the right to run commands', () => withFailedCommand(async ({ owner, helper, entry, retry, left, runs }) => {
  const denied = await retry(helper);
  assert.deepEqual([denied.status, denied.body.code, runs()], [409, 'missing_right', 1]);
  assert.deepEqual(await left(), [entry.outbox.id], 'not lost');
  assert.equal((await retry(owner)).status, 200);
  assert.equal(runs(), 2);
}));

test('a command of somebody who left the team does not run again', () => withFailedCommand(async ({ team, owner, entry, retry, left, runs }) => {
  assert.equal((await team.internal('POST', '/api/internal/members', { people: [{ id: 'admin', gone: true }] })).status, 204);
  assert.deepEqual([(await retry(owner)).status, runs()], [409, 1]);
  assert.deepEqual(await left(), [entry.outbox.id]);
}));

test('a message cannot name an outbox entry to replace', () => withFailedCommand(async ({ team, helper, entry, left }) => {
  assert.equal((await team.api(helper, 'POST', '/api/sessions/other/messages', { text: 'Hello', replaces: entry.outbox.id })).status, 200);
  assert.deepEqual(await left(), [entry.outbox.id]);
  const handoff = await team.api(helper, 'POST', '/api/sessions/sysbot%3Aone/messages', { text: 'Go on', handoff: true, replaces: entry.outbox.id });
  assert.deepEqual([handoff.status, team.gw.submitted().at(-1).text.endsWith('Go on')], [200, true]);
  assert.deepEqual(await left(), [entry.outbox.id]);
}));

test('the turn of a command was submitted but not confirmed: unknown, never offered as failed', async () => {
  // /compact is one that runs only as a sent message.
  for (const text of ['/wrap-up now', '/compact']) {
    let cut = null;
    await withChat(async ({ gw, write }) => {
      cut = () => gw.drop();
      const res = await write(text);
      assert.equal(res.status, 200);
      assert.deepEqual(outboxOf(await res.json()).map((message) => [message.text, message.outbox.status]), [[text, 'unknown']]);
    }, { 'prompt.submit': () => { if (!cut) return {}; setTimeout(cut, 20); return new Promise(() => {}); } });
  }
});

test('a command waiting in the queue, and several messages in one turn: every one as it was typed', () => withChat(async ({ srv, id, write }) => {
  const { DatabaseSync } = await import('node:sqlite');
  const plan = (words) => slashExec({ command: `/plan ${words}` }).message;
  const row = (content, metadata = null) => {
    const db = new DatabaseSync(path.join(srv.home, 'hermes', 'state.db'), { timeout: 5000 });
    db.prepare('INSERT INTO messages (session_id, role, content, timestamp, display_metadata) VALUES (?, ?, ?, ?, ?)').run(id, 'user', content, Date.now() / 1000, metadata);
    db.close();
  };
  const last = async () => (await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json()).messages.filter((message) => message.role === 'user' && message.id).at(-1)?.text;
  await write('/plan a shed');
  row(plan('a shed'), JSON.stringify({ _queued_prompt: true }));
  await until(srv, async () => (await last()) === '/plan a shed' && !(await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json()).messages.some((message) => message.text.includes('do not build')));
  await write('/plan a fence');
  await write('and paint it');
  row([plan('a fence'), 'and paint it'].join('\n\n'));
  await until(srv, async () => (await last()) === '/plan a fence\n\nand paint it');
  await write('/wrap-up');
  await write('and tell me');
  row([slashExec({ command: '/wrap-up' }).message, 'and tell me'].join('\n\n'));
  await until(srv, async () => (await last()) === '/wrap-up\n\nand tell me');
  await until(srv, async () => !outboxOf(await (await api(srv, `/api/sessions/${encodeURIComponent(id)}`)).json()).some((message) => message.text === 'and tell me'));
}, { 'prompt.submit': () => ({ status: 'queued' }) }));
