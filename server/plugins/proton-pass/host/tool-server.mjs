// The door the vault tools use (ADR 0058): a listener of the backend on 127.0.0.1 (a free port), with a token of its
// own, that answers only the vault's routes (POST /v1/<tool>). The stdio MCP server (mcp.mjs) and the `run` wrapper
// (run.mjs) find it through <data>/plugins/proton-pass/tools.json (URL and the token file's path, never the token).
//
// Apart from the backend's main port on purpose: the board's, the MCP and the system bot's tokens are not accepted
// here, and this token is unknown to every route of the main port (401 there). The Proton token and pass-cli stay in
// the backend; callers get results, never the session.
//
// Refused: anything not from loopback, requests with forwarding headers (a tunnel or proxy in between), any Origin
// header (a web page in a browser on this machine), a Host header other than our own address (DNS rebinding), bodies
// over 64 KB, other methods and paths.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';

export const TOOLS_FILE = 'tools.json';
export const TOKEN_FILE = 'tool-token';
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'x-iroh-remote-id', 'x-agentbox-proxy-secret'];

const same = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

/** The token (0600 file in the plugin's data dir), created when missing. */
export function ensureToolToken(file) {
  try {
    const t = fs.readFileSync(file, 'utf8').trim();
    if (t.length >= 32) { if ((fs.statSync(file).mode & 0o077) !== 0) fs.chmodSync(file, 0o600); return t; }
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const token = crypto.randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${file}.tmp`, `${token}\n`, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
  return token;
}

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {(tool: string, body: object, client: string) => Promise<object>} o.handle  throws { status, message }
 * @param {(msg: string) => void} [o.warn]
 * @param {number} [o.port]  0: a free one
 */
export async function startToolServer({ dataDir, handle, warn = () => {}, port = 0 }) {
  const tokenFile = path.join(dataDir, TOKEN_FILE);
  const token = ensureToolToken(tokenFile);
  let self = '';
  const send = (res, status, body) => {
    const data = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(data) });
    res.end(data);
  };
  const server = http.createServer(async (req, res) => {
    try {
      if (!LOCAL.has(req.socket.remoteAddress)) return send(res, 403, { error: 'loopback only' });
      if (FORWARDED.some((h) => req.headers[h] != null)) return send(res, 403, { error: 'not through a proxy or tunnel' });
      if (req.headers.origin != null) return send(res, 403, { error: 'not from a web page' });
      if (req.headers.host !== self) return send(res, 403, { error: 'wrong host' });
      const auth = String(req.headers.authorization || '');
      if (!auth.startsWith('Bearer ') || !same(auth.slice(7), token)) return send(res, 401, { error: 'unauthorized' });
      const m = req.url.match(/^\/v1\/([a-z_]{1,40})$/);
      if (req.method !== 'POST' || !m) return send(res, 404, { error: 'not found' });
      if (!/^application\/json\b/.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'JSON only' });
      const chunks = [];
      let size = 0;
      for await (const c of req) { size += c.length; if (size > 64 * 1024) return send(res, 413, { error: 'too large' }); chunks.push(c); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return send(res, 400, { error: 'body is not JSON' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'body must be an object' });
      const client = String(req.headers['x-agentbox-pass-client'] || 'unknown').replace(/[^\w:.@ -]/g, '').slice(0, 80) || 'unknown';
      return send(res, 200, await handle(m[1], body, client));
    } catch (err) {
      const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
      if (status >= 500) warn(`tool request failed: ${err?.message || err}`);
      return send(res, status, { error: String(err?.message || 'failed').slice(0, 500) });
    }
  });
  server.requestTimeout = 5 * 60_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const { port: bound } = server.address();
  self = `127.0.0.1:${bound}`;
  const url = `http://${self}`;
  const file = path.join(dataDir, TOOLS_FILE);
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify({ url, tokenFile, pid: process.pid }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
  return {
    url, tokenFile,
    async close() {
      try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d.url === url) fs.rmSync(file, { force: true }); } catch { /* gone */ }
      server.closeAllConnections?.();
      await new Promise((r) => server.close(() => r()));
    },
  };
}

/** The caller's side (mcp.mjs, run.mjs): where the backend's vault tools are, read on every call. */
export function readTools(file) {
  let info;
  try { info = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {
    throw new Error('the Proton Pass tools are not available: the Proton Pass plugin is off or the Agentbox backend is not running');
  }
  let token = '';
  try { token = fs.readFileSync(info.tokenFile, 'utf8').trim(); } catch { /* below */ }
  if (!info?.url || !token) throw new Error('the Proton Pass tools are not set up completely (no token); switch the plugin off and on again');
  return { url: info.url, token };
}

/** POST a tool call to the backend. */
export async function callTool(file, tool, body, { client = 'unknown', fetchImpl = fetch, timeoutMs = 4 * 60_000 } = {}) {
  const { url, token } = readTools(file);
  let res;
  try {
    res = await fetchImpl(`${url}/v1/${tool}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Agentbox-Pass-Client': client },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) { throw new Error(`the Agentbox backend is not reachable (${err.cause?.code || err.name}); is it running?`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `${res.status}`), { status: res.status });
  return data;
}
