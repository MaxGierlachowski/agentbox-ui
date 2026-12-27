// What the owner reads about Paseo and its agents: the settings page's checks, account names, and when an open
// question of an agent becomes a notification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountLabel } from '../plugins/paseo/account-label.mjs';
import { plainCheck } from '../plugins/paseo/check-text.mjs';
import { fromSummary } from '../plugins/paseo/host/mcp-source.mjs';
import { PaseoSource } from '../plugins/paseo/host/source.mjs';

const MINUTE = 60_000;

function setup() {
  const items = new Map();
  const notes = [];
  const states = [];
  const api = {
    hermesHome: '/tmp', lang: () => 'de', log: { info() {}, warn() {} }, rootOf: (id) => id, knownSession: () => false, sessionTitle: () => 'Chat', isQuick: () => false,
    board: { attached: () => ({}), detached: () => null }, cards: { changed() {} }, sourcesChanged() {}, limitsChanged() {}, store: { toolRefs: () => [], toolResult: () => null },
    inbox: { get: (id) => items.get(id), has: (id) => items.has(id), add: (it) => (items.has(it.id) ? null : (items.set(it.id, it), it)), update() {}, resolve() {}, changed() {} },
    notify: (n) => notes.push(n),
    status: (...s) => states.push(s),
  };
  const source = new PaseoSource(api, {});
  const agent = (pendingPermissions) => {
    source.paseo.applyActive([fromSummary({ id: 'a1', title: 'Fix login', status: 'running', pendingPermissions, labels: {}, updatedAt: '2026-12-20T12:00:00Z', archivedAt: null })]);
    source.onAgent('a1');
  };
  return { source, agent, items, notes, states };
}
const ask = (requestId, name, description) => ({ requestId, kind: 'tool', name, description });

test('an account is named once when it is called like its agent', () => {
  assert.deepEqual(['Claude (Claude)', 'Claude (claude)', 'Claude (Work)', 'Claude'].map(accountLabel), ['Claude', 'Claude', 'Claude (Work)', 'Claude']);
});

test('checks: plain words, the findings apart, no error while Paseo starts', () => {
  const row = { id: 'bridge:x', name: 'bridge', state: 'error', detail: 'hermes-paseo-bridge: install failed', action: { id: 'retry' } };
  assert.deepEqual(plainCheck(row, { lang: 'de', starting: true, profile: 'default' }), { id: 'bridge:x', label: 'Ace: Rückmeldung der Coding Agents', state: 'pending', detail: 'Wird geprüft …', tech: row.detail, action: null });
  const later = plainCheck(row, { lang: 'de', starting: false, profile: 'work' });
  assert.deepEqual([later.label, later.state, later.detail, later.action], ['work: Rückmeldung der Coding Agents', 'error', 'Funktioniert noch nicht', { id: 'retry', label: 'Einrichten' }]);
});

test('status: "Verbindet …" for a minute, then that Paseo does not answer; a lost connection starts over', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: MINUTE });
  const { source, states } = setup();
  const last = () => states.at(-1).slice(0, 2);
  source.paseo.lastError = 'connect ECONNREFUSED';
  source.report();
  assert.deepEqual(states.at(-1), ['starting', 'Verbindet …', 'connect ECONNREFUSED']);
  t.mock.timers.tick(MINUTE);
  source.report();
  assert.deepEqual(last(), ['error', 'Paseo antwortet nicht. Agentbox versucht es weiter.']);
  source.paseo.connected = true;
  source.report();
  assert.deepEqual(last(), ['ok', 'Verbunden']);
  source.paseo.connected = false;
  source.report();
  assert.deepEqual(last(), ['starting', 'Verbindet …']);
});

test('a question of an agent: in the inbox at once, a notification with its content only when Ace has not answered in a minute', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { agent, items, notes } = setup();
  agent([ask('p1', 'Bash', 'npm test'), ask('p2', 'Bash', 'git push')]);
  assert.equal(items.size, 2);
  t.mock.timers.tick(MINUTE / 2);
  agent([ask('p2', 'Bash', 'git push')]);
  assert.equal(notes.length, 0);
  t.mock.timers.tick(MINUTE / 2);
  assert.deepEqual(notes.map((n) => [n.title, n.body, n.tag]), [['Fix login', 'Bash: git push', 'perm:p2']]);
});

test('a private connection: only the owner can allow it, so they hear at once', () => {
  const { agent, notes } = setup();
  agent([ask('p1', 'mcp__claude_ai_Google_Drive__search_files')]);
  assert.deepEqual(notes.map((n) => n.body), ['Darf ich Google Drive aus deinem Claude Konto benutzen? (search_files)']);
});
