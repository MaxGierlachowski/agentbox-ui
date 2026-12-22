// 0.17.0: the system bot was called Mat; its profile, bundled skill, SOUL and default name move to Ace once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrateFromMat } from '../src/system-bot-profile.mjs';
import { normalize } from '../src/settings.mjs';

const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

test('the -mat profile moves to -ace with its memory, without mat-basics', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-'));
  const old = path.join(root, 'default-mat');
  const home = path.join(root, 'default-ace');
  write(path.join(old, 'config.yaml'), 'skills:\n  disabled:\n    - mat-basics\n    - other\n');
  write(path.join(old, 'SOUL.md'), 'You are Mat, the system bot. Material stays.\n');
  write(path.join(old, 'memories', 'MEMORY.md'), 'kept');
  write(path.join(old, 'skills', 'mat-basics', 'SKILL.md'), 'old');
  write(path.join(old, 'agentbox-ui-bot.json'), JSON.stringify({ patchedByMat: ['a'] }));

  assert.equal(migrateFromMat(old, home), true);
  assert.ok(!fs.existsSync(old));
  assert.equal(fs.readFileSync(path.join(home, 'memories', 'MEMORY.md'), 'utf8'), 'kept');
  assert.ok(!fs.existsSync(path.join(home, 'skills', 'mat-basics')));
  assert.equal(fs.readFileSync(path.join(home, 'SOUL.md'), 'utf8'), 'You are Ace, the system bot. Material stays.\n');
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'), /mat-basics/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'agentbox-ui-bot.json'), 'utf8')), { patchedByAce: ['a'] });
  assert.equal(migrateFromMat(old, home), false, 'only once');
});

test('the old default name becomes Ace, a name of the user stays', () => {
  assert.equal(normalize({ systemBot: { name: 'Mat' } }).systemBot.name, 'Ace');
  assert.equal(normalize({ systemBot: { name: 'Jarvis' } }).systemBot.name, 'Jarvis');
});

test('Hermes renames the profile when it can; the backend only moves it when Hermes could not', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-'));
  const old = path.join(root, 'default-mat');
  const home = path.join(root, 'default-ace');
  write(path.join(old, 'config.yaml'), 'model: m\n');
  const asked = [];
  assert.equal(migrateFromMat(old, home, { rename: (from, to) => { asked.push([from, to]); fs.renameSync(path.join(root, from), path.join(root, to)); } }), true);
  assert.deepEqual(asked, [['default-mat', 'default-ace']]);
  assert.ok(fs.existsSync(path.join(home, 'config.yaml')));

  const old2 = path.join(root, 'work-mat');
  write(path.join(old2, 'config.yaml'), 'model: m\n');
  const warnings = [];
  assert.equal(migrateFromMat(old2, path.join(root, 'work-ace'), { rename: () => { throw new Error('unknown command'); }, warn: (m) => warnings.push(m) }), true);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /unknown command.*hermes profile migrate-identity work-mat work-ace/);
  assert.ok(fs.existsSync(path.join(root, 'work-ace', 'config.yaml')));
});
