#!/usr/bin/env node
// Runs a command with secrets from the vault as environment variables, its output masked (ADR 0058; compare
// `pass-cli run`):
//
//   node run.mjs --reason "Deploy the site" --env DB_PASSWORD=pass://Agents/Example DB/password -- npm run deploy
//
// Why a wrapper in the agent's own terminal and not a tool that runs commands in the backend: the backend must not
// become a way to run commands for callers that have none today (a Hermes profile without a terminal, a chat that
// only has the MCP tools). Whoever can start this wrapper already runs commands on the box; nobody else gets to.
//
// The values come from the backend's vault listener (tool `resolve`, only while the owner allows running commands),
// go into the child's environment only, never into argv, and every occurrence in the child's stdout / stderr is
// replaced by ******** (also across chunk boundaries). A command that prints a value transformed (base64, reversed,
// split) is not caught: masking prevents accidents, it is no wall against the command itself.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callTool } from './tool-server.mjs';

export const MASK = '********';

/** A stream filter that masks `values` (longest first), holding back just enough to catch a value split over chunks. */
export function masker(values, write) {
  const vals = [...new Set(values.filter((v) => typeof v === 'string' && v.length >= 3))].sort((a, b) => b.length - a.length);
  const keep = vals.length ? Math.max(...vals.map((v) => v.length)) - 1 : 0;
  let buf = '';
  const mask = (s) => { for (const v of vals) s = s.split(v).join(MASK); return s; };
  return {
    push(chunk) {
      buf += chunk;
      const masked = mask(buf);
      // Hold back a tail that may be the start of a value; never cut inside a mask.
      if (masked.length <= keep) { buf = masked; return; }
      let cut = masked.length - keep;
      const m = masked.lastIndexOf(MASK, cut);
      if (m >= 0 && m + MASK.length > cut) cut = m + MASK.length;
      write(masked.slice(0, cut));
      buf = masked.slice(cut);
    },
    end() { if (buf) write(mask(buf)); buf = ''; },
  };
}

export function parseArgs(argv) {
  const env = [];
  let reason = '';
  let i = 0;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { i++; break; }
    if (a === '--env' || a === '-e') { env.push(argv[++i]); continue; }
    if (a.startsWith('--env=')) { env.push(a.slice(6)); continue; }
    if (a === '--reason' || a === '-r') { reason = argv[++i] || ''; continue; }
    if (a.startsWith('--reason=')) { reason = a.slice(9); continue; }
    if (a === '--help' || a === '-h') return { help: true };
    throw new Error(`unknown option ${a} (put the command after --)`);
  }
  const vars = env.map((x) => {
    const eq = String(x || '').indexOf('=');
    const name = eq > 0 ? x.slice(0, eq) : '';
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) throw new Error(`--env needs NAME=pass://vault/item/field, got "${x}"`);
    return { name, ref: x.slice(eq + 1) };
  });
  return { vars, reason, command: argv.slice(i) };
}

const HELP = `Run a command with secrets from Proton Pass as environment variables (output masked).
  run.mjs --reason "<why>" --env NAME=pass://<vault>/<item title or id>/<field> [--env …] -- <command> [args …]
Fields: password, username, email, totp, note, or a custom field's name. The reason is shown to the owner.`;

export async function main(argv, { tools = process.env.AGENTBOX_PASS_TOOLS, client = process.env.AGENTBOX_PASS_CLIENT } = {}) {
  let a;
  try { a = parseArgs(argv); } catch (err) { process.stderr.write(`${err.message}\n${HELP}\n`); return 2; }
  if (a.help) { process.stdout.write(`${HELP}\n`); return 0; }
  if (!a.command.length || !a.vars.length || !a.reason.trim()) { process.stderr.write(`${HELP}\n`); return 2; }
  const who = client || `terminal:${path.basename(process.env.HERMES_HOME || process.env.CLAUDE_CONFIG_DIR || 'shell')}`;
  let values;
  try {
    ({ values } = await callTool(tools || defaultTools(), 'resolve', { refs: a.vars.map((v) => v.ref), reason: a.reason, command: path.basename(a.command[0]) }, { client: who }));
  } catch (err) { process.stderr.write(`proton-pass: ${err.message}\n`); return 3; }
  const env = { ...process.env };
  for (const v of a.vars) env[v.name] = values[v.ref];
  const secrets = Object.values(values);
  return new Promise((resolve) => {
    const child = spawn(a.command[0], a.command.slice(1), { env, stdio: ['inherit', 'pipe', 'pipe'] });
    const out = masker(secrets, (s) => process.stdout.write(s));
    const err = masker(secrets, (s) => process.stderr.write(s));
    child.stdout.setEncoding('utf8').on('data', (d) => out.push(d));
    child.stderr.setEncoding('utf8').on('data', (d) => err.push(d));
    child.on('error', (e) => { process.stderr.write(`proton-pass: ${e.message}\n`); resolve(127); });
    child.on('close', (code, signal) => { out.end(); err.end(); resolve(code ?? (signal ? 128 : 1)); });
  });
}

/** tools.json next to this plugin's data: <data>/plugins/proton-pass/tools.json, from AGENTBOX_UI_DATA_DIR or ~/.agentbox-ui. */
function defaultTools() {
  throw new Error('AGENTBOX_PASS_TOOLS is not set: use the exact command pass_status gives (runCommand)');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
