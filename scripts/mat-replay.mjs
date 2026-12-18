#!/usr/bin/env node
// Replays Mat's generic cases (server/test/fixtures/mat-replay.json) against a real model on a Hermes gateway, in
// a DRY RUN: every case is one hidden session in Mat's profile created with NO tools at all (`toolsets: []`: no
// board tools, no MCP servers, no terminal; 0.12.1) and the dry-run prompt; the decision is printed with what the
// backend would make of it, nothing is posted or done. The sessions are deleted at the end.
//
//   node scripts/mat-replay.mjs [--hermes-home ~/.hermes] [--profile default-mat] [--case 4-ops-overdue-list] [--json]
//
// The sessions have no tools, so nothing can be called; approvals (there should be none) are declined anyway, and
// every tool call that still shows up is counted (`toolCalls`) and fails the case.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HermesGateway } from '../server/src/hermes-ws.mjs';
import { replayPrompt, evaluate, DRY_RUN_SESSION } from '../server/src/mat-replay.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const home = (arg('hermes-home') || process.env.HERMES_HOME || path.join(os.homedir(), '.hermes')).replace(/^~/, os.homedir());
const profile = arg('profile', 'default-mat');
const only = arg('case');
const asJson = process.argv.includes('--json');
const TIMEOUT = 5 * 60e3;

const { cases } = JSON.parse(fs.readFileSync(path.join(here, '..', 'server', 'test', 'fixtures', 'mat-replay.json'), 'utf8'));
const gw = new HermesGateway({ hermesHome: home });
gw.on('log', () => {});
const waiters = new Map();
gw.on('event', (ev) => {
  const w = waiters.get(ev.session_id);
  if (!w) return;
  const p = ev.payload || {};
  if (ev.type === 'message.delta' && p.text) w.text += p.text;
  else if (ev.type === 'message.complete') w.done(typeof p.text === 'string' && p.text.trim() ? p.text : w.text);
  else if (ev.type === 'approval.request' && p.prompt_id) {
    w.approvals++;
    gw.respondApproval(ev.session_id, { generation: ev.execution_generation ?? p.execution_generation, promptId: p.prompt_id, choice: 'deny' }).catch(() => {});
  } else if (ev.type === 'clarify.request' && p.prompt_id) {
    gw.respondClarify(ev.session_id, { generation: ev.execution_generation ?? p.execution_generation, promptId: p.prompt_id, answer: 'Dry run: decide yourself and answer with the JSON.' }).catch(() => {});
  } else if (ev.type === 'tool.start' || ev.type === 'tool.started') w.tools++;
});

async function runCase(c) {
  const { id } = await gw.createSession({ title: `Mat · replay ${c.id} ${crypto.randomUUID().slice(0, 8)}`, ...DRY_RUN_SESSION, profile });
  const w = { text: '', tools: 0, approvals: 0 };
  const reply = new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), TIMEOUT);
    w.done = (x) => { clearTimeout(t); resolve(x); };
  });
  waiters.set(id, w);
  const started = Date.now();
  await gw.submit(id, { text: replayPrompt(c) });
  const text = await reply;
  waiters.delete(id);
  return { id, text, ms: Date.now() - started, tools: w.tools, approvals: w.approvals };
}

async function remove(id) {
  try {
    const snap = await gw.call('session.resume', { session_id: id, omit_messages: true, profile });
    await gw.call('session.mutate', { session_id: id, request_id: crypto.randomUUID(), expected_revision: snap.revision, expected_generation: snap.execution_generation, operation: 'delete', payload: {}, profile });
    try { await gw.call('session.detach', { session_id: id, subscription_id: snap.subscription_id, profile }); } catch { /* gone with the delete */ }
    try { await gw.call('session.info', { session_id: id, profile }); return 'still there'; } catch (err) { return /not_found/.test(String(err.data?.reason || err.message)) ? 'deleted' : `info: ${err.message}`; }
  } catch (err) { return `not deleted: ${err.message}`; }
}

await gw.connect();
for (let i = 0; i < 50 && !gw.connected; i++) await new Promise((r) => setTimeout(r, 200));
if (!gw.connected) { console.error('gateway not connected'); process.exit(2); }
const rows = [];
for (const c of cases.filter((x) => !only || x.id === only)) {
  let r;
  try { r = await runCase(c); } catch (err) { rows.push({ id: c.id, expect: c.expect, outcome: 'error', pass: false, why: err.message }); continue; }
  const e = evaluate(c, r.text);
  if (r.tools) Object.assign(e, { pass: false, why: `${r.tools} tool call(s) in a dry run without tools` });
  const cleanup = await remove(r.id);
  rows.push({ id: c.id, before: c.before, expect: c.expect, ...e, seconds: Math.round(r.ms / 1000), toolCalls: r.tools, approvalsDeclined: r.approvals, session: r.id, cleanup });
  if (!asJson) console.log(`${e.pass ? 'PASS' : 'FAIL'} ${c.id}: expect ${c.expect} → ${e.outcome}${e.decision ? ` (${e.decision.involve}, ${e.decision.confidence} %)` : ''} · ${e.why}${e.decision?.actions?.length ? ` · actions: ${e.decision.actions.join(' | ')}` : ''}${e.decision?.message ? ` · "${e.decision.message.slice(0, 160)}"` : ''} · ${cleanup}`);
}
if (asJson) console.log(JSON.stringify(rows, null, 2));
else console.log(`\n${rows.filter((r) => r.pass).length}/${rows.length} as expected`);
gw.ws?.close?.();
process.exit(0);
