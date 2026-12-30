// The built-in MCP server's access to the backend (ADR 0031): its own token and the few routes it may call.
//
// The token lives in <data dir>/mcp-token (mode 0600), never in a Hermes config.yaml: the MCP process finds the
// file through <profile home>/agentbox-ui-mcp.json (src/mcp-register.mjs). It is accepted on direct loopback requests only, and only for the routes in
// SCOPE below (the board, threads, the Chat tab, agents and the inbox; reading and the user's own board
// actions). Pairing, devices, plugins, settings, the library, files and deleting are out of reach.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const TOKEN_FILE = 'mcp-token';

/** Reads the token from `file`, creating it (0600) first if it is missing or empty. */
export function ensureMcpToken(file) {
  try {
    const t = fs.readFileSync(file, 'utf8').trim();
    if (t.length >= 32) {
      // A token file someone made world-readable is tightened again.
      if ((fs.statSync(file).mode & 0o077) !== 0) fs.chmodSync(file, 0o600);
      return t;
    }
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const token = crypto.randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${token}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return token;
}

/** Reads an existing token (the MCP process side); throws with a readable message. */
export function readMcpToken(file) {
  let t = '';
  try { t = fs.readFileSync(file, 'utf8').trim(); } catch (err) {
    throw new Error(`cannot read the agentbox-ui MCP token (${file}): ${err.code || err.message}. Is the Agentbox backend running?`);
  }
  if (!t) throw new Error(`the agentbox-ui MCP token file ${file} is empty`);
  return t;
}

const ID = '[^/]+';
// method → path patterns (after the base path is stripped). Kept in step with the tools in mcp-server.mjs.
export const SCOPE = [
  ['GET', /^\/api\/mcp\/info$/],
  ['GET', /^\/api\/sessions$/],
  ['GET', /^\/api\/search$/],
  ['GET', /^\/api\/artifacts$/], // names and paths of artifacts (artifact_list); their content stays out of reach
  ['GET', /^\/api\/board\/archive$/],
  ['GET', new RegExp(`^/api/sessions/${ID}$`)],
  ['GET', new RegExp(`^/api/sessions/${ID}/messages$`)],
  ['GET', new RegExp(`^/api/sessions/${ID}/agents$`)],
  ['GET', /^\/api\/agents\/[^/]+\/timeline$/],
  ['GET', /^\/api\/quick$/],
  ['GET', /^\/api\/inbox$/],
  ['POST', /^\/api\/inbox\/dismiss$/],
  ['GET', /^\/api\/models$/],
  ['GET', /^\/api\/projects$/], // ids and names; creating, renaming and archiving stay the user's
  ['POST', /^\/api\/sessions$/],
  ['POST', /^\/api\/quick$/],
  ['POST', new RegExp(`^/api/sessions/${ID}/messages$`)],
  ['POST', new RegExp(`^/api/sessions/${ID}/interrupt$`)],
  ['POST', new RegExp(`^/api/sessions/${ID}/column$`)],
  ['PUT', new RegExp(`^/api/sessions/${ID}/archive$`)],
  ['DELETE', new RegExp(`^/api/sessions/${ID}/archive$`)],
  ['PUT', new RegExp(`^/api/(sessions|quick)/${ID}/snooze$`)],
  ['DELETE', new RegExp(`^/api/(sessions|quick)/${ID}/snooze$`)],
  // Questions to connected boxes (src/boxes/ace.mjs, ADR 0055), a route of their own: never what people do there.
  ['GET', /^\/api\/boxes\/ace$/],
  ['POST', /^\/api\/boxes\/ace$/],
];

/** Routes only the system bot's token reaches (ADR 0037): its local Hermes and Agentbox administration. */
export const BOT_SCOPE = [
  ['GET', /^\/api\/admin\/hermes\/cron$/],
  ['POST', /^\/api\/admin\/hermes\/cron\/[\w-]{1,80}$/],
  ['GET', /^\/api\/admin\/hermes\/config$/],
  ['POST', /^\/api\/admin\/hermes\/config$/],
  ['POST', /^\/api\/admin\/hermes\/plugins\/[^/]+$/],
  ['POST', /^\/api\/admin\/hermes\/mcp\/[^/]+$/],
  // 0.12.1: Agentbox itself (src/agentbox-admin.mjs): settings, plugins, the served profile's skills.
  ['GET', /^\/api\/admin\/agentbox\/settings$/],
  ['POST', /^\/api\/admin\/agentbox\/settings$/],
  ['GET', /^\/api\/admin\/agentbox\/plugins$/],
  ['POST', /^\/api\/admin\/agentbox\/plugins\/[^/]+$/],
  ['GET', /^\/api\/admin\/agentbox\/skills$/],
  ['GET', /^\/api\/admin\/agentbox\/skills\/[^/]+$/],
  ['POST', /^\/api\/admin\/agentbox\/skills\/[^/]+$/],
  // A question to a hidden helper (src/ace-consult.mjs, ADR 0043).
  ['GET', /^\/api\/consults$/],
  ['POST', /^\/api\/consults$/],
];
export const botOnly = (method, p) => BOT_SCOPE.some(([m, re]) => m === method && re.test(p));

/** May the MCP token call `method path`? */
export const mcpAllowed = (method, p) => SCOPE.some(([m, re]) => m === method && re.test(p));

/**
 * Body checks for the MCP token on write routes: text only. Images, voice and files (which may name a local
 * path) are the UI's business; so is the test flag.
 */
export function mcpBodyError(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.images?.length || body.audio || body.files?.length) return 'the MCP token sends text only (no images, audio or files)';
  if (body.test) return 'test chats are started from the UI';
  return null;
}
