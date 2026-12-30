// Settings → Usage, "Abo-Limits": Hermes' model.options usage, Paseo's accounts, one subscription shown once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanReason, hermesSubscriptions, mergeSubscriptions, publicView, reasonCode, sourceSubscriptions, SubscriptionLimits, windowOf } from '../src/subscriptions.mjs';
import { Accounts, ownerFingerprint, readOwner, subscriptionsFromList } from '../plugins/paseo/host/accounts.mjs';
import { HermesPool } from '../src/hermes-pool.mjs';

const RESET = '2030-01-04T16:00:00+00:00';
const RESET_MS = Date.parse(RESET);
// What Hermes' anthropic_credentials.claude_owner_fingerprint gives for ("acc-1", "org-1") (Python hashlib).
const FP = 'aff78aa0115c989f';

const options = (providers) => ({ provider: 'anthropic', providers });
const claudeRow = {
  slug: 'anthropic', name: 'Anthropic', authenticated: true,
  usage: { windows: [
    { label: 'Current week', used_percent: 56, resets_at: RESET, scope: 'account' },
    { label: 'Current session', used_percent: 13.5, resets_at: '2030-01-01T18:00:00+00:00', scope: 'account' },
    { label: 'Opus week', used_percent: 4, resets_at: RESET, scope: 'model' },
  ] },
};
const paseoList = {
  accounts: [
    { id: 'claude-main', label: 'Claude (Claude)', email: 'dev@example.com', configDir: '/home/dev/.claude-main', active: true,
      usage: { status: 'available', planLabel: 'Max 5x', windows: [
        { id: 'five_hour', label: 'Session', usedPct: 13, resetsAt: '2030-01-01T18:00:00+00:00' },
        { id: 'weekly', label: 'Weekly', usedPct: 56, resetsAt: RESET },
        { id: 'weekly_model_fable', label: 'Weekly · Fable', usedPct: 1, resetsAt: RESET },
      ] } },
    { id: 'claude-research', label: 'Claude (Research)', email: 'research@example.com', configDir: '/home/dev/.claude-research',
      usage: { status: 'error', message: 'OAuth token expired; run claude /login', windows: [] } },
    { id: 'claude-key', label: 'Claude (Key)', usage: { status: 'available', windows: [] } }, // an API key: nothing to show
    { id: 'claude-nousage', label: 'Claude (Old)' },
  ],
};

test('windowOf: Paseo ids and Hermes labels map onto session, weekly and model windows', () => {
  assert.deepEqual(windowOf({ id: 'five_hour', label: 'Session', usedPct: 50, resetsAt: RESET }), { kind: 'session', label: 'Session', usedPct: 50, resetsAt: RESET_MS });
  assert.equal(windowOf({ id: 'weekly', label: 'Weekly', usedPct: 1 }).kind, 'weekly');
  assert.deepEqual(windowOf({ id: 'weekly_model_fable', label: 'Weekly · Fable', usedPct: 1 }), { kind: 'model', model: 'Fable', label: 'Weekly · Fable', usedPct: 1, resetsAt: null });
  assert.equal(windowOf({ id: 'weekly_model_sonnet', label: '', usedPct: 1 }).model, 'Sonnet');
  assert.equal(windowOf({ label: 'Current session', usedPct: 1 }).kind, 'session');
  assert.equal(windowOf({ label: 'Current week', usedPct: 1 }).kind, 'weekly');
  assert.deepEqual([windowOf({ label: 'Opus week', usedPct: 1, scope: 'model' })].map((w) => [w.kind, w.model]), [['model', 'Opus']]);
  assert.equal(windowOf({ label: 'Credits', usedPct: 120 }).kind, 'other');
  assert.equal(windowOf({ label: 'Credits', usedPct: 120 }).usedPct, 100);
  assert.equal(windowOf({ label: 'x', usedPct: 1, resetsAt: 1893513600 }).resetsAt, 1893513600000); // unix seconds
});

test('hermesSubscriptions: signed-in rows with windows, last known readings, pools; no keys, no signed-out rows', () => {
  const now = Date.parse('2030-01-01T12:00:00Z');
  const { items, pending } = hermesSubscriptions([{ profile: 'default', result: options([
    claudeRow,
    { slug: 'openai-codex', name: 'OpenAI Codex', authenticated: true, usage: { windows: [], last_known: { windows: [{ label: 'Session', used_percent: 30, resets_at: RESET }], as_of: '2030-01-01T11:00:00+00:00', reason: 'Rate limited; retry after in 2m', retry_at: RESET } } },
    { slug: 'openrouter', name: 'OpenRouter', authenticated: true, usage: { windows: [{ label: 'API key quota', used_percent: 10 }] } },
    { slug: 'nous', name: 'Nous', authenticated: false, usage: { windows: [{ label: 'Week', used_percent: 10 }] } },
    { slug: 'gemini', name: 'Gemini', authenticated: true, usage_pending: true },
    { slug: 'zai', name: 'Z.ai', authenticated: true, usage: { accounts: [
      { id: 'a', label: 'dev@example.com', windows: [{ label: 'Weekly', used_percent: 70, resets_at: RESET }], state: 'ready' },
      { id: 'b', label: 'other@example.com', windows: [], state: 'unavailable' },
    ] } },
  ]) }], { owners: (slug) => (slug === 'anthropic' ? [FP] : []), now });
  assert.equal(pending, true);
  assert.deepEqual(items.map((i) => [i.provider, i.name, i.stale, i.owner]), [['anthropic', 'Claude', false, FP], ['openai-codex', 'ChatGPT', true, null], ['zai', 'Z.ai', false, null]]);
  assert.deepEqual(items[0].windows.map((w) => [w.kind, w.usedPct]), [['session', 13.5], ['weekly', 56], ['model', 4]]);
  assert.equal(items[1].at, Date.parse('2030-01-01T11:00:00Z'));
  assert.equal(items[1].reason, 'Rate limited; retry after in 2m');
  assert.equal(items[2].account, null); // one pool account with windows: no number
  assert.ok(!JSON.stringify(items).includes('example.com')); // pool labels (they can be e-mails) are not passed on
  // Two owners known: no proof which login the windows belong to.
  assert.equal(hermesSubscriptions([{ profile: 'p', result: options([claudeRow]) }], { owners: () => ['a'.repeat(16), 'b'.repeat(16)] }).items[0].owner, null);
});

test('subscriptionsFromList: plan, windows, reason; no API keys, no e-mail, no config dir', () => {
  const out = subscriptionsFromList(paseoList, { ownerOf: (a) => (a.id === 'claude-main' ? FP : null) });
  assert.deepEqual(out.map((a) => [a.id, a.label, a.plan, a.owner, a.reason, a.windows.length]), [
    ['claude-main', 'Claude', 'Max 5x', FP, null, 3],
    ['claude-research', 'Claude (Research)', null, null, 'OAuth token expired; run claude /login', 0],
  ]);
  assert.deepEqual(out[0].windows[0], { id: 'five_hour', label: 'Session', usedPct: 13, resetsAt: Date.parse('2030-01-01T18:00:00Z') });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('example.com') && !text.includes('/home/dev'));
});

test('ownerFingerprint is the one Hermes writes as claude_owner_fp; readOwner reads only a login of the config dir', () => {
  assert.equal(ownerFingerprint({ accountUuid: 'acc-1', organizationUuid: 'org-1' }), FP);
  assert.equal(ownerFingerprint({ organizationUuid: 'org-1' }), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-cfg-'));
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'acc-1', organizationUuid: 'org-1', emailAddress: 'dev@example.com' }, projects: {} }));
  assert.equal(readOwner(dir), FP);
  assert.equal(readOwner('relative/dir'), null);
  assert.equal(readOwner(path.join(dir, 'missing')), null);
  const acc = new Accounts({ command: 'off' });
  assert.equal(acc.ownerOf(dir), FP);
});

test('HermesPool.owners: the fingerprints of usable credentials, nothing else of auth.json', () => {
  const doc = { credential_pool: { anthropic: [
    { id: '1', label: 'claude_code', access_token: 'sk-secret', claude_owner_fp: FP, last_status: 'ok' },
    { id: '2', label: 'old', access_token: 'sk-secret2', claude_owner_fp: 'b'.repeat(16), last_status: 'dead' },
    { id: '3', label: 'pkce', access_token: 'sk-secret3' },
    { id: '4', claude_owner_fp: 'not-a-fingerprint' },
  ] } };
  const pool = new HermesPool({ hermesHome: '/h', stat: () => ({ mtimeMs: 1, size: 1 }), readFile: () => JSON.stringify(doc) });
  assert.deepEqual(pool.owners('anthropic'), [FP]);
  assert.deepEqual(pool.owners('openai-codex'), []);
  assert.ok(!JSON.stringify(pool.read()).includes('sk-secret'));
  assert.equal(pool.credentials('anthropic').length, 4); // the limit indicator's view is unchanged
});

test('mergeSubscriptions: one login used by Hermes and Paseo is shown once, others stay apart', () => {
  const hermes = hermesSubscriptions([{ profile: 'default', result: options([claudeRow]) }], { owners: () => [FP], now: 1 }).items;
  const paseo = sourceSubscriptions({ id: 'paseo', label: 'Paseo' }, { at: 2, error: null, accounts: subscriptionsFromList(paseoList, { ownerOf: (a) => (a.id === 'claude-main' ? FP : null) }) });
  const out = mergeSubscriptions(hermes, paseo);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].usedBy.map((u) => u.id), ['hermes', 'paseo']);
  assert.equal(out[0].plan, 'Max 5x');
  assert.deepEqual(out[0].windows.map((w) => w.model || w.kind), ['session', 'weekly', 'Fable']); // the agent source's reading
  assert.deepEqual(out[1].usedBy.map((u) => u.id), ['paseo']);
  assert.equal(out[1].reason, 'OAuth token expired; run claude /login');
  // Without a matching fingerprint both stay, each with who uses it.
  const apart = mergeSubscriptions(hermesSubscriptions([{ profile: 'default', result: options([claudeRow]) }], { owners: () => [] }).items, paseo);
  assert.equal(apart.length, 3);
  // A stale agent reading does not replace Hermes' fresh one.
  const stale = sourceSubscriptions({ id: 'paseo', label: 'Paseo' }, { at: 2, error: 'timed out', accounts: subscriptionsFromList(paseoList, { ownerOf: () => FP }).slice(0, 1) });
  const kept = mergeSubscriptions(hermes, stale);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].stale, false);
  assert.equal(kept[0].windows.find((w) => w.kind === 'model').model, 'Opus');
});

test('cleanReason: short, one line, no token-like strings', () => {
  assert.equal(cleanReason('HTTP 401\n  Unauthorized'), 'HTTP 401 Unauthorized');
  assert.equal(cleanReason(`bad token ${'x'.repeat(40)} here`), 'bad token … here');
  assert.equal(cleanReason(''), null);
  assert.equal(cleanReason('a'.repeat(400)).length <= 160, true);
});

test('reasonCode: what the sources say, as the few things a person can do something with', () => {
  const codes = {
    login: ['Not logged in', 'Login expired; open Claude Code on this account to refresh it', 'Login rejected (401)', 'OAuth token expired; run claude /login'],
    busy: ['Rate limited by Claude.', 'Login rejected (429)'],
    timeout: ['timed out'],
    unknown: ['the command failed', 'ENOENT: /home/dev/.claude-main'],
  };
  for (const [code, reasons] of Object.entries(codes)) for (const r of reasons) assert.equal(reasonCode(r), code, r);
  assert.equal(reasonCode(null), null);
});

test('publicView: account names only for people who may manage accounts, raw reasons for nobody', () => {
  const items = sourceSubscriptions({ id: 'paseo', label: 'Paseo' }, { at: 2, error: null, accounts: subscriptionsFromList(paseoList) });
  assert.deepEqual(publicView(items, [], { names: true }).items.map((i) => i.account), ['Claude', 'Claude (Research)']);
  const view = publicView(items, []);
  assert.deepEqual(view.items.map((i) => [i.key, i.account, i.reason]), [['anthropic:0', null, null], ['anthropic:1', null, 'login']]);
  assert.ok(!/Research|claude \/login/.test(JSON.stringify(view)));
});

test('SubscriptionLimits: reads each source once per ttl, keeps the last reading when one fails, names a source that never answered', async () => {
  let clock = 1_000_000;
  let hermesCalls = 0;
  let hermesFails = false;
  let paseoCalls = 0;
  const paseo = { id: 'paseo', label: 'Paseo', subscriptions: async () => { paseoCalls++; return { at: clock, error: null, accounts: subscriptionsFromList(paseoList, { ownerOf: (a) => (a.id === 'claude-main' ? FP : null) }) }; } };
  const broken = { id: 'other', label: 'Other', subscriptions: async () => { throw new Error('daemon down'); } };
  const lim = new SubscriptionLimits({
    hermes: async () => { hermesCalls++; if (hermesFails) throw new Error('gateway not connected'); return [{ profile: 'default', result: options([claudeRow]) }]; },
    sources: () => [paseo, broken, { id: 'plain', label: 'Plain' }],
    owners: () => [FP], now: () => clock,
  });
  const [a, b] = await Promise.all([lim.view(), lim.view()]);
  assert.deepEqual(a, b);
  assert.equal(hermesCalls, 1);
  assert.equal(paseoCalls, 1);
  assert.equal(a.items.length, 2);
  assert.deepEqual(a.items[0].usedBy.map((u) => u.id), ['hermes', 'paseo']);
  assert.ok(!('owner' in a.items[0]) && !('profiles' in a.items[0]));
  assert.deepEqual(a.problems, [{ source: 'other', label: 'Other', reason: 'unknown' }]);
  clock += 60_000;
  await lim.view();
  assert.equal(hermesCalls, 1); // within the ttl
  clock += 61_000;
  hermesFails = true;
  const c = await lim.view();
  assert.equal(hermesCalls, 2);
  assert.equal(paseoCalls, 2);
  assert.equal(c.items.length, 2); // Hermes' last reading stays (merged with Paseo's fresh one)
  const onlyHermes = new SubscriptionLimits({ hermes: async () => { throw new Error('gateway not connected'); }, now: () => clock });
  assert.deepEqual((await onlyHermes.view()).problems, [{ source: 'hermes', label: null, reason: 'unknown' }]);
});

test('SubscriptionLimits: a Hermes read that is still pending is asked again soon', async () => {
  let clock = 0;
  let calls = 0;
  const lim = new SubscriptionLimits({ hermes: async () => { calls++; return [{ profile: 'default', result: options(calls === 1 ? [{ ...claudeRow, usage: undefined, usage_pending: true }] : [claudeRow]) }]; }, now: () => clock });
  const first = await lim.view();
  assert.equal(first.pending, true);
  assert.equal(first.items.length, 0);
  clock += 6_000;
  const second = await lim.view();
  assert.equal(calls, 2);
  assert.equal(second.items.length, 1);
  assert.equal(second.pending, undefined);
});

test('Accounts.subscriptions: reads the CLI when stale, keeps the reading when a later read fails', async () => {
  let clock = 1_000_000;
  let fail = false;
  const calls = [];
  const run = (_f, args, _o, cb) => { calls.push(args); setImmediate(() => (fail ? cb(Object.assign(new Error('x'), { code: 1 })) : cb(null, JSON.stringify(paseoList)))); };
  const acc = new Accounts({ command: '/opt/pma/bin/paseo-claude-accounts.mjs', run });
  const first = await acc.subscriptions({ now: () => clock });
  assert.equal(first.error, null);
  assert.equal(first.accounts.length, 2);
  assert.equal(calls.length, 1);
  await acc.subscriptions({ now: () => clock });
  assert.equal(calls.length, 1); // fresh enough
  clock = Date.now() + 200_000;
  fail = true;
  const later = await acc.subscriptions({ now: () => clock });
  assert.equal(calls.length, 2);
  assert.equal(later.error, 'the command failed');
  assert.equal(later.accounts.length, 2);
  assert.equal(await new Accounts({ command: 'off' }).subscriptions(), null);
});
