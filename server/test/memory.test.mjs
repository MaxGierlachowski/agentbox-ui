import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changeMemory, readMemory } from '../src/memory.mjs';

const texts = (home, list) => readMemory(home)[list].entries.map((e) => e.text);

test('memory: add, change and remove entries in Hermes\' files', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
  assert.deepEqual(readMemory(home).user, { entries: [], used: 0, limit: 1375 });
  changeMemory(home, { list: 'user', text: 'Lives in Vienna' });
  changeMemory(home, { list: 'user', text: 'Likes\n§\nshort answers' });
  assert.equal(fs.readFileSync(path.join(home, 'memories', 'USER.md'), 'utf8'), 'Lives in Vienna\n§\nLikes\nshort answers\n');
  const [first] = readMemory(home).user.entries;
  changeMemory(home, { list: 'user', id: first.id, text: 'Lives in Graz' });
  assert.deepEqual(texts(home, 'user'), ['Lives in Graz', 'Likes\nshort answers']);
  assert.throws(() => changeMemory(home, { list: 'user', id: first.id, text: '' }), { status: 409 });
  changeMemory(home, { list: 'user', id: readMemory(home).user.entries[0].id, text: '' });
  assert.deepEqual(texts(home, 'user'), ['Likes\nshort answers']);
  assert.deepEqual(texts(home, 'notes'), []);
});

test('memory: Hermes\' limit from the config, unknown lists refused', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
  fs.writeFileSync(path.join(home, 'config.yaml'), 'memory:\n  memory_char_limit: 10\n');
  assert.throws(() => changeMemory(home, { list: 'notes', text: 'longer than ten' }), { status: 413 });
  assert.throws(() => changeMemory(home, { list: '__proto__', text: 'x' }), { status: 400 });
  assert.throws(() => changeMemory(home, { list: 'notes', text: ' ' }), { status: 400 });
});

test('memory: a list over the limit can be shortened, the file mode stays, a read error is no empty list', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
  const file = path.join(home, 'memories', 'MEMORY.md');
  fs.writeFileSync(path.join(home, 'config.yaml'), 'memory:\n  memory_char_limit: 10\n');
  changeMemory(home, { list: 'notes', text: 'short' });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, 'a'.repeat(30));
  fs.chmodSync(file, 0o640);
  changeMemory(home, { list: 'notes', id: readMemory(home).notes.entries[0].id, text: 'a'.repeat(20) });
  assert.deepEqual(texts(home, 'notes'), ['a'.repeat(20)]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o640);

  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.throws(() => changeMemory(home, { list: 'notes', text: 'new' }), { code: 'EISDIR' });
});
