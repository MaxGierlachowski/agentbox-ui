// Projects and labels through the real server (ADR 0038): a project's chats start in its folder and are listed
// only there, a label goes with the card, and the first message of a card with a bot label carries the handoff
// note for the main assistant, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const TOKEN = 'test-token-places';
const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };
let srv;
let gw;

/** Hermes' projects.* methods on a projects.db, and session.create keeping the cwd like Hermes does. */
function handlers(hermes) {
  let n = 0;
  const projects = () => {
    const db = new DatabaseSync(path.join(hermes, 'projects.db'));
    db.exec(`CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, slug TEXT, name TEXT, color TEXT, primary_path TEXT, archived INTEGER DEFAULT 0, created_at REAL);
             CREATE TABLE IF NOT EXISTS project_folders (project_id TEXT, path TEXT, is_primary INTEGER, added_at REAL);`);
    return db;
  };
  return {
    'projects.create': (p) => {
      const db = projects();
      const id = `proj${++n}`;
      db.prepare('INSERT INTO projects VALUES (?, ?, ?, NULL, ?, 0, ?)').run(id, id, p.name, p.primary_path, n);
      db.prepare('INSERT INTO project_folders VALUES (?, ?, 1, ?)').run(id, p.primary_path, n);
      db.close();
      return { project: { id, slug: id } };
    },
    'projects.archive': (p) => { const db = projects(); db.prepare('UPDATE projects SET archived = 1 WHERE id = ?').run(p.id); db.close(); return {}; },
    'session.create': (p) => {
      const db = new DatabaseSync(path.join(hermes, 'state.db'));
      const id = `s${++n}`;
      const now = Date.now() / 1000;
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, cwd) VALUES (?, ?, ?, ?, ?, 0, ?)').run(id, 'gui', p.title || null, now, now, p.cwd || null);
      db.close();
      return { session_id: id };
    },
  };
}

test.before(async () => {
  let started;
  srv = await startServer({ AGENTBOX_UI_TOKEN: TOKEN }, {
    stateDb: async (file) => {
      const { fakeHermesSchema } = await import('./helpers/server.mjs');
      const db = await fakeHermesSchema(file);
      db.exec('ALTER TABLE sessions ADD COLUMN cwd TEXT');
      db.close();
    },
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers: handlers(path.join(dir, 'hermes')) }); },
  });
  gw = await started;
  const end = Date.now() + 10000;
  while (Date.now() < end) {
    if ((await (await fetch(`${srv.base}/api/health`, { headers: auth })).json()).gateway) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`gateway did not connect:\n${srv.log()}`);
});
test.after(async () => { await gw?.close(); await srv?.stop(); });

const api = async (url, method = 'GET', body) => {
  const res = await fetch(`${srv.base}${url}`, { method, headers: auth, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
/** The text of the n-th prompt.submit, once it was sent (the server submits after answering). */
async function submitted(n) {
  for (let i = 0; i < 200 && gw.submitted().length < n; i++) await new Promise((r) => setTimeout(r, 25));
  return gw.submitted()[n - 1]?.text;
}
const ids = async (project) => (await api(`/api/sessions?project=${project}`)).body.sessions.map((s) => s.id);

test('a project, a bot label, a chat in its folder with the handoff note once; archive hands chats back', async () => {
  const before = await api('/api/projects');
  assert.equal(before.status, 200);
  assert.deepEqual(before.body.projects.map((p) => p.id), ['default']);

  const created = await api('/api/projects', 'POST', { name: 'Bunny Zip' });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const folder = path.join(srv.home, 'projects', 'bunny-zip');
  const project = created.body.projects.find((p) => p.name === 'Bunny Zip');
  assert.equal(project.folder, folder);
  assert.ok(fs.existsSync(folder));

  const label = await api('/api/labels', 'POST', { project: project.id, name: 'Frontend', color: 'blue', profile: 'frontend' });
  assert.equal(label.status, 200, JSON.stringify(label.body));
  const fe = label.body.labels.find((l) => l.name === 'Frontend');
  assert.equal((await api('/api/labels', 'POST', { project: project.id, name: 'frontend' })).status, 400);

  const chat = await api('/api/sessions', 'POST', { text: 'Bau das Login Formular', images: [], audio: null, project: project.id, label: fe.id });
  assert.equal(chat.status, 200, JSON.stringify(chat.body));
  const id = chat.body.session.id;
  assert.equal(gw.calls.find((c) => c.method === 'session.create').params.cwd, folder);
  const first = await submitted(1);
  assert.match(first, /^\[Agentbox UI: label "Frontend", bot "frontend"\]/);
  assert.match(first, /Bau das Login Formular$/);

  await api(`/api/sessions/${id}/messages`, 'POST', { text: 'Und die Validierung', images: [], audio: null });
  assert.equal(await submitted(2), 'Und die Validierung', 'the note goes once');

  assert.deepEqual(await ids(project.id), [id]);
  assert.ok(!(await ids('default')).includes(id));
  const card = (await api(`/api/sessions?project=${project.id}`)).body.sessions[0];
  assert.equal(card.project, project.id);
  assert.equal(card.label, fe.id);

  assert.equal((await api(`/api/sessions/${id}/label`, 'PUT', { label: null })).status, 200);
  assert.equal((await api(`/api/sessions?project=${project.id}`)).body.sessions[0].label, undefined);

  assert.equal((await api(`/api/projects/${project.id}`, 'DELETE')).status, 200);
  assert.ok((await ids('default')).includes(id), 'an archived project hands its chats back to default');
});

test('a project the box added past this server reaches open clients on its own', async () => {
  const ac = new AbortController();
  const res = await fetch(`${srv.base}/api/events`, { headers: auth, signal: ac.signal });
  let text = '';
  (async () => { try { for await (const part of res.body) text += Buffer.from(part).toString('utf8'); } catch { /* closed */ } })();
  const db = new DatabaseSync(path.join(srv.home, 'hermes', 'projects.db'));
  db.prepare("INSERT INTO projects VALUES ('cloned', 'cloned', 'acme-site', NULL, '/home/dev/work/acme-site', 0, 99)").run();
  db.prepare("INSERT INTO project_folders VALUES ('cloned', '/home/dev/work/acme-site', 1, 99)").run();
  db.close();
  const end = Date.now() + 8000;
  while (Date.now() < end && !/event: places\ndata: .*"name":"acme-site"/.test(text)) await new Promise((r) => setTimeout(r, 50));
  ac.abort();
  assert.match(text, /event: places\ndata: .*"name":"acme-site"/);
});
