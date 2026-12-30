// The people of a box and whose the cards are (ADR 0053): src/people.mjs, src/card-people.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { People } from '../src/people.mjs';
import { CardPeople } from '../src/card-people.mjs';
import { FIXED_ROLES } from '../../shared/rights.ts';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
const actor = (id, role, projects = null) => ({ id, name: id, color: 'blue', role, rights: [...FIXED_ROLES[role]], projects, device: null });
function team() {
  let now = 100;
  const people = new People(dir(), { now: () => now });
  const [olga, adam, mia, tom, vic] = [['olga', 'owner'], ['adam', 'admin'], ['mia', 'member'], ['tom', 'member'], ['vic', 'viewer']].map(([id, role]) => people.seen(actor(id, role)));
  return { people, olga, adam, mia, tom, vic, at: (t) => { now = t; } };
}

test('who hears about a card: the person in charge, else whoever can take care of it', () => {
  const { people, olga, adam, mia, tom, vic } = team();
  const hear = (item, place) => [olga, adam, mia, tom, vic].filter((p) => people.concerns(p, item, place)).map((p) => p.id);
  const card = { project: 'default', createdBy: 'mia', assignee: 'mia' };
  assert.deepEqual(hear({ kind: 'result' }, card), ['olga', 'mia'], 'the owner hears about everything until they choose otherwise');
  people.setNotify(olga, 'mine');
  assert.deepEqual(hear({ kind: 'result' }, card), ['mia']);
  assert.deepEqual(hear({ kind: 'approval' }, card), ['mia']);
  // The viewer cannot answer, so the question goes to those who can.
  assert.deepEqual(hear({ kind: 'approval' }, { project: 'default', createdBy: 'tom', assignee: 'vic' }), ['olga', 'adam', 'tom']);
  assert.deepEqual(hear({ kind: 'result' }, { project: 'default' }), ['olga', 'adam'], 'an old card without people');
  people.setNotify(vic, 'all');
  assert.deepEqual(hear({ kind: 'result' }, card), ['mia', 'vic']);
  assert.deepEqual(hear({ kind: 'approval' }, card), ['mia'], 'never an approval to somebody who may not answer');
  assert.deepEqual(hear({ kind: 'automation', people: ['tom', 'nobody'] }, null), ['tom']);
  assert.deepEqual(hear({ kind: 'automation', people: [] }, null), []);
  assert.deepEqual(hear({ kind: 'automation' }, null), ['olga', 'adam']);
  assert.deepEqual(hear({ kind: 'automation', right: 'usage.view' }, null), ['olga', 'adam']);
});

test('somebody limited to projects hears nothing of the others', () => {
  const { people } = team();
  const lea = people.seen(actor('lea', 'admin', ['web']));
  people.setNotify(lea, 'all');
  assert.equal(people.concerns(lea, { kind: 'result' }, { project: 'web' }), true);
  assert.equal(people.concerns(lea, { kind: 'result' }, { project: 'default', assignee: 'lea' }), false);
  assert.equal(people.concerns(lea, { kind: 'automation' }, null), false);
});

test('gone or with rights nobody knows yet: not active, and what was theirs goes to the others', () => {
  const { people, olga, adam, mia } = team();
  people.setNotify(olga, 'mine');
  people.changed({ id: 'mia', gone: true });
  assert.equal(people.active('mia'), null);
  assert.equal(people.get('mia').name, 'mia', 'the name stays for the history');
  assert.equal(people.concerns(adam, { kind: 'result' }, { project: 'default', assignee: 'mia' }), true);
  people.changed({ id: 'adam', gone: false });
  assert.equal(people.active('adam'), null);
  people.changed({ id: 'adam', gone: false, actor: actor('adam', 'viewer') });
  assert.equal(people.active('adam').role, 'viewer');
  people.seen(mia); // back in the team
  assert.equal(people.active('mia')?.id, 'mia');
});

test('read is per person; what was there before somebody came is not new to them', () => {
  const { people, olga, mia, tom, at } = team();
  const item = { id: 'a', at: 200 };
  assert.deepEqual(people.markRead(mia, [item]), ['a']);
  assert.deepEqual(people.markRead(mia, [item]), []);
  assert.equal(people.isRead(mia, item), true);
  assert.equal(people.isRead(tom, item), false);
  people.unread('a');
  assert.equal(people.isRead(mia, item), false);
  at(300);
  assert.equal(people.isRead(people.seen(actor('new', 'member')), item), true);
  assert.equal(people.isRead(olga, { id: 'old', at: 1 }), false);
});

test('a card: created, given away, moved from its draft; history and writers survive a restart', async () => {
  const d = dir();
  const cards = new CardPeople(d, { now: () => 7 });
  const mia = { kind: 'person', id: 'mia', name: 'Mia' };
  cards.created('draft:1', mia);
  assert.deepEqual(cards.of('draft:1'), { createdBy: 'mia', assignee: 'mia' });
  cards.move('draft:1', 's1');
  assert.deepEqual(cards.of('draft:1'), {});
  cards.assign('s1', 'tom', mia);
  cards.assign('old', 'tom', mia);
  assert.deepEqual(cards.of('old'), { createdBy: null, assignee: 'tom' });
  cards.created('auto', { kind: 'ace', id: null, name: 'Ace' });
  assert.deepEqual(cards.of('auto'), {}, 'nobody is in charge of what Ace creates');
  cards.wrote('s1', 3, 'mia');
  cards.wrote('s1', 12, 'tom');
  cards.wrote('s1', 12, 'mia');
  await new Promise((r) => setTimeout(r, 400));
  const again = new CardPeople(d);
  assert.deepEqual(again.of('s1'), { createdBy: 'mia', assignee: 'tom' });
  assert.deepEqual(again.history('s1'), [{ at: 7, by: mia, action: 'created', target: null }, { at: 7, by: mia, action: 'assigned', target: 'tom' }]);
  assert.equal(again.writerOf('s1', 12), 'tom');
  assert.equal(again.lastWriter('s1'), 'tom');
  assert.deepEqual(again.writers('s1'), ['mia', 'tom']);
});
