// Rights (ADR 0053): every route and every live event of the server is in the tables of src/access.mjs, and the rules
// about cards. A new route or event without an entry fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EVENTS, OPEN_ROUTES, ROUTES, isCommand, routeOf, verdict } from '../src/access.mjs';
import { FIXED_ROLES, RIGHTS } from '../../shared/rights.ts';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** The paths a route's expression stands for, with a value for every placeholder. */
function samples(re) {
  let todo = [re.replaceAll('\\/', '/').replace(/^\^/, '').replace(/\$$/, '')
    .replace(/\((?!\?)\[[^\]]+\][+*]?(\{[\d,]+\})?(\[[^\]]+\](\{[\d,]+\})?)?\)/g, 'x').replace(/\[[^\]]+\]([+*]|\{[\d,]+\})/g, 'x')];
  for (;;) {
    const i = todo.findIndex((s) => s.includes('('));
    if (i < 0) return todo;
    const [s] = todo.splice(i, 1);
    const m = s.match(/\((\?:)?([^()]*)\)(\?)?/);
    const options = [...m[2].split('|'), ...(m[3] ? [''] : [])];
    todo = [...todo, ...options.map((o) => s.replace(m[0], () => o))];
  }
}

/** Every path the source compares a request with, and the methods named on the same line. */
function routesIn(source) {
  const out = [];
  for (const line of source.split('\n')) {
    const paths = [
      ...[...line.matchAll(/\b(?:p|path) === '(\/api\/[^']*)'/g)].map((m) => m[1]),
      ...[...line.matchAll(/\bre\(`(.+?)`\)/g)].flatMap((m) => samples(`/api/library${m[1].replaceAll('${NAME}', 'x')}`)), // src/library/routes.mjs
      ...[...line.matchAll(/(?:\.match\(|: )\/(\^\\\/api\\\/.*?\$)\/i?/g)].flatMap((m) => samples(m[1])),
    ];
    const methods = [...line.matchAll(/\b(?:req\.method|method|M) === '([A-Z]+)'/g)].map((m) => m[1]).filter((m) => METHODS.includes(m));
    for (const path of paths) out.push({ path, methods, line: line.trim() });
  }
  return out;
}

test('every route of the server has an entry, so nothing is reachable without a decision about it', () => {
  const found = ['server.mjs', 'src/library/routes.mjs', 'src/plugins/core.mjs', 'src/plugins/host.mjs', 'src/boxes/routes.mjs'].flatMap((f) => routesIn(read(f)));
  assert.ok(found.length > 150, `only ${found.length} routes found: does this test still read the source right?`);
  const open = ({ path }) => OPEN_ROUTES.some(([, of]) => new RegExp(`^${of.replaceAll(':x', '[^/]+')}$`).test(path));
  const missing = found.filter((r) => !open(r) && (r.methods.length === 1 ? !routeOf(r.methods[0], r.path) : !METHODS.some((m) => routeOf(m, r.path))));
  assert.deepEqual(missing.map((r) => `${r.methods} ${r.path}   ${r.line}`), []);
});

test('no entry is there twice, or names a right that does not exist', () => {
  const keys = ROUTES.map(([method, path]) => `${method} ${path.replace(/:\w+/g, ':')}`);
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), []);
  for (const [method, path, access] of ROUTES) {
    const rights = typeof access === 'string' ? [access] : Object.values(access).flat();
    for (const r of rights) assert.ok(['everyone', 'owner', 'nobody'].includes(r) || RIGHTS.includes(r), `${method} ${path}: ${r}`);
  }
});

test('every live event is in the table', () => {
  const sources = ['server.mjs', 'src/plugins/core.mjs', 'src/plugins/host.mjs', 'src/plugins/api.mjs'].map(read).join('\n');
  const events = [...new Set([...sources.matchAll(/broadcast\('([a-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(events.length > 15);
  assert.deepEqual(events.filter((e) => !EVENTS[e]), []);
});

// ---------- cards ----------
const person = (role, more = {}) => ({ id: role, name: role, role, rights: [...FIXED_ROLES[role]], projects: null, ...more });
const ask = (who, method, path, place) => verdict(who, routeOf(method, path), () => place);

test('own cards, other cards and cards of other projects', () => {
  const member = person('member');
  const mine = { project: 'a', createdBy: 'member' };
  const given = { project: 'a', createdBy: 'owner', assignee: 'member' };
  const other = { project: 'a', createdBy: 'owner', assignee: 'owner' };
  for (const path of ['column', 'interrupt']) {
    assert.equal(ask(member, 'POST', `/api/sessions/s/${path}`, mine), 'ok');
    assert.equal(ask(member, 'POST', `/api/sessions/s/${path}`, given), 'ok');
    assert.equal(ask(member, 'POST', `/api/sessions/s/${path}`, other), 'missing');
    assert.equal(ask(person('admin'), 'POST', `/api/sessions/s/${path}`, other), 'ok');
    assert.equal(ask(person('viewer'), 'POST', `/api/sessions/s/${path}`, { project: 'a', createdBy: 'viewer' }), 'missing');
  }
  assert.equal(ask(member, 'POST', '/api/sessions/s/respond', other), 'missing');
  assert.equal(ask(member, 'POST', '/api/sessions/s/respond', given), 'ok');
  assert.equal(ask(member, 'POST', '/api/sessions/s/messages', other), 'ok', 'everybody may write in every chat they see');

  const limited = person('admin', { projects: ['b'] });
  for (const [method, path] of [['GET', '/api/sessions/s/messages'], ['POST', '/api/sessions/s/column'], ['POST', '/api/agents/x/permissions/1'], ['GET', '/api/media/x/1.png']]) {
    assert.equal(ask(limited, method, path, other), 'hidden', path);
  }
  assert.equal(ask(limited, 'GET', '/api/sessions/s/messages', null), 'hidden', 'Ace\'s own sessions are for people who see everything');
  assert.equal(ask(limited, 'GET', '/api/agents', null), 'missing');
  assert.equal(ask(member, 'GET', '/api/something-new', null), 'hidden');
});

test('what is a command', () => {
  for (const text of ['/model', ' /reload-mcp now', '/yolo\nand more', '/Skill', '/3d-design', '/übersetzen']) assert.ok(isCommand(text), text);
  for (const text of ['/home/me/x is broken', 'use /model', '/ 2', '', null]) assert.ok(!isCommand(text), String(text));
});

test('speech follows the visibility of the reply and dictation requires a writer', () => {
  const reader = person('viewer', { projects: ['reports'] });
  const reply = '/api/sessions/report/speech';
  assert.equal(ask(reader, 'GET', '/api/speech'), 'ok');
  assert.equal(ask(reader, 'POST', reply, { project: 'reports' }), 'ok');
  assert.equal(ask(reader, 'POST', reply, { project: 'other' }), 'hidden');
  assert.equal(ask(reader, 'GET', '/api/transcribe'), 'missing');
  assert.equal(ask(person('member'), 'GET', '/api/transcribe'), 'ok');
});
