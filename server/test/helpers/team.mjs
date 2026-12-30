// A box with people (AGENTBOX_UI_MEMBERS=1): the real server, a fake gateway and requests in somebody's name.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FIXED_ROLES, encodeActor } from '../../../shared/rights.ts';
import { fakeGateway } from './fake-gateway.mjs';
import { fakeHermesSchema, startServer } from './server.mjs';

export const SECRET = 'test-proxy-secret-0123456789abcdef';
export const person = (id, role, more = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), color: 'blue', role, rights: [...(FIXED_ROLES[role] || [])], projects: null, device: null, ...more });
export const headersOf = (who) => ({ 'X-Agentbox-User': 'owner', 'X-Agentbox-Proxy-Secret': SECRET, 'content-type': 'application/json', ...(who ? { 'X-Agentbox-Actor': encodeActor(who) } : {}) });

export async function until(fn, what = 'something') {
  for (let i = 0; i < 200; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The agent's projects: chats belong to one by their folder. */
function projectHandlers(hermes) {
  let n = 0;
  const run = (file, fn) => { const db = new DatabaseSync(path.join(hermes, file), { timeout: 5000 }); try { return fn(db); } finally { db.close(); } };
  return {
    'projects.create': (p) => run('projects.db', (db) => {
      db.exec(`CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, slug TEXT, name TEXT, color TEXT, primary_path TEXT, archived INTEGER DEFAULT 0, created_at REAL);
               CREATE TABLE IF NOT EXISTS project_folders (project_id TEXT, path TEXT, is_primary INTEGER, added_at REAL);`);
      const id = `proj${++n}`;
      db.prepare('INSERT INTO projects VALUES (?, ?, ?, NULL, ?, 0, ?)').run(id, id, p.name, p.primary_path, n);
      db.prepare('INSERT INTO project_folders VALUES (?, ?, 1, ?)').run(id, p.primary_path, n);
      return { project: { id, slug: id } };
    }),
    'session.create': (p) => run('state.db', (db) => {
      const id = `s${++n}`;
      const now = Date.now() / 1000;
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, hidden, cwd) VALUES (?, ?, ?, ?, ?, 0, ?, ?)').run(id, 'gui', p.title || null, now, now, p.hidden ? 1 : 0, p.cwd || null);
      return { session_id: id };
    }),
  };
}

export async function startTeam(env = {}, { sessions = [], handlers = {}, data } = {}) {
  let started;
  const srv = await startServer({ AGENTBOX_UI_AUTH: 'proxy', AGENTBOX_UI_PROXY_SECRET: SECRET, AGENTBOX_UI_MEMBERS: '1', ...env }, {
    data,
    stateDb: async (file) => {
      const db = await fakeHermesSchema(file);
      db.exec('ALTER TABLE sessions ADD COLUMN cwd TEXT');
      const now = Date.now() / 1000;
      for (const s of sessions) {
        db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count) VALUES (?, ?, ?, ?, ?, ?)').run(s.id, 'gui', s.title || s.id, now - 60, now, s.messages.length);
        s.messages.forEach((m, i) => db.prepare('INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)').run(s.id, m.role, m.content, now - 60 + i));
      }
      db.close();
    },
    home: (dir) => { started = fakeGateway(path.join(dir, 'hermes'), { handlers: { ...projectHandlers(path.join(dir, 'hermes')), ...handlers } }); },
  });
  const gw = await started;
  const api = async (who, method, url, body) => {
    const res = await fetch(srv.base + url, { method, headers: headersOf(who), signal: AbortSignal.timeout(15000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const internal = (method, url, body, headers = { 'X-Agentbox-Proxy-Secret': SECRET }) => fetch(srv.base + url, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  await until(async () => (await (await fetch(`${srv.base}/api/health`)).json()).gateway, 'the gateway');

  /** The live stream of somebody: `events` fills up, `closed` when the server ended it. */
  const listen = async (who) => {
    const stop = new AbortController();
    const res = await fetch(`${srv.base}/api/events`, { headers: headersOf(who), signal: stop.signal });
    const stream = { status: res.status, events: [], closed: false, stop: () => stop.abort() };
    (async () => {
      const decoder = new TextDecoder();
      let buf = '';
      try {
        for await (const chunk of res.body) {
          buf += decoder.decode(chunk, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop();
          for (const part of parts) {
            const event = part.match(/^event: (.*)$/m)?.[1];
            if (event) stream.events.push({ event, data: JSON.parse(part.match(/^data: (.*)$/m)?.[1] ?? 'null') });
          }
        }
      } catch { /* aborted */ }
      stream.closed = true;
    })();
    return stream;
  };
  return { srv, gw, api, internal, listen, stop: async () => { await gw.close(); await srv.stop(); } };
}
