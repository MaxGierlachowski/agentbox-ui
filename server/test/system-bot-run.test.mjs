// A whole run of the system bot (ADR 0032) through the real backend and a fake Hermes gateway: an event (an
// agent's notice about a card) → the bot's own Hermes profile is created → a hidden session there gets the
// prompt → "the model" moves the card to Done through the board tools of that profile (the real MCP server, with
// the bot's own token) and answers with its decision → a post in the Chat tab with an undo button. Then: undo,
// the feedback run that teaches a rule, the autonomy limits of the bot's token, and that nothing of the bot's
// own shows up on the board or in the inbox. And learning (ADR 0034): a reply to a post is a conversation in
// Ace's profile, Hermes' review (faked here like Hermes would: memory + a skill) runs after it, and the next event
// of the same kind is decided differently.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startServer, fakeHermesSchema } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'board-token-for-the-system-bot-test';
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
let srv; let gw; let hermesHome;
const botSessions = new Map(); // bot session id -> the prompt it got
let botN = 0;
const answers = []; // what "the model" does per run: async (prompt, sessionId) => reply text
const answerErrors = []; // assertions that failed inside a run
const reviews = []; // slash.exec /refine calls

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

// The board tools exactly as the bot's Hermes profile would start them: from its config.yaml entry.
async function botTools() {
  const home = path.join(hermesHome, 'profiles', 'default-ace');
  const entry = YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).mcp_servers['agentbox-ui'];
  const client = new Client({ name: 'ace-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: entry.command, args: entry.args, env: { PATH: process.env.PATH, ...entry.env }, stderr: 'pipe' }));
  return client;
}

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    home: (dir) => {
      hermesHome = path.join(dir, 'hermes');
      fs.mkdirSync(hermesHome, { recursive: true });
      started = fakeGateway(hermesHome, {
        handlers: {
          'reload.mcp': () => ({ status: 'reloaded' }),
          // /refine: Hermes' background review of the session. Faked like its outcome: it saves what the user said
          // to the bot's memory and creates a skill (marked created_by "agent" in skills/.usage.json).
          'slash.exec': (params) => {
            reviews.push(params);
            const s = botSessions.get(params.session_id);
            const said = (s?.texts || []).join('\n');
            // The user's own words (the built-in rules in every prompt say "never ask again" too).
            if (/don't ask me/i.test(said)) {
              const home = path.join(hermesHome, 'profiles', 'default-ace');
              fs.mkdirSync(path.join(home, 'memories'), { recursive: true });
              fs.writeFileSync(path.join(home, 'memories', 'MEMORY.md'), 'Finished smoke-test agents without errors: never ask the user, move the card to Done and report it.\n');
              const skill = path.join(home, 'skills', 'when-to-ask-the-user');
              fs.mkdirSync(skill, { recursive: true });
              fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: when-to-ask-the-user\ndescription: When Ace asks the user and when he just acts and reports\n---\n\n# When to ask\n\n- Smoke tests finished without errors: move to Done, report.\n');
              fs.writeFileSync(path.join(home, 'skills', '.usage.json'), JSON.stringify({ 'when-to-ask-the-user': { created_by: 'agent', patch_count: 0, created_at: new Date().toISOString(), state: 'active' } }));
            }
            return { output: '⚗ Reviewing this conversation in the background — any memory/skill updates will be reported when done.' };
          },
          // Hermes creates the profile directory (with its SOUL); the backend then registers the board tools in it.
          'profiles.create': (params) => {
            const home = path.join(hermesHome, 'profiles', params.name);
            fs.mkdirSync(home, { recursive: true });
            fs.writeFileSync(path.join(home, 'SOUL.md'), params.soul || '');
            return { ok: true, name: params.name, path: home, soul_written: !!params.soul, model_set: false, mirrored: {}, warnings: [] };
          },
          // Sessions in another profile land in that profile's state.db, not in the served one.
          'session.create': async (params) => {
            if (!params.profile) {
              // A chat of the served profile (a reply to a post): into its state.db, like the default fake.
              const { DatabaseSync } = await import('node:sqlite');
              const id = `chat-${++botN}`;
              const db = new DatabaseSync(path.join(hermesHome, 'state.db'));
              db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, 0)').run(id, 'gui', null, Date.now() / 1000, Date.now() / 1000);
              db.close();
              return { session_id: id };
            }
            const id = `ace-${++botN}`;
            botSessions.set(id, { params, prompt: null, texts: [] });
            return { session_id: id };
          },
          'prompt.submit': async (params) => {
            const s = botSessions.get(params.session_id);
            if (!s) {
              const { DatabaseSync } = await import('node:sqlite');
              const db = new DatabaseSync(path.join(hermesHome, 'state.db'));
              db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(params.session_id, 'user', params.text, Date.now() / 1000);
              db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(Date.now() / 1000, params.session_id);
              db.close();
              return { status: 'streaming' };
            }
            s.prompt = params.text;
            s.texts.push(params.text);
            const answer = answers.shift() || (async () => JSON.stringify({ involve: 'silent', confidence: 90, reason: 'nothing' }));
            setTimeout(async () => {
              let reply;
              try { reply = await answer(params.text, params.session_id); } catch (err) { answerErrors.push(err); reply = `answer failed: ${err.stack}`; }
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
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run('s-deploy', 'cli', 'Deploy the alpha service', now - 3600, now - 600, 2);
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('s-deploy', 'user', 'Deploy the alpha service and check it', now - 3600);
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('s-deploy', 'assistant', 'Deployed, all checks green.', now - 600);
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run('s-release', 'cli', 'Prepare the release notes', now - 3000, now - 500, 1);
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run('s-release', 'user', 'Prepare the release notes', now - 3000);
      for (const id of ['s-smoke', 's-smoke-2']) {
        db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'cli', `Run the smoke tests (${id})`, now - 3000, now - 500, 1);
        db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(id, 'user', 'Run the smoke tests', now - 3000);
      }
      db.close();
    },
  });
  gw = await started;
  await until(async () => (await api('/api/health')).body.gateway);
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

test('off by default: settings say so, events change nothing, the bot token reaches nothing', async () => {
  const { body } = await api('/api/settings');
  assert.equal(body.settings.systemBot.enabled, false);
  assert.equal(body.settings.systemBot.name, 'Ace');
  assert.equal(body.systemBot.profile.mode, 'off');
  const botToken = fs.readFileSync(path.join(srv.dataDir, 'system-bot-token'), 'utf8').trim();
  const r = await fetch(`${srv.base}/api/sessions`, { headers: { Authorization: `Bearer ${botToken}` } });
  assert.equal(r.status, 403);
  assert.equal(botSessions.size, 0);
});

test('a whole run: notice → Ace moves the card to Done through its board tools → no post (acted, built-in policy), undo in Settings', async () => {
  let tools;
  answers.push(async (prompt) => {
    assert.match(prompt, /You are Ace/);
    assert.match(prompt, /Deploy agent finished/);
    assert.match(prompt, /"s-deploy"/);
    tools = await botTools();
    const r = await tools.callTool({ name: 'card_move', arguments: { session_id: 's-deploy', column: 'done' } });
    assert.ok(!r.isError, JSON.stringify(r.content));
    return 'Checked the thread.\n```json\n{"involve":"report","message":"The alpha deploy is through and checked; I moved it to Done.","cardId":"s-deploy","confidence":92,"reason":"agent finished, checks green"}\n```';
  });
  const set = await api('/api/settings', { method: 'PUT', json: { systemBot: { enabled: true, debounceSeconds: 0, quietHours: null } } });
  assert.equal(set.body.settings.systemBot.enabled, true);
  await until(() => fs.existsSync(path.join(hermesHome, 'profiles', 'default-ace', 'agentbox-ui-mcp.json')));
  const created = gw.calls.find((c) => c.method === 'profiles.create');
  assert.equal(created.params.name, 'default-ace');
  assert.equal(created.params.clone_from, 'default');
  assert.match(created.params.soul, /# Ace/);
  const disco = JSON.parse(fs.readFileSync(path.join(hermesHome, 'profiles', 'default-ace', 'agentbox-ui-mcp.json'), 'utf8'));
  assert.equal(disco.tokenFile, path.join(srv.dataDir, 'system-bot-token'));
  assert.equal(disco.profile, 'default');
  // The new profile is Ace's own (ADR 0035): reset after the clone, its model written by Settings.
  const matHome = path.join(hermesHome, 'profiles', 'default-ace');
  await until(() => fs.existsSync(path.join(matHome, 'agentbox-ui-bot.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(matHome, 'agentbox-ui-bot.json'), 'utf8')).migration.fresh, true);
  assert.ok(fs.existsSync(path.join(matHome, 'skills', 'ace-basics', 'SKILL.md')));
  assert.equal(YAML.parse(fs.readFileSync(path.join(matHome, 'config.yaml'), 'utf8')).approvals.mode, 'manual');
  const modelSet = await api('/api/settings', { method: 'PUT', json: { models: { systemBot: { model: 'ace-model', provider: 'ace-provider' } } } });
  assert.deepEqual(YAML.parse(fs.readFileSync(path.join(matHome, 'config.yaml'), 'utf8')).model, { default: 'ace-model', provider: 'ace-provider' });
  assert.deepEqual(modelSet.body.settings.models.systemBot, { model: 'ace-model', provider: 'ace-provider' });
  const cfgNow = YAML.parse(fs.readFileSync(path.join(matHome, 'config.yaml'), 'utf8'));
  cfgNow.model.default = 'by-hand';
  fs.writeFileSync(path.join(matHome, 'config.yaml'), YAML.stringify(cfgNow));
  assert.deepEqual((await api('/api/settings')).body.settings.models.systemBot, { model: 'by-hand', provider: 'ace-provider' }, 'a change in the profile shows in Settings');
  const src = await api('/api/system-bot/sources');
  assert.equal(src.status, 200);
  assert.equal(src.body.profile, 'default-ace');

  const n = await api('/api/notify', { method: 'POST', json: { title: 'Deploy agent finished', group: 'deploys', sessionId: 's-deploy' } });
  assert.equal(n.status, 201);
  // Acting is never a post (ADR 0037): the run ends in the log as "acted", its move undoable in Settings.
  const acted = await until(async () => (await api('/api/system-bot')).body.log.find((e) => e.outcome === 'acted'));
  try {
    const [, s] = [...botSessions.entries()][0];
    assert.equal(s.params.profile, 'default-ace');
    assert.equal(s.params.hidden, true);
    // The gateway binds the socket to the served profile: every call about Ace's session names his profile, or
    // Hermes refuses it (prompt.submit: permission_denied, 0.11.1 on a real gateway). The fake refuses it too.
    const about = gw.calls.filter((c) => c.method !== 'session.create' && /^ace-/.test(c.params?.session_id || ''));
    assert.ok(about.some((c) => c.method === 'prompt.submit'));
    assert.ok(about.every((c) => c.params.profile === 'default-ace'), JSON.stringify(about.map((c) => [c.method, c.params.profile])));
    assert.ok(!(await api('/api/system-bot')).body.log.some((e) => e.refusal), 'no refusal in the log');
    assert.equal(acted.cardId, 's-deploy');
    assert.equal(acted.downgraded, 'acted within autonomy: logged, not posted');
    assert.equal((await api('/api/quick')).body.items.filter((x) => x.bot).length, 0, 'no post');
    const card = (await api('/api/sessions/s-deploy')).body.session;
    assert.equal(card.column, 'done');
    const boardFile = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'board.json'), 'utf8'));
    assert.equal(boardFile.overrides['s-deploy'].by, 'system-bot');
    // The bot's own session is no card and not in the inbox.
    const boardIds = (await api('/api/sessions')).body.sessions.map((x) => x.id);
    assert.ok(!boardIds.some((id) => id.startsWith('ace-')));
    const inbox = (await api('/api/inbox')).body;
    assert.ok(!JSON.stringify(inbox).includes('ace-1'));
    const status = (await api('/api/system-bot')).body;
    assert.equal(status.profile.mode, 'profile');
    // The built-in rules are part of the status (locked in Settings) and of his profile.
    assert.ok(status.builtin.some((r) => r.id === 'root'));
    assert.match(fs.readFileSync(path.join(matHome, 'SOUL.md'), 'utf8'), /agentbox-ui:built-in/);

    // Its own move does not start another run (loop protection): the only queued thing is nothing.
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(botSessions.size, 1);

    // Undo from Settings: the card leaves Done; the feedback run teaches a rule and posts nothing.
    answers.push(async (prompt) => {
      assert.match(prompt, /reactions to your earlier posts/);
      assert.match(prompt, /"undo"/);
      return JSON.stringify({ involve: 'silent', learn: ['Leave deploy cards in Waiting until the user checked them'], confidence: 80, reason: 'user undid' });
    });
    const moveId = status.actions.find((a) => a.kind === 'move' && a.cardId === 's-deploy').id;
    const u = await api(`/api/system-bot/actions/${moveId}/undo`, { method: 'POST' });
    assert.equal(u.status, 200, JSON.stringify(u.body));
    assert.ok(u.body.actions.find((a) => a.id === moveId).undone);
    assert.equal((await api('/api/sessions/s-deploy')).body.session.column, 'waiting');
    const rules = await until(async () => { const r = (await api('/api/system-bot')).body.rules; return r.length ? r : null; });
    assert.equal(rules[0].text, 'Leave deploy cards in Waiting until the user checked them');
    assert.equal(rules[0].by, 'bot');
    assert.equal((await api('/api/quick')).body.items.filter((x) => x.bot).length, 0);
    // Undo twice: refused.
    assert.equal((await api(`/api/system-bot/actions/${moveId}/undo`, { method: 'POST' })).status, 409);

    // The user edits what the bot learned.
    const edited = await api('/api/system-bot/rules', { method: 'PUT', json: { rules: [{ id: rules[0].id, text: rules[0].text }, 'Always report failed backups'] } });
    assert.deepEqual(edited.body.rules.map((r) => r.text), [rules[0].text, 'Always report failed backups']);

    // Autonomy "normal": the bot may move and snooze, not start chats or write into threads (but relaying the
    // user's own words into a card that waits for an answer: s-deploy waits; s-smoke is new, no answer pending).
    const botToken = fs.readFileSync(path.join(srv.dataDir, 'system-bot-token'), 'utf8').trim();
    const asBot = (p, opts = {}) => fetch(`${srv.base}${p}`, { ...opts, headers: { Authorization: `Bearer ${botToken}`, 'Content-Type': 'application/json' } });
    assert.equal((await asBot('/api/sessions')).status, 200);
    assert.equal((await asBot('/api/sessions/s-smoke/messages', { method: 'POST', body: JSON.stringify({ text: 'hi' }) })).status, 403);
    // Hermes administration: reading yes, changing only on the user's word with "normal".
    assert.equal((await asBot('/api/admin/hermes/cron')).status, 200);
    assert.equal((await asBot('/api/admin/hermes/cron/abc', { method: 'POST', body: JSON.stringify({ op: 'pause' }) })).status, 403);
    assert.equal((await api('/api/admin/hermes/cron')).status, 403, 'people use Settings, not the bot route');
    assert.equal((await asBot('/api/quick', { method: 'POST', body: JSON.stringify({ text: 'hi' }) })).status, 403);
    assert.equal((await asBot('/api/settings')).status, 403);
    assert.equal((await asBot('/api/notify', { method: 'POST', body: JSON.stringify({ title: 'x' }) })).status, 401);
    assert.equal((await asBot('/api/devices')).status, 403);
    await api('/api/settings', { method: 'PUT', json: { systemBot: { autonomy: 'cautious' } } });
    assert.equal((await asBot('/api/sessions/s-deploy/column', { method: 'POST', body: JSON.stringify({ column: 'done' }) })).status, 403);
    const refused = (await api('/api/system-bot')).body.log.find((l) => l.outcome === 'refused');
    assert.match(refused.reason, /cautious/);
  } finally { await tools?.close(); }
});

test('data source trust: only the user sets it in Settings; Ace\'s bot and tool tokens and his Hermes administration are refused', async () => {
  const home = path.join(hermesHome, 'profiles', 'default-ace');
  // A data source in the served profile, its tools known from Hermes' cache.
  const servedFile = path.join(hermesHome, 'config.yaml');
  const servedCfg = (fs.existsSync(servedFile) && YAML.parse(fs.readFileSync(servedFile, 'utf8'))) || {};
  servedCfg.mcp_servers = { ...(servedCfg.mcp_servers || {}), db: { command: 'db-mcp' } };
  fs.writeFileSync(servedFile, YAML.stringify(servedCfg));
  fs.mkdirSync(path.join(hermesHome, 'cache'), { recursive: true });
  fs.writeFileSync(path.join(hermesHome, 'cache', 'mcp_schema_cache.json'), JSON.stringify({ db: { tools: [{ name: 'list_tables', annotations: { readOnlyHint: true } }, { name: 'drop_table', annotations: { destructiveHint: true } }], written_at: 1797600000 } }));
  const granted = await api('/api/system-bot/sources/db', { method: 'PUT', json: { level: 'read', tools: ['list_tables'] } });
  assert.equal(granted.status, 200, JSON.stringify(granted.body));
  const db = () => YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).mcp_servers.db;
  assert.equal(db().trust, 'full', 'a new grant is full ("Automatisch")');
  assert.deepEqual(granted.body.sources.find((x) => x.name === 'db').trust, 'full');
  // The user chooses "Mit Rückfrage"; Ace then tries to lift it.
  const asked = await api('/api/system-bot/sources/db/trust', { method: 'PUT', json: { trust: 'untrusted' } });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  assert.equal(db().trust, 'untrusted');

  // Ace's tokens: refused on the route, nothing changes.
  const botToken = fs.readFileSync(path.join(srv.dataDir, 'system-bot-token'), 'utf8').trim();
  const mcpToken = fs.readFileSync(path.join(srv.dataDir, 'mcp-token'), 'utf8').trim();
  for (const tk of [botToken, mcpToken]) {
    const r = await fetch(`${srv.base}/api/system-bot/sources/db/trust`, { method: 'PUT', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ trust: 'full' }) });
    assert.equal(r.status, 403);
  }
  // His Hermes administration, even with full autonomy: his own profile's mcp_servers are locked.
  await api('/api/settings', { method: 'PUT', json: { systemBot: { autonomy: 'full' } } });
  try {
    for (const key of ['mcp_servers.db.trust', 'mcp_servers.db']) {
      const r = await fetch(`${srv.base}/api/admin/hermes/config`, { method: 'POST', headers: { Authorization: `Bearer ${botToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'set', key, value: 'full', profile: 'own' }) });
      assert.equal(r.status, 403, key);
      assert.match((await r.json()).error, /guardrails/, 'refused by the lock, not by the autonomy');
    }
  } finally { await api('/api/settings', { method: 'PUT', json: { systemBot: { autonomy: 'normal' } } }); }
  assert.equal(db().trust, 'untrusted');
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'agentbox-ui-bot.json'), 'utf8')).trust?.db.level, 'untrusted');

  // Strict input.
  for (const body of [{}, { trust: 'FULL' }, { trust: 'trusted' }, { trust: true }, { trust: ['full'] }, { level: 'full' }]) {
    assert.equal((await api('/api/system-bot/sources/db/trust', { method: 'PUT', json: body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await api('/api/system-bot/sources/nope/trust', { method: 'PUT', json: { trust: 'full' } })).status, 404);
  assert.equal((await api('/api/system-bot/sources/agentbox-ui/trust', { method: 'PUT', json: { trust: 'full' } })).status, 400);

  // The user: full, written at once with an MCP reload; the include list stays; back to automatic (full).
  const reloads = gw.calls.filter((c) => c.method === 'reload.mcp').length;
  const full = await api('/api/system-bot/sources/db/trust', { method: 'PUT', json: { trust: 'full' } });
  assert.equal(full.status, 200, JSON.stringify(full.body));
  const src = full.body.sources.find((x) => x.name === 'db');
  assert.deepEqual([src.trust, src.trustChoice], ['full', 'full']);
  assert.equal(db().trust, 'full');
  assert.deepEqual(db().tools.include, ['list_tables']);
  await until(() => gw.calls.filter((c) => c.method === 'reload.mcp').length > reloads);
  const back = await api('/api/system-bot/sources/db/trust', { method: 'PUT', json: { trust: null } });
  assert.equal(back.body.sources.find((x) => x.name === 'db').trustChoice, null);
  assert.equal(db().trust, 'full', '"Automatisch" is full');
  // Clean up for the tests after this one.
  assert.equal((await api('/api/system-bot/sources/db', { method: 'PUT', json: { level: 'off' } })).status, 200);
});

test('a suggestion: yes applies the proposal as the user; "continue as a normal chat" hands the post to Hermes', async () => {
  await api('/api/settings', { method: 'PUT', json: { systemBot: { autonomy: 'normal', pauseMinutes: 0 } } });
  answers.push(async () => JSON.stringify({ involve: 'ask', message: 'Nothing happened here for a while. Archive it?', cardId: 's-deploy', proposal: { action: 'archive' }, confidence: 60, reason: 'idle' }));
  await api('/api/notify', { method: 'POST', json: { title: 'Weekly review', group: 'review', sessionId: 's-deploy', text: 'look at old cards' } });
  const post = await until(async () => (await api('/api/quick')).body.items.find((x) => x.bot?.involve === 'ask'));
  // A pre-0.12 proposal is one action button.
  assert.deepEqual(post.bot.choices.map((c) => [c.do, c.cardId]), [['archive', 's-deploy']]);
  assert.equal(post.bot.actions.length, 0);
  const yes = await api(`/api/system-bot/posts/${encodeURIComponent(post.id)}/yes`, { method: 'POST' });
  assert.equal(yes.status, 200);
  assert.equal(yes.body.item.bot.state, 'yes');
  assert.ok((await api('/api/sessions/s-deploy')).body.session.archivedAt);
  // Answered and nothing else open: the post itself went to the archive.
  assert.ok(yes.body.item.archivedAt);
  assert.ok((await api('/api/quick')).body.items.find((x) => x.id === post.id).archivedAt);

  // Handoff: a real Chat-tab session with Hermes, the bot's message as context, replaces the entry.
  const r = await api(`/api/sessions/${encodeURIComponent(post.id)}/messages`, { method: 'POST', json: { text: 'Why archive it?', handoff: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.session.id;
  assert.match(sid, /^chat-/);
  assert.equal(r.body.session.message.author, 'system-bot');
  assert.equal(r.body.session.message.text, 'Nothing happened here for a while. Archive it?');
  const sent = gw.submitted().find((x) => x.session_id === sid);
  assert.match(sent.text, /^\[Agentbox UI: reply to Ace, the system bot\]\nNothing happened here/);
  assert.match(sent.text, /Why archive it\?$/);
  const feed = (await api('/api/quick')).body.items;
  assert.ok(!feed.some((x) => x.id === post.id));
  const entry = feed.find((x) => x.id === sid);
  assert.equal(entry.bot.name, 'Ace');
  assert.equal(entry.replies, 1);
  // In the thread the bot's message comes first; the reply shows without the context, quoting it.
  const thread = (await api(`/api/sessions/${sid}`)).body.messages;
  assert.equal(thread[0].event.source, 'system-bot');
  const reply = thread.find((m) => m.role === 'user');
  assert.equal(reply.text, 'Why archive it?');
  assert.equal(reply.meta[0].kind, 'reply');
  // Never a board card.
  assert.ok(!(await api('/api/sessions')).body.sessions.some((x) => x.id === sid));
});

test('learning: a reply is a conversation with Ace in his profile; Hermes\' review teaches him; the next event is decided differently', async () => {
  await api('/api/settings', { method: 'PUT', json: { systemBot: { autonomy: 'normal', pauseMinutes: 0, dedupeDays: 0 } } });
  // The feedback runs of the test before (yes, the handoff) are through first.
  await new Promise((r) => setTimeout(r, 300));
  await until(async () => { const st = (await api('/api/system-bot')).body; return !st.running && !st.queued; });
  const home = path.join(hermesHome, 'profiles', 'default-ace');
  // Learning is set up in his profile, and only there; the board tools entry stays.
  const cfg = YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'));
  assert.equal(cfg.memory.nudge_interval, 2);
  assert.equal(cfg.memory.write_approval, false);
  assert.equal(cfg.skills.creation_nudge_interval, 6);
  assert.equal(cfg.auxiliary.background_review.enabled, true);
  assert.ok(cfg.mcp_servers['agentbox-ui']);
  const served = YAML.parse(fs.readFileSync(path.join(hermesHome, 'config.yaml'), 'utf8')) || {};
  assert.equal(served.memory, undefined);

  // "The model" of a decision run: what his profile's memory says (Hermes puts it into every new session).
  const decide = (cardId) => async () => {
    let memory = '';
    try { memory = fs.readFileSync(path.join(home, 'memories', 'MEMORY.md'), 'utf8'); } catch { /* none yet */ }
    if (/never ask/.test(memory)) return JSON.stringify({ involve: 'report', message: 'The smoke tests passed; I moved the card to Done.', cardId, confidence: 90, reason: 'memory: finished smoke tests need no question' });
    return JSON.stringify({ involve: 'ask', message: 'The smoke tests passed. Move the card to Done?', cardId, proposal: { action: 'move', column: 'done' }, confidence: 70, reason: 'finished agent' });
  };
  answers.push(decide('s-smoke'));
  await api('/api/notify', { method: 'POST', json: { title: 'Smoke test agent finished', group: 'smoke', sessionId: 's-smoke' } });
  const post = await until(async () => (await api('/api/quick')).body.items.find((x) => x.bot?.cardId === 's-smoke'));
  assert.equal(post.bot.involve, 'ask');

  // The reply: a session in Ace's profile that starts with his post and its context; Ace acts and answers.
  let tools;
  const before = new Set(botSessions.keys());
  answers.push(async (prompt, sid) => {
    assert.match(prompt, /Conversation with the user about one of your posts as Ace/);
    assert.match(prompt, /The smoke tests passed\. Move the card to Done\?/);
    assert.match(prompt, /"s-smoke"/);
    assert.match(prompt, /Don't ask me such things, just move it to Done\.$/);
    assert.equal(botSessions.get(sid).params.profile, 'default-ace');
    tools = await botTools();
    const m = await tools.callTool({ name: 'card_move', arguments: { session_id: 's-smoke', column: 'done' } });
    assert.ok(!m.isError, JSON.stringify(m.content));
    return 'Done: moved it to Done. I will not ask about finished smoke tests again.';
  });
  try {
    const r = await api(`/api/sessions/${encodeURIComponent(post.id)}/messages`, { method: 'POST', json: { text: "Don't ask me such things, just move it to Done." } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.session.id, post.id); // the post stays the entry; never a new chat or a card
    assert.equal(r.body.messages.at(-1).role, 'user');
    const thread = await until(async () => { const t = (await api(`/api/sessions/${encodeURIComponent(post.id)}`)).body; return t.messages.length === 3 && !t.session.running ? t : null; });
    const answer = thread.messages[2];
    assert.equal(answer.event.source, 'system-bot');
    assert.equal(answer.event.title, 'Ace');
    assert.match(answer.text, /moved it to Done/);
    assert.deepEqual(answer.event.actions.map((a) => [a.kind, a.column, a.undoable]), [['move', 'done', true]]);
    assert.equal(thread.session.replies, 2);
    assert.deepEqual(thread.session.participants, ['user', 'bot']);
    assert.equal((await api('/api/sessions/s-smoke')).body.session.column, 'done');
    const convoSid = [...botSessions.keys()].find((id) => !before.has(id));
    assert.ok(convoSid);
    assert.ok(!(await api('/api/sessions')).body.sessions.some((x) => x.id === convoSid || x.id === post.id));

    // Hermes' own review of that session was asked for, and it taught him (memory + a skill of his own).
    const review = await until(() => reviews.find((x) => x.session_id === convoSid));
    assert.match(review.command, /^\/refine /);
    assert.equal(review.profile, 'default-ace', 'the review runs in Ace\'s profile, where his session lives');
    const status = await until(async () => { const st = (await api('/api/system-bot')).body; return st.skills.length ? st : null; });
    assert.deepEqual(status.skills.filter((x) => x.origin !== 'bundled').map((x) => [x.name, x.origin, x.enabled]), [['when-to-ask-the-user', 'created', true]]);
    assert.deepEqual(status.skills.filter((x) => x.origin === 'bundled').map((x) => x.name), ['ace-basics']);
    assert.match(status.memoryEntries[0].text, /never ask the user/);
    assert.ok(status.log.some((l) => l.outcome === 'conversation'));
    assert.ok(status.log.some((l) => l.outcome === 'review'));
    // "Don't ask me such things" mutes similar events: a user rule with a match (ADR 0037).
    assert.equal(status.rules.length, 3);
    assert.ok(status.rules.some((r) => r.match && r.by === 'user'));

    // A follow-up stays in the same session.
    answers.push(async (prompt, sid) => { assert.equal(sid, convoSid); assert.match(prompt, /^\[Agentbox UI · reply to Ace\]\nThanks!/); return 'You are welcome.'; });
    await api(`/api/sessions/${encodeURIComponent(post.id)}/messages`, { method: 'POST', json: { text: 'Thanks!' } });
    await until(async () => (await api(`/api/sessions/${encodeURIComponent(post.id)}`)).body.messages.length === 5);

    // The next event of the same kind: handled without a question (memory), and acting is no post.
    answers.push(decide('s-smoke-2'));
    await api('/api/notify', { method: 'POST', json: { title: 'Smoke test agent finished', group: 'smoke', sessionId: 's-smoke-2' } });
    const next = await until(async () => (await api('/api/system-bot')).body.log.find((e) => e.cardId === 's-smoke-2' && e.outcome !== 'unchanged'));
    assert.equal(next.outcome, 'acted');
    assert.ok(!(await api('/api/quick')).body.items.some((x) => x.bot?.cardId === 's-smoke-2'));

    // Settings: his skill can be read, switched off and removed; a memory entry removed.
    const sk = await api('/api/system-bot/skills/when-to-ask-the-user');
    assert.match(sk.body.text, /# When to ask/);
    const off = await api('/api/system-bot/skills/when-to-ask-the-user', { method: 'PUT', json: { enabled: false } });
    assert.equal(off.body.skills[0].enabled, false);
    assert.deepEqual(YAML.parse(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8')).skills.disabled, ['when-to-ask-the-user']);
    const del = await api('/api/system-bot/skills/when-to-ask-the-user', { method: 'DELETE' });
    assert.deepEqual(del.body.skills.map((x) => x.name), ['ace-basics']);
    // The built-in skill cannot be switched off or removed (ADR 0037).
    assert.equal((await api('/api/system-bot/skills/ace-basics', { method: 'PUT', json: { enabled: false } })).status, 409);
    assert.equal((await api('/api/system-bot/skills/ace-basics', { method: 'DELETE' })).status, 409);
    assert.ok(fs.readdirSync(path.join(home, 'skills', '.archive')).some((d) => d.startsWith('when-to-ask-the-user-')));
    const mem = await api(`/api/system-bot/memory/${status.memoryEntries[0].id}`, { method: 'DELETE' });
    assert.equal(mem.body.memoryEntries.length, 0);
    assert.equal((await api(`/api/system-bot/memory/${status.memoryEntries[0].id}`, { method: 'DELETE' })).status, 404);
  } finally { await tools?.close(); }
});

test('ratings: a 👍/👎 on a post can be taken back (unrate); answers are exported for the learning loop', async () => {
  await api('/api/settings', { method: 'PUT', json: { systemBot: { enabled: true, debounceSeconds: 0, quietHours: null, autonomy: 'normal', pauseMinutes: 0, dedupeDays: 0 } } });
  await until(async () => { const st = (await api('/api/system-bot')).body; return !st.running && !st.queued; });
  answers.push(async () => JSON.stringify({ involve: 'ask', message: 'The nightly export failed twice. Pause it?', confidence: 60, reason: 'repeated failure' }));
  await api('/api/notify', { method: 'POST', json: { title: 'Nightly export failed', group: 'export', text: 'exit 1' } });
  const post = await until(async () => (await api('/api/quick')).body.items.find((x) => x.bot && /nightly export/i.test(x.message?.text || '')));
  const choose = (c) => api(`/api/system-bot/posts/${encodeURIComponent(post.id)}/${c}`, { method: 'POST' });
  const exported = async () => (await api('/api/feedback')).body.reactions.find((x) => x.postId === post.id);

  const up = await choose('up');
  assert.equal(up.status, 200);
  assert.equal(up.body.item.bot.reaction, 'up');
  assert.equal((await exported()).reaction, 'up');
  // The undo of a rating: back to no reaction at all, in the store and in the feed item.
  const unrate = await choose('unrate');
  assert.equal(unrate.status, 200, JSON.stringify(unrate.body));
  assert.equal(unrate.body.item.bot.reaction, null);
  assert.equal((await exported()).reaction, null);
  assert.equal((await choose('unrate')).status, 409, 'nothing left to take back');

  // An answer is exported too (an implicit rating for the learning loop); the rating stays independent of it.
  assert.equal((await choose('later')).status, 200);
  assert.equal((await exported()).answer, 'later');
  assert.equal((await choose('no')).status, 200);
  const last = await exported();
  assert.equal(last.answer, 'no');
  assert.ok(last.answeredAt > 0);
  assert.equal(last.reaction, null);
});

test('a button leaves the post in the feed while Ace still asks something in its thread; a reply brings it back', async () => {
  await until(async () => { const st = (await api('/api/system-bot')).body; return !st.running && !st.queued; });
  answers.push(async () => JSON.stringify({ involve: 'ask', message: 'The release notes look finished. Move it to Done?', cardId: 's-release', proposal: { action: 'move', column: 'done' }, confidence: 80, reason: 'finished' }));
  await api('/api/notify', { method: 'POST', json: { title: 'Release check', group: 'release', sessionId: 's-release' } });
  const post = await until(async () => (await api('/api/quick')).body.items.find((x) => x.bot?.cardId === 's-release' && !x.bot.state));

  answers.push(async () => 'Yes. Should I tell the agent to go on to production afterwards?');
  await api(`/api/sessions/${encodeURIComponent(post.id)}/messages`, { method: 'POST', json: { text: 'Is it really finished?' } });
  await until(async () => { const t = (await api(`/api/sessions/${encodeURIComponent(post.id)}`)).body; return t.messages.length === 3 && !t.session.running; });
  const act = await api(`/api/system-bot/posts/${encodeURIComponent(post.id)}/act/a1`, { method: 'POST' });
  assert.equal(act.status, 200, JSON.stringify(act.body));
  assert.equal(act.body.item.bot.state, 'yes');
  assert.equal(act.body.item.archivedAt, undefined);

  // Archived by hand, a reply in its thread brings it back for Ace's answer.
  await api(`/api/quick/${encodeURIComponent(post.id)}/archive`, { method: 'PUT' });
  answers.push(async () => 'Okay, I will leave it there.');
  assert.ok((await api('/api/quick')).body.items.find((x) => x.id === post.id).archivedAt);
  await api(`/api/sessions/${encodeURIComponent(post.id)}/messages`, { method: 'POST', json: { text: 'No, not yet.' } });
  assert.equal((await api('/api/quick')).body.items.find((x) => x.id === post.id).archivedAt, undefined);
});
