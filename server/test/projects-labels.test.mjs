// Projects and labels (ADR 0038): src/projects.mjs against a projects.db in Hermes' layout, src/labels.mjs on a
// real Board, src/handoff.mjs with a fake `hermes` CLI, and the handoff note in the thread view.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import YAML from 'yaml';
import { Board } from '../src/board.mjs';
import { Labels, handoffText } from '../src/labels.mjs';
import { DEFAULT_PROJECT, Projects } from '../src/projects.mjs';
import { PLUGIN, ensureHandoff } from '../src/handoff.mjs';
import { parseUserMessage, previewOf } from '../src/user-markers.mjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hk-places-'));

/** A projects.db with Hermes' tables (the columns Agentbox UI reads) and a gateway that writes to it. */
function hermesProjects(home) {
  const db = new DatabaseSync(path.join(home, 'projects.db'));
  db.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT, name TEXT, color TEXT, primary_path TEXT, archived INTEGER DEFAULT 0, created_at REAL);
           CREATE TABLE project_folders (project_id TEXT, path TEXT, is_primary INTEGER, added_at REAL);`);
  let n = 0;
  const calls = [];
  const call = async (method, p) => {
    calls.push([method, p]);
    if (method === 'projects.create') {
      const id = `p${++n}`;
      db.prepare('INSERT INTO projects VALUES (?, ?, ?, NULL, ?, 0, ?)').run(id, p.name.toLowerCase(), p.name, p.primary_path, n);
      db.prepare('INSERT INTO project_folders VALUES (?, ?, 1, ?)').run(id, p.primary_path, n);
      return { project: { id, slug: p.name.toLowerCase() } };
    }
    if (method === 'projects.update') db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(p.name, p.id);
    if (method === 'projects.archive') db.prepare('UPDATE projects SET archived = 1 WHERE id = ?').run(p.id);
    return {};
  };
  return { call, calls };
}

test('projects: create in a folder, map sessions by cwd, filter, rename, archive', async () => {
  const home = tmpDir();
  const root = path.join(home, 'projects');
  const { call, calls } = hermesProjects(home);
  const projects = new Projects({ home, call, root });

  const bunny = await projects.create({ name: 'Bunny Zip' });
  assert.equal(bunny.folder, path.join(root, 'bunny-zip'));
  assert.ok(fs.existsSync(bunny.folder));
  assert.deepEqual(calls[0], ['projects.create', { name: 'Bunny Zip', folders: [bunny.folder], primary_path: bunny.folder }]);

  const inner = path.join(bunny.folder, 'web');
  const carrot = await projects.create({ name: 'Carrot', folder: inner });
  await assert.rejects(projects.create({ name: 'bunny zip' }), /exists/);
  await assert.rejects(projects.create({ name: 'X', folder: 'relative/dir' }), /absolute/);

  assert.equal(projects.forPath(path.join(inner, 'src')), carrot.id, 'the innermost folder wins');
  assert.equal(projects.forPath(bunny.folder), bunny.id);
  assert.equal(projects.forPath(os.homedir()), DEFAULT_PROJECT);
  assert.equal(projects.forPath(null), DEFAULT_PROJECT);
  assert.deepEqual(projects.filter(DEFAULT_PROJECT), { notIn: [bunny.folder, inner] });
  assert.deepEqual(projects.filter('gone'), { in: [] });
  assert.equal(projects.cwdFor(DEFAULT_PROJECT), null);
  assert.equal(projects.cwdFor(bunny.id), bunny.folder);
  assert.throws(() => projects.cwdFor('gone'), (e) => e.status === 404);

  assert.equal((await projects.rename(bunny.id, 'Bunny')).name, 'Bunny');
  await projects.archive(carrot.id);
  assert.deepEqual(projects.list().map((p) => p.id), [bunny.id]);
  assert.equal(projects.forPath(inner), bunny.id, 'an archived project hands its chats back');
});

test('projects: a Hermes without projects has only default and says so on a write', async () => {
  const home = tmpDir();
  const err = Object.assign(new Error('Method not found'), { code: -32601 });
  const projects = new Projects({ home, call: async () => { throw err; }, root: path.join(home, 'p') });
  assert.deepEqual(projects.list(), []);
  assert.equal(projects.forPath('/anywhere'), DEFAULT_PROJECT);
  await assert.rejects(projects.create({ name: 'A' }), (e) => e.status === 501);
});

test('labels: one per card, per project, validated; the handoff note once per label and bot', () => {
  const board = new Board(tmpDir());
  const labels = new Labels(board);
  const fe = labels.create({ project: 'p1', name: 'Frontend', color: 'blue', profile: 'frontend' });
  const docs = labels.create({ project: 'p1', name: 'Docs' });
  labels.create({ project: 'p2', name: 'Frontend' });

  assert.throws(() => labels.create({ project: 'p1', name: 'frontend' }), /exists/);
  assert.throws(() => labels.create({ project: 'p1', name: 'X', color: 'neon' }), /color/);
  assert.throws(() => labels.create({ project: 'p1', name: 'Y', profile: '../etc' }), /profile/);
  assert.deepEqual(labels.list('p1').map((l) => l.name), ['Frontend', 'Docs']);

  labels.setCard('s1', fe.id, 'p1');
  assert.throws(() => labels.setCard('s1', fe.id, 'p2'), /another project/);
  assert.equal(labels.forCard('s1').id, fe.id);

  const note = labels.handoffNote('s1');
  assert.equal(note.text, handoffText(fe));
  assert.match(note.text, /delegate_task and set profile to "frontend"/);
  labels.markSent('s1', note.key);
  assert.equal(labels.handoffNote('s1'), null, 'told once');
  labels.update(fe.id, { profile: 'web' });
  assert.match(labels.handoffNote('s1').text, /profile "web"/, 'told again when the bot changes');

  labels.setCard('s2', docs.id, 'p1');
  assert.equal(labels.handoffNote('s2'), null, 'a label without a bot hands nothing over');
  assert.deepEqual(labels.profiles(), [{ name: 'web', labels: ['Frontend'] }]);

  labels.setCard('draft:1', fe.id, 'p1');
  labels.move('draft:1', 's3');
  assert.equal(labels.forCard('s3').id, fe.id);
  assert.deepEqual(labels.remove(fe.id).sort(), ['s1', 's3']);
  assert.equal(labels.forCard('s1'), null);

  labels.prune((id) => id !== 's2');
  assert.equal(labels.forCard('s2'), null);
  assert.deepEqual(new Labels(new Board(board.dir)).list().map((l) => l.name), ['Docs', 'Frontend'], 'kept in board.json');
});

test('handoff: off without bot labels; then plugin placed, enabled through the CLI (with retry), config wired', async () => {
  const home = tmpDir();
  const src = tmpDir();
  fs.writeFileSync(path.join(src, 'plugin.yaml'), 'name: agentbox-labels\n');
  fs.writeFileSync(path.join(src, '__init__.py'), '# plugin\n');
  fs.writeFileSync(path.join(home, 'config.yaml'), '# mine\nmodel: x\n');
  let tries = 0;
  const run = async (args) => {
    assert.deepEqual(args, ['plugins', 'enable', PLUGIN]);
    if (++tries === 1) throw new Error('plugin configuration changed while preparing publication; retry');
    fs.appendFileSync(path.join(home, 'config.yaml'), `plugins:\n  enabled: [${PLUGIN}]\n`);
    return '';
  };

  assert.deepEqual(await ensureHandoff({ home, profiles: [], run, src }), { status: 'off', changed: false });
  const profiles = [{ name: 'frontend', labels: ['Frontend'] }];
  assert.deepEqual(await ensureHandoff({ home, profiles, run, src, retryMs: 1 }), { status: 'ok', changed: true });
  assert.equal(tries, 2);
  assert.ok(fs.existsSync(path.join(home, 'plugins', PLUGIN, '__init__.py')));
  const text = fs.readFileSync(path.join(home, 'config.yaml'), 'utf8');
  assert.match(text, /^# mine/, 'comments stay');
  const cfg = YAML.parse(text);
  assert.equal(cfg.delegation.backend, PLUGIN);
  assert.deepEqual(cfg.delegation.backends[PLUGIN].profiles, profiles);
  assert.deepEqual(await ensureHandoff({ home, profiles, run, src }), { status: 'ok', changed: false }, 'idempotent');

  const other = tmpDir();
  fs.writeFileSync(path.join(other, 'config.yaml'), `plugins:\n  enabled: [${PLUGIN}]\ndelegation:\n  backend: mine\n`);
  const r = await ensureHandoff({ home: other, profiles, run, src });
  assert.equal(r.status, 'other-backend');
  assert.equal(YAML.parse(fs.readFileSync(path.join(other, 'config.yaml'), 'utf8')).delegation.backend, 'mine', 'left alone');
});

test('the handoff note shows as one meta line, not in the text or the preview', () => {
  const content = `${handoffText({ name: 'Frontend', profile: 'frontend' })}Bau den Login`;
  const m = parseUserMessage(content);
  assert.equal(m.text, 'Bau den Login');
  assert.ok(m.meta.some((x) => x.kind === 'label' && x.text === 'Frontend'));
  assert.equal(previewOf(content).text, 'Bau den Login');
});
