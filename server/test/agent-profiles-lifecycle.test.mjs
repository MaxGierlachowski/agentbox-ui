// Settings → Agents, profile lifecycle and SOUL (ADR 0042): create, describe, rename, delete (after an export
// backup; undo = import), SOUL.md read/write with a guard against outside changes. Everything goes through Hermes'
// CLI with fixed argv in the Hermes root (the fake CLI acts like Hermes and logs every call); the served profile,
// Ace's and the root profile are never renamed or deleted, Ace's SOUL is not written here, nothing reads as a flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { profileContents, profileHome } from '../src/hermes-profiles.mjs';
import { HermesAdmin } from '../src/hermes-admin.mjs';
import { startServer } from './helpers/server.mjs';
import { fakeGateway } from './helpers/fake-gateway.mjs';

const FAKE_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers', 'fake-hermes-cli.mjs');
fs.chmodSync(FAKE_CLI, 0o755);
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

function hermesRoot(root) {
  write(path.join(root, 'config.yaml'), 'model:\n  default: claude-opus-5-6\n  provider: anthropic\n');
  write(path.join(root, 'SOUL.md'), 'Main.\n');
  write(path.join(root, 'profiles', 'default-ace', 'SOUL.md'), 'You are Ace.\n');
  write(path.join(root, 'profiles', 'support', 'SOUL.md'), 'Support specialist.\n');
  write(path.join(root, 'profiles', 'support', '.env'), 'SECRET=1\n');
  write(path.join(root, 'profiles', 'support', 'memories', 'MEMORY.md'), 'remembered\n');
  write(path.join(root, 'profiles', 'support', 'skills', 'ops', 'triage', 'SKILL.md'), '---\nname: triage\n---\n');
  write(path.join(root, 'profiles', 'support', 'cron', 'jobs.json'), JSON.stringify({ jobs: [{ id: 'a' }, { id: 'b' }] }));
  write(path.join(root, 'profiles', 'no-export', 'SOUL.md'), 'x\n');
  return root;
}

const calls = (root) => fs.readFileSync(path.join(root, 'cli-calls.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function admin(root, backupDir) {
  return new HermesAdmin({
    bin: FAKE_CLI, homes: () => ({ served: root, own: path.join(root, 'profiles', 'default-ace') }),
    named: (n) => profileHome(root, n), root: () => root, keep: () => ['default', 'default-ace'], soulLocked: () => ['default-ace'], backupDir,
  });
}

test('create, describe, rename and delete through the CLI in the Hermes root, each with its undo', async () => {
  const root = hermesRoot(fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-')));
  const backups = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-bk-'));
  const a = admin(root, backups);

  const c = await a.profileCreate('writer', { description: '-x: drafts\nposts', model: 'claude-sonnet-5-6', provider: 'anthropic' });
  assert.deepEqual(c.after, { name: 'writer', description: '-x: drafts posts', model: 'claude-sonnet-5-6' });
  // Fixed argv, no wrapper script outside the Hermes home, the description never read as a flag.
  assert.deepEqual(calls(root)[0], ['profile', 'create', 'writer', '--no-alias', '--description=-x: drafts posts']);
  await assert.rejects(a.profileCreate('writer'), (e) => e.status === 409);
  await assert.rejects(a.profileCreate('--help'), (e) => e.status === 400);
  await assert.rejects(a.profileCreate('../x'), (e) => e.status === 400);
  await assert.rejects(a.profileCreate('ok', { description: 'x'.repeat(301) }), (e) => e.status === 400);

  const d = await a.profileDescribe('writer', 'Writes the blog');
  assert.deepEqual(d.before, { description: '-x: drafts posts' });
  await a.undo(d.undo);
  assert.equal(a.description('writer'), '-x: drafts posts');
  await assert.rejects(a.profileDescribe('writer', '  '), (e) => e.status === 400);

  const r = await a.profileRename('writer', 'author');
  assert.equal(profileHome(root, 'writer'), null);
  assert.ok(profileHome(root, 'author'));
  await a.undo(r.undo);
  assert.ok(profileHome(root, 'writer'));
  await assert.rejects(a.profileRename('writer', 'support'), (e) => e.status === 409);
  await assert.rejects(a.profileRename('writer', 'default'), (e) => e.status === 409);
  // The served profile, Ace's and the root profile stay.
  await assert.rejects(a.profileRename('default-ace', 'x'), (e) => e.status === 403);
  await assert.rejects(a.profileDelete('default-ace'), (e) => e.status === 403);
  await assert.rejects(a.profileDelete('default'), (e) => e.status === 403);

  // Delete: export first (credentials stay out of the backup, 0600), then delete; the undo imports it.
  assert.deepEqual(profileContents(profileHome(root, 'support')), { sessions: 0, memory: 1, skills: 1, crons: 2 });
  const del = await a.profileDelete('support');
  assert.equal(profileHome(root, 'support'), null);
  const archive = path.join(backups, del.backup);
  assert.equal(fs.statSync(archive).mode & 0o777, 0o600);
  assert.ok(!fs.readFileSync(archive, 'utf8').includes('SECRET'));
  assert.deepEqual(a.profileBackups().map((b) => b.profile), ['support']);
  const back = await a.undo(del.undo);
  assert.equal(back.kind, 'profile.restore');
  assert.equal(fs.readFileSync(path.join(root, 'profiles', 'support', 'SOUL.md'), 'utf8'), 'Support specialist.\n');
  await assert.rejects(a.profileRestore('support', del.backup), (e) => e.status === 409);
  await assert.rejects(a.profileRestore('other', '../../etc/passwd'), (e) => e.status === 400);
  // An export that fails deletes nothing.
  await assert.rejects(a.profileDelete('no-export'), (e) => e.status === 502);
  assert.ok(profileHome(root, 'no-export'));
  // Every call ran in the Hermes root with fixed argv; nothing went into a profile's own home.
  for (const c of calls(root)) assert.equal(c[0], 'profile');
});

test('SOUL.md: read, write with the base guard, undo; Ace\'s is locked; no path out of the profile', async () => {
  const root = hermesRoot(fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-')));
  const a = admin(root, fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-bk-')));
  const soul = path.join(root, 'profiles', 'support', 'SOUL.md');
  fs.chmodSync(soul, 0o600);
  assert.deepEqual(a.soul('support'), { name: 'support', text: 'Support specialist.\n', locked: false });
  const w = await a.setSoul('support', 'Support specialist.\nBe brief.\n', { base: 'Support specialist.\n' });
  assert.equal(fs.readFileSync(soul, 'utf8'), 'Support specialist.\nBe brief.\n');
  assert.equal(fs.statSync(soul).mode & 0o777, 0o600);
  // Changed outside since the editor loaded it: refused.
  await assert.rejects(a.setSoul('support', 'x', { base: 'Support specialist.\n' }), (e) => e.status === 409);
  await a.undo(w.undo);
  assert.equal(fs.readFileSync(soul, 'utf8'), 'Support specialist.\n');
  // The undo is guarded too: a later edit is not overwritten.
  fs.writeFileSync(soul, 'edited elsewhere\n');
  await assert.rejects(a.undo(w.undo), (e) => e.status === 409);

  assert.equal(a.soul('default-ace').locked, true);
  await assert.rejects(a.setSoul('default-ace', 'x'), (e) => e.status === 403);
  await assert.rejects(a.setSoul('support', 'x'.repeat(70 * 1024)), (e) => e.status === 413);
  await assert.rejects(a.setSoul('support', 'a\u0000b'), (e) => e.status === 400);
  assert.throws(() => a.soul('../support'), (e) => e.status === 400);
  // A SOUL.md that is a symlink out of the profile is not read or written.
  const outside = path.join(root, 'outside.md');
  fs.writeFileSync(outside, 'outside\n');
  fs.rmSync(soul);
  fs.symlinkSync(outside, soul);
  assert.throws(() => a.soul('support'), (e) => e.status === 409);
  await assert.rejects(a.setSoul('support', 'x'), (e) => e.status === 409);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside\n');
});

test('through the server: lifecycle routes, labels follow a rename, unlink on delete and come back on restore', async () => {
  let gw;
  const srv = await startServer({ AGENTBOX_UI_TOKEN: 't0k', AGENTBOX_UI_HERMES_BIN: FAKE_CLI }, {
    home: (dir) => { const root = path.join(dir, 'hermes'); hermesRoot(root); gw = fakeGateway(root); },
  });
  const g = await gw;
  const api = (url, init = {}) => fetch(`${srv.base}${url}`, { ...init, headers: { authorization: 'Bearer t0k', 'content-type': 'application/json' } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const projects = await api('/api/projects');
    const project = projects.body.projects?.[0]?.id || 'default';
    const label = await api('/api/labels', { method: 'POST', body: JSON.stringify({ project, name: 'Support', profile: 'support' }) });
    assert.equal(label.status, 200, JSON.stringify(label.body));
    const labelId = label.body.label.id;
    const labelProfile = async () => (await api("/api/projects")).body.labels.find((l) => l.id === labelId).profile;

    const created = await api('/api/hermes/profiles', { method: 'POST', body: JSON.stringify({ name: 'writer', description: 'Writes' }) });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    assert.ok(created.body.profiles.some((p) => p.name === 'writer'));
    assert.deepEqual(created.body.change.undo, { op: 'profileDelete', args: ['writer'] });

    const contents = await api('/api/hermes/profiles/support/contents');
    assert.deepEqual(contents.body, { name: 'support', sessions: 0, memory: 1, skills: 1, crons: 2, labels: ['Support'] });

    const ren = await api('/api/hermes/profiles/support', { method: 'PATCH', body: JSON.stringify({ name: 'helpdesk' }) });
    assert.equal(ren.status, 200, JSON.stringify(ren.body));
    assert.equal(await labelProfile(), 'helpdesk');
    assert.equal((await api('/api/hermes/profiles/default-ace', { method: 'PATCH', body: JSON.stringify({ name: 'x' }) })).status, 403);
    assert.equal((await api('/api/hermes/profiles/default', { method: 'DELETE' })).status, 403);

    const del = await api('/api/hermes/profiles/helpdesk', { method: 'DELETE' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.equal(del.body.change.labels, 1);
    assert.equal(await labelProfile(), null);
    assert.equal((await api('/api/hermes/profiles/backups')).body.backups[0].profile, 'helpdesk');
    const restored = await api('/api/hermes/profiles/helpdesk/restore', { method: 'POST', body: JSON.stringify({ backup: del.body.change.backup }) });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.equal(await labelProfile(), 'helpdesk');

    const soul = await api('/api/hermes/profiles/helpdesk/soul');
    assert.equal(soul.body.text, 'Support specialist.\n');
    const put = await api('/api/hermes/profiles/helpdesk/soul', { method: 'PUT', body: JSON.stringify({ text: 'New.\n', base: soul.body.text }) });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.change.before.text, 'Support specialist.\n');
    assert.equal((await api('/api/hermes/profiles/default-ace/soul', { method: 'PUT', body: '{"text":"x"}' })).status, 403);
  } finally { await srv.stop(); await g.close(); }
});
