#!/usr/bin/env node
// A stand-in for Proton's pass-cli 2.8.2 (ADR 0058) for the plugin's tests: the commands, flags, outputs and error
// texts the plugin relies on, as read from the 2.8.2 --help texts and source. No network, no crypto.
//
// "Proton's servers" are a JSON file: <PROTON_PASS_SESSION_DIR>/../fake-server.json (tokens, vaults with roles,
// items, `epoch` to invalidate every session, `offline`, `loginDelayMs`). The session is
// <PROTON_PASS_SESSION_DIR>/.session/session.json, like the real one's directory. Every call is appended to
// fake-calls.jsonl next to the server file (argv, whether a reason was set and the env keys; never the env values).
//
// Like the real CLI, errors quote input (a bad field, a malformed token) so the plugin's scrubbing is tested.

import fs from 'node:fs';
import path from 'node:path';

const env = process.env;
const sessionRoot = env.PROTON_PASS_SESSION_DIR;
const serverFile = path.join(sessionRoot, '..', 'fake-server.json');
const callsFile = path.join(sessionRoot, '..', 'fake-calls.jsonl');
const sessDir = path.join(sessionRoot, '.session');
const sessFile = path.join(sessDir, 'session.json');
const argv = process.argv.slice(2);

const out = (s) => process.stdout.write(s.endsWith('\n') ? s : `${s}\n`);
const die = (msg, cause) => { process.stderr.write(`\x1b[31mError:\x1b[0m ${msg}\n${cause ? `\nCaused by:\n    ${cause}\n` : ''}`); process.exit(1); };
const load = () => JSON.parse(fs.readFileSync(serverFile, 'utf8'));
const save = (s) => { fs.writeFileSync(`${serverFile}.tmp`, JSON.stringify(s, null, 2)); fs.renameSync(`${serverFile}.tmp`, serverFile); };
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const flags = (name) => argv.flatMap((a, i) => (a === name ? [argv[i + 1]] : []));
const has = (name) => argv.includes(name) || argv.some((a) => a.startsWith(`${name}=`));
const json = () => flag('--output') === 'json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.appendFileSync(callsFile, `${JSON.stringify({ argv, reason: env.PROTON_PASS_AGENT_REASON ?? null, keys: Object.keys(env).filter((k) => k.startsWith('PROTON_PASS')).sort() })}\n`);

const server = load();
if (server.offline && argv[0] !== 'logout') die('Failed to send request', 'no servers available');

function session() {
  let s;
  try { s = JSON.parse(fs.readFileSync(sessFile, 'utf8')); } catch { die('This operation requires an authenticated client'); }
  const tok = server.tokens[s.token];
  if (!tok || tok.revoked || s.epoch !== (server.epoch || 0)) {
    fs.rmSync(sessDir, { recursive: true, force: true });
    die('Your session has been invalidated and you have been logged out automatically.');
  }
  return { ...s, tok };
}
const isAgent = (s) => s.tok.name.startsWith('[Agent] ');
function needReason(s) {
  if (!isAgent(s)) return;
  const r = env.PROTON_PASS_AGENT_REASON;
  if (!r) die('This operation requires a reason: set PROTON_PASS_AGENT_REASON');
  if (r.length > 300) die('PROTON_PASS_AGENT_REASON must be at most 300 characters');
}
function vaultOf(s, shareId) {
  const v = server.vaults.find((x) => x.share_id === shareId && s.tok.vaults.includes(x.share_id));
  if (!v) die('Error finding vault', `share ${shareId}`);
  return v;
}
const role = (s, shareId) => s.tok.roles?.[shareId] || 'Viewer';
const writable = (s, shareId) => ['Owner', 'Manager', 'Editor'].includes(role(s, shareId));
function itemOf(shareId, itemId) {
  const it = (server.items[shareId] || []).find((x) => x.id === itemId);
  if (!it) die(`Item not found: ${itemId}`);
  return it;
}
const view = (shareId, it, secrets = true) => ({
  id: it.id, share_id: shareId, modify_time: it.modify_time || 1,
  content: { title: it.title, note: secrets ? it.note || '' : '', content: { Login: { email: it.email || '', username: it.username || '', password: secrets ? it.password || '' : '', urls: it.urls || [], totp_uri: secrets ? it.totp_uri || '' : '' } }, extra_fields: secrets ? it.extra_fields || [] : [] },
});

const [a, b, c] = argv;
if (a === 'login') {
  const t = env.PROTON_PASS_PERSONAL_ACCESS_TOKEN;
  if (!t) die('Interactive login is not available here');
  if (fs.existsSync(sessFile)) die('Already authenticated');
  const m = /^pst_([^:]*)::(.+)$/.exec(t);
  if (!m || m[1].length !== 64) die(`Failed to parse personal access token "${t}"`, `must have exactly 64 characters after 'pst_'`);
  const tok = server.tokens[t];
  if (server.loginError) die('Could not log in', server.loginError);
  if (!tok || tok.revoked) die('Could not log in', 'This personal access token is invalid, expired or has been deleted.');
  await sleep(server.loginDelayMs || 0);
  fs.mkdirSync(sessDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(sessFile, JSON.stringify({ token: t, epoch: server.epoch || 0 }));
  const s2 = load();
  s2.logins = (s2.logins || 0) + 1;
  save(s2);
  out('Personal access token session created successfully');
  out(`Successfully logged in as personal access token: ${tok.name}`);
  process.exit(0);
}
if (a === 'logout') {
  if (!has('--force')) {
    if (!fs.existsSync(sessFile)) die('This operation requires an authenticated client');
    const s2 = load();
    s2.logouts = (s2.logouts || 0) + 1;
    save(s2);
  }
  fs.rmSync(sessDir, { recursive: true, force: true });
  out('Logged out');
  process.exit(0);
}

const s = session();
if (a === 'info') { out(JSON.stringify({ personal_access_token_name: s.tok.name, username: null, email: null })); process.exit(0); }
if (a === 'vault' && b === 'list') {
  out(JSON.stringify({ vaults: server.vaults.filter((v) => s.tok.vaults.includes(v.share_id)).map((v) => ({ name: v.name, vault_id: `v-${v.share_id}`, share_id: v.share_id })) }));
  process.exit(0);
}
if (a === 'share' && b === 'list') {
  out(JSON.stringify({ shares: s.tok.vaults.map((id) => ({ id, name: server.vaults.find((v) => v.share_id === id)?.name, share_type: 'Vault', share_role: role(s, id) })) }));
  process.exit(0);
}
if (a === 'item' && b === 'list') {
  const shareId = flag('--share-id');
  vaultOf(s, shareId);
  const show = has('--show-secrets');
  if (show && isAgent(s)) die('--show-secrets is not allowed for agent sessions');
  const items = (server.items[shareId] || []).map((it) => (show ? view(shareId, it) : { id: it.id, share_id: shareId, title: it.title, item_type: 'Login', modify_time: it.modify_time || 1 }));
  out(JSON.stringify({ items }));
  process.exit(0);
}
if (a === 'item' && b === 'view') {
  needReason(s);
  const shareId = flag('--share-id');
  vaultOf(s, shareId);
  out(JSON.stringify({ item: view(shareId, itemOf(shareId, flag('--item-id'))) }));
  process.exit(0);
}
if (a === 'item' && b === 'totp') {
  needReason(s);
  const shareId = flag('--share-id');
  vaultOf(s, shareId);
  const it = itemOf(shareId, flag('--item-id'));
  if (!it.totp_uri) die('Item has no TOTP');
  out(JSON.stringify({ totp: it.totp_code || '123456', totp_uri: it.totp_code || '123456' }));
  process.exit(0);
}
if (a === 'item' && b === 'create' && c === 'login') {
  needReason(s);
  const shareId = flag('--share-id');
  vaultOf(s, shareId);
  if (!writable(s, shareId)) die('Cannot create new item due to permissions');
  let it;
  if (flag('--from-template') === '-') {
    const tpl = JSON.parse(fs.readFileSync(0, 'utf8'));
    it = { title: tpl.title, username: tpl.username, email: tpl.email, password: tpl.password, urls: tpl.urls || [] };
  } else {
    const gen = argv.find((x) => x.startsWith('--generate-password'));
    const len = Number((gen || '').split('=')[1]?.split(',')[0]) || 20;
    it = { title: flag('--title'), username: flag('--username'), email: flag('--email'), urls: flags('--url'), password: gen ? `gen-${'x'.repeat(Math.max(0, len - 4))}` : flag('--password') };
  }
  it.id = `item${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const s2 = load();
  (s2.items[shareId] ||= []).push(it);
  save(s2);
  out(it.id);
  process.exit(0);
}
if (a === 'item' && b === 'update') {
  needReason(s);
  const shareId = flag('--share-id');
  vaultOf(s, shareId);
  if (!writable(s, shareId)) die('Cannot update item due to permissions');
  const s2 = load();
  const it = (s2.items[shareId] || []).find((x) => x.id === flag('--item-id'));
  if (!it) die(`Item not found: ${flag('--item-id')}`);
  for (const f of flags('--field')) {
    const eq = f.indexOf('=');
    const k = f.slice(0, eq);
    if (!['title', 'username', 'email', 'password', 'note'].includes(k)) die(`Unknown field in "${f}"`);
    (it.history ||= []).push({ field: k, old: it[k] });
    it[k] = f.slice(eq + 1);
  }
  it.modify_time = (it.modify_time || 1) + 1;
  save(s2);
  out('Item updated');
  process.exit(0);
}
die(`unrecognized subcommand '${argv.join(' ')}'`);
