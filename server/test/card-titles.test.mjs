// A new card is a new conversation, whatever its title (Hermes answers a create with a known title with the old session,
// so a card is named only once it exists). Else the words of one person land in the card of another.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { mcpClient } from './helpers/mcp-client.mjs';
import { person, startTeam, until } from './helpers/team.mjs';

const max = person('max', 'owner');
const anna = person('anna', 'admin');
let box; let tools;

const create = async (who, title, text) => {
  const r = await box.api(who, 'POST', '/api/sessions', { title, text });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.session;
};
const written = (id) => box.gw.calls.filter((c) => c.method === 'prompt.submit' && c.params.session_id === id).map((c) => c.params.text);
/** The card got these words, and no others. */
const only = async (id, text) => { const all = await until(() => written(id).length && written(id), `"${text}"`); assert.equal(all.length, 1); assert.match(all[0], new RegExp(text)); };

before(async () => {
  box = await startTeam();
  const hermes = path.join(box.srv.home, 'hermes');
  const config = path.join(hermes, 'config.yaml');
  await until(() => fs.existsSync(config) && /agentbox-ui/.test(fs.readFileSync(config, 'utf8')), 'the tools to be registered');
  tools = await mcpClient(hermes);
});
after(async () => { await tools?.close(); await box?.stop(); });

test('two people, one title: two cards, each with its own words', async () => {
  const a = await create(max, 'Holiday', 'words of max');
  const b = await create(anna, 'Holiday', 'words of anna');
  assert.notEqual(a.id, b.id);
  assert.deepEqual([a.title, b.title], ['Holiday', 'Holiday (2)']);
  await only(a.id, 'words of max');
  await only(b.id, 'words of anna');
});

test('at the same time', async () => {
  const cards = await Promise.all([1, 2, 3, 4].map((n) => create(n % 2 ? max : anna, 'Rush', `words ${n}`)));
  assert.equal(new Set(cards.map((c) => c.id)).size, 4);
  assert.deepEqual(cards.map((c) => c.title).sort(), ['Rush', 'Rush (2)', 'Rush (3)', 'Rush (4)']);
  for (const [i, c] of cards.entries()) await only(c.id, `words ${i + 1}`);
});

test('the title "Bot Chat", which Hermes keeps for one chat of its own', async () => {
  const [a, b] = [await create(max, 'Bot Chat', 'words of max'), await create(anna, 'Bot Chat', 'words of anna')];
  assert.notEqual(a.id, b.id);
  await only(a.id, 'words of max');
  await only(b.id, 'words of anna');
  assert.deepEqual(box.gw.calls.filter((c) => c.method === 'session.create' && !c.params.hidden && c.params.title), [], 'no card is created with a title');
});

test('the old card is archived, or its id is the title', async () => {
  const old = await create(max, 'Taxes', 'old words');
  assert.equal((await box.api(max, 'PUT', `/api/sessions/${old.id}/archive`)).status, 200);
  const card = await create(anna, 'Taxes', 'new words');
  assert.equal(card.title, 'Taxes (2)');
  assert.notEqual((await create(anna, old.id, 'other words')).id, old.id);
  await only(card.id, 'new words');
  await only(old.id, 'old words');
});

test('a long title or one in several lines keeps what fits', async () => {
  const long = 'word '.repeat(40);
  const [a, b] = [await create(max, long, 'a'), await create(max, long, 'b')];
  assert.notEqual(a.id, b.id);
  assert.match(b.title, /^word word .* \(2\)$/);
  assert.ok(b.title.length <= 100);
  assert.equal((await create(max, 'First\nsecond', 'c')).title, 'First second');
});

test('cards that Ace starts from a chat', async () => {
  const mine = await create(max, 'Report', 'words of max');
  const said = await tools.call('card_create', { title: 'Report', prompt: 'words of ace' });
  assert.match(said, /Report \(2\)/);
  await until(() => box.gw.submitted().some((x) => JSON.stringify(x).includes('words of ace')), 'his words');
  await only(mine.id, 'words of max');
});
