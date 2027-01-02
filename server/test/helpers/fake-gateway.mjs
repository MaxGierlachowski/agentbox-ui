// A fake Hermes gateway for tests through the real server (helpers/server.mjs): the control socket
// (<HERMES_HOME>/gateway.sock: identify, session-ticket), the JSON-RPC WebSocket (/api/ws) and the image
// upload. Like Hermes it writes what it is given into state.db: session.create adds a session,
// prompt.submit the user's turn with the text exactly as submitted. Every call is recorded in `calls`.
//
// Profile binding as in Hermes (gateway/session_controls.py AuthorityConnection.dispatch/_sibling_for): the
// socket's ticket is bound to the served profile ("default"); a request naming another profile (`profile`) is
// routed to that profile's authority. A session created in another profile is only known there: a call about it
// without its `profile` is refused like Hermes refuses it (prompt.submit: permission_denied, other verbs:
// not_found; JSON-RPC code 4001, `data.reason`), and so is one naming a profile it does not live in. A parameter
// Hermes' contract does not know is refused too (invalid_params).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

// The parameters Hermes' wire contract knows (tui_gateway/contracts, `extra="forbid"`), besides `profile` and
// `session_id`: any other key is refused with invalid_params. Methods not listed here (plugins' own) take anything.
const PARAMS = {
  'session.create': ['request_id', 'source', 'cwd', 'row_cwd', 'project_id', 'model', 'provider', 'base_url', 'api_key', 'toolsets', 'reasoning', 'max_turns', 'ignore_rules', 'yolo', 'safe_mode', 'ignore_user_config', 'skills', 'checkpoints', 'accept_hooks', 'pass_session_id', 'editor', 'title', 'hidden', 'follow_profile_config', 'service_tier', 'cwd_explicit', 'run_budget', 'verbose', 'client_env', 'client', 'cols'],
  'session.resume': ['title', 'latest', 'workspace', 'source', 'editor', 'api_key', 'defer_history', 'omit_messages', 'cols', 'display_projection'],
  'session.interrupt': ['execution_generation', 'hold_queue'],
  'session.detach': ['subscription_id', 'end_reason', 'reset_to_session_id'],
  'session.steer': ['execution_generation', 'text', 'voice_aside', 'attachments'],
  'prompt.submit': ['text', 'submission_id', 'input_id', 'queued', 'interrupt_admission_id', 'attachments', 'finite', 'unattended', 'hermes_launched', 'surface', 'voice_context', 'interrupted', 'voice_turn', 'voice_aside', 'display_kind', 'title_preview', 'reply_to', 'turn_author', 'api_text', 'goal_resume', 'model_override', 'clarify_batch'],
  'approval.respond': ['execution_generation', 'prompt_id', 'choice'],
  'clarify.respond': ['execution_generation', 'prompt_id', 'answer'],
  'model.options': ['picker_usage', 'explicit_only', 'include_unconfigured', 'refresh'],
  'commands.catalog': [],
  'slash.exec': ['command', 'ask_owner', 'attachments'],
  'reload.mcp': ['confirm', 'always', 'answer', 'rev'],
  'profiles.create': ['name', 'description', 'clone_from', 'clone_all', 'clone_channels', 'no_skills', 'no_alias', 'soul', 'model', 'provider', 'share_auth', 'mirror_credentials', 'clone_config', 'sync_imports', 'report'],
};

/** One WebSocket text frame from the server (unmasked). */
function frame(text) {
  const body = Buffer.from(text);
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([head, body]);
}

/** Complete client frames in `buf` (masked, as clients send them) → [{ op, text }], and what is left. */
function readFrames(buf) {
  const out = [];
  for (;;) {
    if (buf.length < 2) break;
    let len = buf[1] & 127;
    let off = 2;
    if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
    const masked = buf[1] & 128;
    const need = off + (masked ? 4 : 0) + len;
    if (buf.length < need) break;
    const mask = masked ? buf.subarray(off, off + 4) : null;
    const data = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
    if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
    out.push({ op: buf[0] & 15, text: data.toString('utf8') });
    buf = buf.subarray(need);
  }
  return { frames: out, rest: buf };
}

/**
 * @param {string} hermesHome the server's HERMES_HOME (state.db is read and written there)
 * @param {{ handlers?: Record<string, (params: any) => any>, speak?: (body: any, req: any, res: any) => void, control?: Record<string, (params: any) => any>, skills?: { name: string, category?: string }[] }} [opts]
 *   answers for further JSON-RPC methods, and for further verbs of the control socket (e.g. reload-plugins);
 *   `skills`: what GET /api/skills lists
 * A handler may return a promise. `emit(params)` sends a gateway event (`{ method: 'event', params }`) to every
 * connected client, as Hermes streams a session's live events.
 * @returns {Promise<{ calls: { method: string, params: any }[], uploads: any[], submitted: () => any[], emit: (params: object) => void, drop: () => void, close: () => Promise<void> }>}
 */
const listProfiles = (home) => {
  try { return fs.readdirSync(path.join(home, 'profiles')).map((n) => path.join(home, 'profiles', n)).filter((d) => fs.existsSync(path.join(d, 'config.yaml'))); } catch { return []; }
};

export async function fakeGateway(hermesHome, { handlers = {}, control: verbs = {}, speak, skills = [] } = {}) {
  const { DatabaseSync } = await import('node:sqlite');
  const calls = [];
  const uploads = [];
  const sockets = new Set();
  let n = 0;
  const dbFile = path.join(hermesHome, 'state.db');
  const owner = new Map(); // session id -> the (non-served) profile it lives in
  const refuse = (reason) => Object.assign(new Error(reason), { code: 4001, data: { reason } });
  const SERVED = 'default';

  const rpc = async (method, params) => {
    calls.push({ method, params });
    const extra = PARAMS[method] && Object.keys(params).filter((k) => !['profile', 'session_id', ...PARAMS[method]].includes(k));
    if (extra?.length) throw Object.assign(new Error('invalid_params'), { code: 4001, data: { reason: 'invalid_params', fields: extra } });
    if (method !== 'session.create' && typeof params.session_id === 'string') {
      const lives = owner.get(params.session_id) || SERVED;
      const named = params.profile || SERVED;
      if (lives !== named) throw refuse(method === 'prompt.submit' ? 'permission_denied' : 'not_found');
    }
    const result = await answer(method, params);
    if (method === 'session.create' && params.profile && params.profile !== SERVED) {
      const id = result?.session_id || result?.stored_session_id;
      if (id) owner.set(id, params.profile);
    }
    return result;
  };
  const inDb = (fn) => { const db = new DatabaseSync(dbFile, { timeout: 5000 }); try { return fn(db); } finally { db.close(); } };
  const holderOf = (title) => inDb((db) => db.prepare('SELECT id FROM sessions WHERE title = ? OR id = ?').get(title, title)?.id);
  const answer = (method, params) => {
    // Like Hermes: a title belongs to one session. A create with a known one, or with an id, answers with that old session, archived or not.
    if (method === 'session.create' && params.title && !params.profile && fs.existsSync(dbFile)) {
      const old = holderOf(params.title);
      if (old) return { session_id: old };
    }
    const title = method === 'slash.exec' && String(params.command).match(/^\/title (.+)$/)?.[1];
    if (title && !params.profile) {
      if (holderOf(title)) return { type: 'exec', output: `Title '${title}' is already in use` };
      inDb((db) => db.prepare('UPDATE sessions SET title = ? WHERE id = ?').run(title, params.session_id));
      return { type: 'exec', output: `Session title set: ${title}` };
    }
    if (handlers[method]) return handlers[method](params);
    if (method === 'session.create') {
      const id = `fake-${++n}-${crypto.randomUUID().slice(0, 8)}`;
      const db = new DatabaseSync(dbFile, { timeout: 5000 });
      const now = Date.now() / 1000;
      // Like Hermes: `hidden` sessions are marked in the row (left out of every list that asks for hidden = 0).
      db.prepare('INSERT INTO sessions (id, source, title, started_at, last_activity_at, message_count, hidden) VALUES (?, ?, ?, ?, ?, 0, ?)').run(id, 'gui', params.title || null, now, now, params.hidden ? 1 : 0);
      db.close();
      return { session_id: id };
    }
    if (method === 'prompt.submit') {
      // Hermes writes the turn as submitted: the text with its notes, the image uploads' paths as markers, the id it was submitted under.
      const images = (params.attachments || []).map((a) => `\n\n[Image attached at: ${a.path}]`).join('');
      const db = new DatabaseSync(dbFile, { timeout: 5000 });
      db.prepare('INSERT INTO messages (session_id, role, content, timestamp, display_metadata) VALUES (?, ?, ?, ?, ?)').run(params.session_id, 'user', `${params.text}${images}`, Date.now() / 1000, JSON.stringify({ submission_id: params.submission_id }));
      db.prepare('UPDATE sessions SET message_count = message_count + 1, last_activity_at = ? WHERE id = ?').run(Date.now() / 1000, params.session_id);
      db.close();
      return { status: 'streaming' };
    }
    return {};
  };

  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    if (req.url === '/api/chat/image-upload') {
      const j = JSON.parse(body);
      uploads.push(j);
      const file = path.join(hermesHome, 'cache', 'images', j.filename || 'image.png');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(j.data_url.slice(j.data_url.indexOf(',') + 1), 'base64'));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ path: file, mime_type: j.data_url.slice(5, j.data_url.indexOf(';')) }));
    }
    if (req.url === '/api/audio/speak' && speak) {
      return speak(body ? JSON.parse(body) : undefined, req, res);
    }
    // Speech to text: the audio's text is its own content ("silence" fails like a Hermes without STT).
    if (req.url === '/api/audio/transcribe') {
      const j = JSON.parse(body);
      const said = Buffer.from(j.data_url.slice(j.data_url.indexOf(',') + 1), 'base64').toString('utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(said === 'silence' ? { ok: false, error: 'no STT provider' } : { ok: true, transcript: ` ${said} ` }));
    }
    if (req.url.startsWith('/api/skills?')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(skills));
    }
    res.writeHead(404);
    res.end();
  });
  server.on('upgrade', (req, socket) => {
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: hermes-gateway-v1\r\n\r\n`);
    sockets.add(socket);
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      const r = readFrames(Buffer.concat([buf, d]));
      buf = r.rest;
      for (const f of r.frames) {
        if (f.op === 8) { socket.end(); return; }
        if (f.op !== 1) continue;
        const msg = JSON.parse(f.text);
        Promise.resolve().then(() => rpc(msg.method, msg.params || {}))
          .then((result) => ({ jsonrpc: '2.0', id: msg.id, result }), (err) => ({ jsonrpc: '2.0', id: msg.id, error: { code: err.code ?? -32000, message: err.message, ...(err.data ? { data: err.data } : {}) } }))
          .then((reply) => { if (!socket.destroyed) socket.write(frame(JSON.stringify(reply))); });
      }
    });
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  fs.mkdirSync(hermesHome, { recursive: true });
  const sockPath = path.join(hermesHome, 'gateway.sock');
  const control = net.createServer((c) => {
    let buf = '';
    c.on('data', (d) => {
      buf += d;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      const req = JSON.parse(buf.slice(0, nl));
      // Like a multiplexing gateway: the home plus every profile under profiles/ (Hermes rescans it).
      const served = () => [hermesHome, ...listProfiles(hermesHome)].map((h) => ({ profile_id: h }));
      const result = req.verb === 'identify' ? { api_origin: origin, instance_id: 'fake', served_profiles: served() }
        : req.verb === 'rescan-profiles' ? { served_profiles: served() }
          : verbs[req.verb] ? verbs[req.verb](req.params || req)
            : { ticket: crypto.randomUUID() };
      c.end(`${JSON.stringify({ id: req.id, result })}\n`);
    });
    c.on('error', () => {});
  });
  await new Promise((r) => control.listen(sockPath, r));

  // Every open connection, also one that is still in its handshake: close() waits for all of them.
  const open = new Set();
  let closing = false;
  for (const srv of [server, control]) srv.on('connection', (c) => {
    if (closing) return c.destroy();
    open.add(c);
    c.on('close', () => open.delete(c));
  });

  return {
    calls,
    uploads,
    submitted: () => calls.filter((c) => c.method === 'prompt.submit').map((c) => c.params),
    emit: (params) => { for (const s of sockets) if (!s.destroyed) s.write(frame(JSON.stringify({ jsonrpc: '2.0', method: 'event', params }))); },
    /** Cuts the clients' connections, as a gateway that restarts; they connect again. */
    drop: () => { for (const s of sockets) s.destroy(); },
    close: async () => {
      closing = true;
      for (const c of open) c.destroy();
      await new Promise((r) => server.close(r));
      await new Promise((r) => control.close(r));
    },
  };
}
