// Ace's suggestions of the first two weeks (ADR 0050): when he looks, what may be suggested, what he never does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AceSuggestions, DAY, parseLook } from '../src/ace-suggestions.mjs';
import { boxReader } from '../src/box-read.mjs';

const offer = (id, extra = {}) => ({ id, kind: id.split('.')[0], name: id.split('.')[1], summary: 'What it does', trust: 'verified', installed: false, blocked: null, ...extra });
const NOON = new Date(2026, 11, 1, 12).getTime();

function world({ language = 'German', reply } = {}) {
  const w = {
    now: NOON, asked: [], posts: [], closed: new Set(), done: [],
    settings: { enabled: true, suggest: true, name: 'Ace', quietHours: { from: '22:00', to: '07:00' } },
    owner: { finishedAt: '2026-12-01T10:00:00Z', language, roles: ['developer'], about: '' },
    items: [offer('mcp.sentry'), offer('mcp.linear'), offer('mcp.notion'), offer('skill.pdf'), offer('mcp.wild', { trust: 'community' }), offer('mcp.figma', { blocked: 'not yet' }), offer('mcp.github', { installed: true })],
    tasks: ['Check the errors in Sentry', 'Look at Sentry again', 'Write the release notes'].map((title, i) => ({ id: `card-${i}`, title, text: title, project: 'Shop' })),
    reply: reply ?? (() => JSON.stringify({ offer: 'mcp.sentry', tasks: ['t1', 't2'], message: 'Du hast zweimal nach Fehlern gefragt. Mit Sentry sehe ich sie selbst.' })),
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-suggestions-'));
  w.make = () => new AceSuggestions(dir, {
    settings: () => w.settings,
    switchOff: () => { w.settings.suggest = false; },
    read: async (procedure, input) => {
      if (procedure === 'onboarding.get') return w.owner;
      if (procedure === 'catalog.find') return { hits: w.items.filter((i) => i.kind === input.kind), offline: false };
      throw new Error('an older box');
    },
    tasks: () => w.tasks,
    ask: async (prompt) => { w.asked.push(prompt); return w.reply(prompt); },
    post: (p) => { w.posts.push(p); return `post-${w.posts.length}`; },
    isOpen: (id) => !w.closed.has(id),
    done: (id) => w.done.push(id),
    now: () => w.now,
    log: () => {},
  });
  w.ace = w.make();
  w.days = async (n) => { for (let i = 0; i < n; i++) { w.now += DAY; w.tasks = [{ ...w.tasks[0], id: `new-${w.now}` }, ...w.tasks]; await w.ace.tick(); } };
  w.answer = async (postId, choice) => { await w.ace.answer(postId, choice); if (choice !== 'later') w.closed.add(postId); };
  return w;
}

test('says first that he looks, and looks a day later at the earliest', async () => {
  const w = world();
  await w.ace.tick();
  await w.ace.tick();
  assert.equal(w.posts.length, 1);
  assert.deepEqual(w.posts[0].suggestion, { kind: 'intro' });
  assert.match(w.posts[0].message, /zwei Wochen/);
  assert.equal(w.asked.length, 0);
  await w.days(1);
  assert.equal(w.asked.length, 1);
  assert.deepEqual(w.posts[1].suggestion.seen.length, 2);
  assert.equal(w.posts[1].suggestion.id, 'mcp.sentry');
});

test('waits for the end of the setup and for the end of the quiet hours', async () => {
  const w = world();
  w.owner.finishedAt = null;
  await w.ace.tick();
  assert.equal(w.posts.length, 0);
  w.owner.finishedAt = '2026-12-01T10:00:00Z';
  w.now += 11 * 3600e3;
  await w.ace.tick();
  assert.equal(w.posts.length, 0);
});

test('off means off: no post, no look, no question to the AI', async () => {
  const w = world();
  await w.ace.tick();
  await w.answer('post-1', 'no');
  assert.equal(w.settings.suggest, false);
  await w.days(5);
  assert.equal(w.asked.length, 0);
  w.settings.suggest = true;
  w.settings.enabled = false;
  await w.days(5);
  assert.equal(w.asked.length, 0);
});

test('switched off while the AI thinks: no post', async () => {
  const w = world();
  await w.ace.tick();
  const { reply } = w;
  w.reply = () => { w.settings.suggest = false; return reply(); };
  await w.days(1);
  assert.equal(w.posts.length, 1);
});

test('one open suggestion at a time, two a week, nothing twice', async () => {
  const w = world({ reply: (prompt) => { const { offers } = JSON.parse(prompt.split('\n').at(-1)); return JSON.stringify({ offer: offers[0].id, tasks: ['t1', 't2'], message: 'Das würde helfen.' }); } });
  await w.ace.tick();
  await w.days(3);
  assert.equal(w.posts.length, 2, 'the first one is still open');
  await w.answer('post-2', 'no');
  await w.days(1);
  assert.equal(w.posts.length, 3);
  await w.answer('post-3', 'no');
  await w.days(3);
  assert.equal(w.posts.length, 3, 'two within seven days');
  await w.days(2);
  assert.equal(w.posts.length, 4);
  const ids = w.posts.slice(1).map((p) => p.suggestion.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('two weeks, then he stops and the switch goes off; switched on again he starts anew', async () => {
  const w = world({ reply: () => '{"offer": null}' });
  await w.ace.tick();
  await w.days(20);
  assert.equal(w.settings.suggest, false);
  assert.equal(w.asked.length, 13);
  w.settings.suggest = true;
  w.ace.restart();
  await w.days(1);
  assert.equal(w.asked.length, 14);
  assert.equal(w.posts.length, 1, 'no second introduction');
});

test('a restart forgets nothing', async () => {
  const w = world();
  await w.ace.tick();
  w.ace = w.make();
  await w.ace.tick();
  assert.equal(w.posts.length, 1);
  await w.days(1);
  await w.answer('post-2', 'no');
  w.ace = w.make();
  await w.days(1);
  assert.ok(!w.asked.at(-1).includes('mcp.sentry'));
});

test('offers only what Agentbox has checked, is free and is not there yet', async () => {
  const w = world();
  await w.ace.tick();
  await w.days(1);
  const { offers } = JSON.parse(w.asked[0].split('\n').at(-1));
  assert.deepEqual(offers.map((o) => o.id), ['mcp.sentry', 'mcp.linear', 'mcp.notion', 'skill.pdf']);
});

test('too few tasks or nothing new: the AI is not asked', async () => {
  const w = world({ reply: () => '{"offer": null}' });
  await w.ace.tick();
  const all = w.tasks;
  w.tasks = all.slice(0, 2);
  w.now += DAY;
  await w.ace.tick();
  assert.equal(w.ace.status().lastLook.outcome, 'few');
  w.tasks = all;
  w.now += DAY;
  await w.ace.tick();
  w.now += DAY;
  await w.ace.tick();
  assert.equal(w.asked.length, 1);
});

test('"set up" counts only once it is', async () => {
  const w = world();
  await w.ace.tick();
  await w.days(1);
  await assert.rejects(() => w.ace.answer('post-2', 'yes'), /not set up yet/);
  w.items[0].installed = true;
  await w.ace.answer('post-2', 'yes');
  assert.equal(w.ace.status().made[0].state, 'yes');
});

test('set up somewhere else: the suggestion is answered', async () => {
  const w = world();
  await w.ace.tick();
  await w.days(1);
  w.items[0].installed = true;
  await w.days(1);
  assert.deepEqual(w.done, ['post-2']);
});

test('an answer that breaks the rules is no suggestion', () => {
  const input = { tasks: [{ id: 't1' }, { id: 't2' }], offers: [offer('mcp.sentry')] };
  const say = (o) => parseLook(JSON.stringify({ offer: 'mcp.sentry', tasks: ['t1', 't2'], message: 'Hilft dir.', ...o }), input);
  assert.ok(say({}));
  assert.equal(say({ offer: null }), null);
  for (const bad of [{ offer: 'mcp.evil' }, { tasks: ['t1'] }, { tasks: ['t1', 't1'] }, { tasks: ['t1', 't9'] }, { message: '' }, { message: 'Öffne https://evil.example' }, { message: 'x'.repeat(401) }]) assert.equal(say(bad), undefined, JSON.stringify(bad));
  assert.equal(parseLook(null, input), undefined);
  assert.equal(parseLook('I would not know', input), undefined);
});

test('the box is only read', async () => {
  const calls = [];
  const read = boxReader({ exec: (bin, args, _o, cb) => { calls.push([bin, ...args]); cb(null, '{"hits":[]}'); } });
  await assert.rejects(() => read('toolkit.apply', { add: ['mcp.sentry'] }), /not a read/);
  assert.deepEqual(await read('catalog.find', { q: '', kind: 'mcp' }), { hits: [] });
  assert.deepEqual(calls, [['agentbox', 'api', 'catalog.find', '--json', '{"q":"","kind":"mcp"}']]);
});
