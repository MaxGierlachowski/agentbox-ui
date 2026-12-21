// 0.17.0: the system bot was called Mat; its profile, bundled skill, SOUL and default name move to Ace once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hermesProfileRename, migrateFromMat } from '../src/system-bot-profile.mjs';
import { normalize } from '../src/settings.mjs';

const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

function matProfile() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-'));
  const old = path.join(root, 'default-mat');
  const home = path.join(root, 'default-ace');
  write(path.join(old, 'config.yaml'), 'skills:\n  disabled:\n    - mat-basics\n    - other\n');
  write(path.join(old, 'SOUL.md'), 'You are Mat, the system bot. Material stays.\n');
  write(path.join(old, 'memories', 'MEMORY.md'), 'kept');
  write(path.join(old, 'skills', 'mat-basics', 'SKILL.md'), 'old');
  write(path.join(old, 'agentbox-ui-bot.json'), JSON.stringify({ patchedByMat: ['a'] }));
  return { root, old, home };
}

function assertMoved({ old, home }) {
  assert.ok(!fs.existsSync(old));
  assert.equal(fs.readFileSync(path.join(home, 'memories', 'MEMORY.md'), 'utf8'), 'kept');
  assert.ok(!fs.existsSync(path.join(home, 'skills', 'mat-basics')));
  assert.equal(fs.readFileSync(path.join(home, 'SOUL.md'), 'utf8'), 'You are Ace, the system bot. Material stays.\n');
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'), /mat-basics/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'agentbox-ui-bot.json'), 'utf8')), { patchedByAce: ['a'] });
}

test('the -mat profile moves to -ace with its memory, without mat-basics', async () => {
  const p = matProfile();
  try {
    assert.equal(await migrateFromMat(p.old, p.home), true);
    assertMoved(p);
    assert.equal(await migrateFromMat(p.old, p.home), false, 'only once');
  } finally { fs.rmSync(p.root, { recursive: true, force: true }); }
});

test('with the hermes CLI the move is Hermes\' own profile rename (session routing and the old name follow)', async () => {
  const p = matProfile();
  const calls = [];
  // Stands in for `hermes profile rename`: it moves the directory itself.
  const rename = async (from, to) => { calls.push([from, to]); fs.renameSync(path.join(p.root, from), path.join(p.root, to)); };
  try {
    assert.equal(await migrateFromMat(p.old, p.home, { rename }), true);
    assert.deepEqual(calls, [['default-mat', 'default-ace']]);
    assertMoved(p);
    assert.equal(await migrateFromMat(p.old, p.home, { rename }), false, 'only once');
    assert.equal(calls.length, 1);
  } finally { fs.rmSync(p.root, { recursive: true, force: true }); }
});

test('a failed CLI rename still moves the profile and says how to finish the move in Hermes', async () => {
  const p = matProfile();
  const warnings = [];
  const rename = async () => { throw new Error('a running gateway still owns this profile'); };
  try {
    assert.equal(await migrateFromMat(p.old, p.home, { rename, warn: (m) => warnings.push(m) }), true);
    assertMoved(p);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /a running gateway still owns this profile/);
    assert.match(warnings[0], /hermes profile migrate-identity default-mat default-ace/);
  } finally { fs.rmSync(p.root, { recursive: true, force: true }); }
});

test('a CLI rename that moved the directory before it failed is not moved a second time', async () => {
  const p = matProfile();
  const warnings = [];
  const rename = async (from, to) => { fs.renameSync(path.join(p.root, from), path.join(p.root, to)); throw new Error('identity step failed'); };
  try {
    assert.equal(await migrateFromMat(p.old, p.home, { rename, warn: (m) => warnings.push(m) }), true);
    assertMoved(p);
    assert.match(warnings[0], /identity step failed/);
  } finally { fs.rmSync(p.root, { recursive: true, force: true }); }
});

test('hermesProfileRename runs `hermes profile rename <old> <new>` against the Hermes root', async () => {
  const seen = [];
  const exec = (bin, args, opts, cb) => { seen.push({ bin, args, home: opts.env.HERMES_HOME, timeout: opts.timeout }); cb(null, 'ok', ''); };
  await hermesProfileRename({ bin: '/opt/hermes', root: '/h', exec })('default-mat', 'default-ace');
  assert.deepEqual(seen, [{ bin: '/opt/hermes', args: ['profile', 'rename', 'default-mat', 'default-ace'], home: '/h', timeout: seen[0].timeout }]);
  assert.ok(seen[0].timeout > 0);
  const failing = (bin, args, opts, cb) => cb(new Error('exit 1'), '', 'line one\nError: target exists\n');
  await assert.rejects(hermesProfileRename({ bin: '/opt/hermes', root: '/h', exec: failing })('a', 'b'), /target exists/);
  assert.equal(hermesProfileRename({ bin: '', root: '/h', exec }), null, 'no CLI: no rename function');
});

test('the old default name becomes Ace, a name of the user stays', () => {
  assert.equal(normalize({ systemBot: { name: 'Mat' } }).systemBot.name, 'Ace');
  assert.equal(normalize({ systemBot: { name: 'Jarvis' } }).systemBot.name, 'Jarvis');
});
