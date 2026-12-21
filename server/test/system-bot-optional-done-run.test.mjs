// 0.17.4, built-in rule "optional-done", through the real backend and a fake Hermes gateway: a card whose task is
// finished with only an optional follow-up left. "The model" moves it to Done through the board tools of Ace's
// profile and asks about the optional step, with the decline written as a message to the agent (what the live run
// did in 0.17.1). The backend posts the question although the card is Done, keeps the post open while the card
// sits in Done, turns the decline into a move to Done, and:
//   - "Not needed, leave it" leaves the card in Done and sends nothing to the agent;
//   - "Raise the CPU request" sends the instruction, the card leaves Done (ADR 0007, as before).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startServer, fakeHermesSchema } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'board-token-for-the-optional-done-test';
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
let srv; let gw; let hermesHome;
const botSessions = new Set();
let botN = 0;
const answers = [];
const answerErrors = [];

async function until(fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    if (answerErrors.length) throw answerErrors.shift();
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out:\n${srv.log().slice(-4000)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const api = async (p, opts = {}) => {
  const res = await fetch(`${srv.base}${p}`, { ...opts, headers: { ...auth, ...(opts.headers || {}) }, body: opts.json ? JSON.stringify(opts.json) : opts.body });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
};

async function botTools() {
  const home = path.join(hermesHome, 'profiles', 'default-ace');
  const entry = YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).mcp_servers['agentbox-ui'];
  const client = new Client({ name: 'ace-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: entry.command, args: entry.args, env: { PATH: process.env.PATH, ...entry.env }, stderr: 'pipe' }));
  return client;
}

const FINAL = 'Done: the leak in the job queue is fixed, merged and deployed, memory is flat for 30 minutes. Only the optional increase of the CPU request is still open. Not needed for stability; I only do it on your go.';

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir) => {
      hermesHome = path.join(dir, 'hermes');
      fs.mkdirSync(hermesHome, { recursive: true });
      started = fakeGateway(hermesHome, {
        handlers: {
          'reload.mcp': () => ({ status: 'reloaded' }),
          'slash.exec': () => ({ output: 'review started' }),
          'profiles.create': (params) => {
            const home = path.join(hermesHome, 'profiles', params.name);
            fs.mkdirSync(home, { recursive: true });
            fs.writeFileSync(path.join(home, 'SOUL.md'), params.soul || '');
            return { ok: true, name: params.name, path: home, soul_written: !!params.soul, model_set: false, mirrored: {}, warnings: [] };
          },
          'session.create': async (params) => {
            const id = `ace-${++botN}`;
            botSessions.add(id);
            return { session_id: id };
          },
          'prompt.submit': async (params) => {
            if (!botSessions.has(params.session_id)) {
              // A message into a card: Hermes writes the user's turn into the served profile's state.db.
              const { DatabaseSync } = await import('node:sqlite');
              const db = new DatabaseSync(path.join(hermesHome, 'state.db'));
              db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(params.session_id, 'user', params.text, Date.now() / 1000);
              db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(Date.now() / 1000, params.session_id);
              db.close();
              return { status: 'streaming' };
            }
            const answer = answers.shift() || (async () => JSON.stringify({ involve: 'silent', confidence: 90, reason: 'nothing' }));
            setTimeout(async () => {
              let reply;
              try { reply = await answer(params.text); } catch (err) { answerErrors.push(err); reply = `answer failed: ${err.stack}`; }
              gw.emit({ type: 'message.delta', session_id: params.session_id, payload: { text: reply } });
              gw.emit({ type: 'message.complete', session_id: params.session_id, payload: {} });
            }, 20);
            return { status: 'streaming' };
          },
        },
      });
    },
    stateDb: async (file) => {
      const db = await fakeHermesSchema(file);
      const now = Date.now() / 1000;
      for (const id of ['s-worker-a', 's-worker-b']) {
        db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'cli', `Fix the memory alerts of the worker service (${id})`, now - 6000, now - 120, 2);
        db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'user', 'The worker service keeps hitting its memory limit. Find the cause, fix it, deploy and check it.', now - 6000);
        db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'assistant', FINAL, now - 120);
      }
      db.close();
    },
  });
  gw = await started;
  await until(async () => (await api('/api/health')).body.gateway);
  await api('/api/settings', { method: 'PUT', json: { systemBot: { enabled: true, debounceSeconds: 0, pauseMinutes: 0, quietHours: null } } });
  await until(() => fs.existsSync(path.join(hermesHome, 'profiles', 'default-ace', 'agentbox-ui-mcp.json')));
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

/** One run about `card`: Ace moves it to Done through his board tools and asks, the decline as a message. */
async function runAbout(card) {
  let tools;
  answers.push(async (prompt) => {
    assert.match(prompt, /all that is left are optional follow-ups/);
    assert.ok(prompt.includes(FINAL), 'the run sees the agent\'s last turn');
    tools = await botTools();
    const r = await tools.callTool({ name: 'card_move', arguments: { session_id: card, column: 'done' } });
    assert.ok(!r.isError, JSON.stringify(r.content));
    return JSON.stringify({
      involve: 'ask', cardId: card, confidence: 82, reason: 'task verified done; an optional follow-up waits for the user\'s go',
      message: 'Moved to Done: the memory fix is deployed and verified. Raise the CPU request too (optional)?',
      actions: [
        { do: 'send', label: 'Raise the CPU request', text: 'Go ahead and raise the CPU request as proposed.' },
        { do: 'send', label: 'Not needed, leave it', text: 'Not needed, leave it as it is.' },
      ],
    });
  });
  const n = await api('/api/notify', { method: 'POST', json: { title: 'Worker fix finished', group: 'deploys', sessionId: card } });
  assert.equal(n.status, 201);
  try {
    return await until(async () => (await api('/api/quick')).body.items.find((x) => x.bot?.cardId === card && x.bot.involve === 'ask'));
  } finally { await tools?.close(); }
}

const columnOf = async (id) => (await api(`/api/sessions/${id}`)).body.session.column;
const sentTo = (id) => gw.submitted().filter((x) => x.session_id === id);

test('Ace moves the finished card to Done and asks about the optional step; "Not needed" keeps it in Done and sends nothing', async () => {
  const post = await runAbout('s-worker-a');
  assert.equal(await columnOf('s-worker-a'), 'done');
  const log = (await api('/api/system-bot')).body.log.find((e) => e.postId === post.id);
  assert.equal(log.outcome, 'posted');
  assert.equal(log.closedDone, true);
  assert.equal(post.bot.actions.length, 1, 'the move is on the post, undoable');
  assert.deepEqual(post.bot.choices.map((c) => [c.id, c.do, c.label, c.column || null]), [['a1', 'send', 'Raise the CPU request', null], ['a2', 'move', 'Not needed, leave it', 'done']]);
  // The card being Done does not withdraw the question (other card changes come and go meanwhile).
  await new Promise((r) => setTimeout(r, 400));
  const still = (await api('/api/quick')).body.items.find((x) => x.id === post.id);
  assert.ok(still, 'still in the feed');
  assert.equal(still.bot.state, null);

  const tap = await api(`/api/system-bot/posts/${encodeURIComponent(post.id)}/act/a2`, { method: 'POST' });
  assert.equal(tap.status, 200, JSON.stringify(tap.body));
  assert.equal(tap.body.item.bot.state, 'yes');
  assert.equal(tap.body.item.bot.done.label, 'Not needed, leave it');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await columnOf('s-worker-a'), 'done', 'declining keeps the card in Done');
  assert.deepEqual(sentTo('s-worker-a'), [], 'nothing was sent into the card');
  const board = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
  assert.equal(board.overrides['s-worker-a'].column, 'done');
});

test('"Raise the CPU request" sends the instruction; the card leaves Done for the reply turn (ADR 0007)', async () => {
  const post = await runAbout('s-worker-b');
  assert.equal(await columnOf('s-worker-b'), 'done');
  const tap = await api(`/api/system-bot/posts/${encodeURIComponent(post.id)}/act/a1`, { method: 'POST' });
  assert.equal(tap.status, 200, JSON.stringify(tap.body));
  assert.equal(sentTo('s-worker-b').length, 1);
  assert.equal(sentTo('s-worker-b')[0].text, 'Go ahead and raise the CPU request as proposed.');
  await until(async () => (await columnOf('s-worker-b')) !== 'done');
});
