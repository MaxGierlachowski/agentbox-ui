// `agentbox-ui update` and the release check (src/update.mjs, src/update-cli.mjs, ADR 0039). The checkout tests run
// real git against a local "upstream" repository; npm and the service restart are stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkForUpdate, compareVersions, lockCheckout, parseVersion, pickLatest, restartService, startUpdateCheck, updateCheckout } from '../src/update.mjs';
import { parseUpdateArgs, runUpdateCommand } from '../src/update-cli.mjs';
import { parseArgs as scheduleArgs, render as renderSchedule } from '../scripts/update-schedule.mjs';

// Throwaway repositories: no global git config (signing, hooks), a fixed identity.
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Dev', GIT_AUTHOR_EMAIL: 'dev@example.com', GIT_COMMITTER_NAME: 'Dev', GIT_COMMITTER_EMAIL: 'dev@example.com',
});
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const release = (tag, extra = {}) => ({ tag_name: tag, draft: false, prerelease: true, html_url: `https://example.com/releases/${tag}`, published_at: '2026-12-01T00:00:00Z', ...extra });
const fakeFetch = (releases, status = 200) => async () => ({ ok: status === 200, status, json: async () => releases });

/** upstream with v0.1.0 and v0.2.0, a clone of it at v0.1.0 on main. */
function world(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-update-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const up = path.join(dir, 'upstream');
  fs.mkdirSync(up);
  git(up, 'init', '-q', '-b', 'main');
  const commit = (version) => {
    fs.writeFileSync(path.join(up, 'version.txt'), version);
    git(up, 'add', '.'); git(up, 'commit', '-q', '-m', `release ${version}`); git(up, 'tag', `v${version}`);
  };
  commit('0.1.0');
  const work = path.join(dir, 'work');
  git(dir, 'clone', '-q', up, work);
  commit('0.2.0');
  return { dir, up, work, head: () => git(work, 'rev-parse', 'HEAD'), tagSha: (tag) => git(up, 'rev-parse', `${tag}^{commit}`) };
}

test('versions: semver order, pre-releases before their release', () => {
  assert.deepEqual(parseVersion('v1.2.3-rc.4'), { major: 1, minor: 2, patch: 3, pre: ['rc', 4] });
  assert.equal(parseVersion('app-v1.0.0'), null);
  assert.equal(parseVersion('1.2'), null);
  const sorted = ['0.10.0', '0.9.9', '1.0.0', '1.0.0-rc.2', '1.0.0-rc.10', '1.0.0-beta', '0.15.0'].sort(compareVersions);
  assert.deepEqual(sorted, ['0.9.9', '0.10.0', '0.15.0', '1.0.0-beta', '1.0.0-rc.2', '1.0.0-rc.10', '1.0.0']);
  assert.equal(compareVersions('v0.15.0', '0.15.0'), 0);
});

test('newest release: published vX.Y.Z only; GitHub\'s pre-release flag is ignored, rc versions only when asked', () => {
  const list = [
    release('app-v0.20.0-beta'), release('v0.14.1'), release('v0.16.0', { draft: true }),
    release('v0.15.0-rc.1'), release('v0.13.0'), release('nightly'),
  ];
  assert.deepEqual(pickLatest(list), { tag: 'v0.14.1', version: '0.14.1', url: 'https://example.com/releases/v0.14.1', publishedAt: '2026-12-01T00:00:00Z' });
  assert.equal(pickLatest(list, { prerelease: true }).tag, 'v0.15.0-rc.1');
  assert.equal(pickLatest([]), null);
  assert.equal(pickLatest({ message: 'rate limited' }), null);
});

test('checkForUpdate asks the GitHub releases API of the repository and compares', async () => {
  let asked;
  const fetchImpl = async (url, init) => { asked = { url, init }; return { ok: true, status: 200, json: async () => [release('v0.16.0')] }; };
  assert.deepEqual(await checkForUpdate({ current: '0.15.0', repo: 'acme/board', fetchImpl }), {
    current: '0.15.0', newer: true, latest: { tag: 'v0.16.0', version: '0.16.0', url: 'https://example.com/releases/v0.16.0', publishedAt: '2026-12-01T00:00:00Z' },
  });
  assert.equal(asked.url, 'https://api.github.com/repos/acme/board/releases?per_page=50');
  assert.equal(asked.init.headers['User-Agent'], 'agentbox-ui-updater');
  assert.equal((await checkForUpdate({ current: '0.16.0', fetchImpl: fakeFetch([release('v0.16.0')]) })).newer, false);
  await assert.rejects(checkForUpdate({ current: '0.15.0', fetchImpl: fakeFetch([], 403) }), /GitHub answered 403/);
  await assert.rejects(checkForUpdate({ current: '0.15.0', repo: 'not a repo', fetchImpl: fakeFetch([]) }), /owner\/name/);
});

test('update: fast-forwards the branch to the tag, installs, builds, restarts', async (t) => {
  const w = world(t);
  const steps = [];
  const r = await updateCheckout({
    root: w.work, tag: 'v0.2.0', remoteUrl: w.up, log: () => {},
    install: async () => steps.push('install'), build: async () => steps.push('build'), restart: async () => { steps.push('restart'); return 'launchd:x'; },
  });
  assert.equal(r.changed, true);
  assert.equal(r.restarted, 'launchd:x');
  assert.deepEqual(steps, ['install', 'build', 'restart']);
  assert.equal(w.head(), w.tagSha('v0.2.0'));
  assert.equal(git(w.work, 'symbolic-ref', '--short', 'HEAD'), 'main', 'still on the branch');
  assert.equal(fs.readFileSync(path.join(w.work, 'version.txt'), 'utf8'), '0.2.0');

  const again = await updateCheckout({ root: w.work, tag: 'v0.2.0', remoteUrl: w.up, log: () => {}, install: async () => assert.fail('no install'), build: async () => {}, restart: async () => assert.fail('no restart') });
  assert.equal(again.changed, false);
});

test('update: a detached checkout of a tag moves to the new tag', async (t) => {
  const w = world(t);
  git(w.work, 'checkout', '-q', '--detach', 'v0.1.0');
  await updateCheckout({ root: w.work, tag: 'v0.2.0', remoteUrl: w.up, log: () => {}, install: async () => {}, build: async () => {}, restart: async () => null });
  assert.equal(w.head(), w.tagSha('v0.2.0'));
});

test('update refuses local changes and own commits, and changes nothing', async (t) => {
  const w = world(t);
  const noop = { log: () => {}, install: async () => assert.fail('no install'), build: async () => {}, restart: async () => assert.fail('no restart') };
  const before = w.head();
  fs.writeFileSync(path.join(w.work, 'version.txt'), 'edited');
  await assert.rejects(updateCheckout({ root: w.work, tag: 'v0.2.0', remoteUrl: w.up, ...noop }), /local changes/);
  git(w.work, 'commit', '-q', '-am', 'own change');
  await assert.rejects(updateCheckout({ root: w.work, tag: 'v0.2.0', remoteUrl: w.up, ...noop }), /cannot fast-forward/);
  assert.equal(git(w.work, 'rev-parse', 'HEAD~1'), before);
  assert.equal(fs.readFileSync(path.join(w.work, 'version.txt'), 'utf8'), 'edited');
  // Untracked files (data/, .env are ignored anyway) do not block an update.
  git(w.work, 'reset', '-q', '--hard', before);
  fs.writeFileSync(path.join(w.work, 'scratch.txt'), 'x');
  await updateCheckout({ root: w.work, tag: 'v0.2.0', remoteUrl: w.up, log: () => {}, install: async () => {}, build: async () => {}, restart: async () => null });
  assert.equal(w.head(), w.tagSha('v0.2.0'));
});

test('update rolls back to the old commit and rebuilds it when the build fails', async (t) => {
  const w = world(t);
  const before = w.head();
  const builds = [];
  await assert.rejects(updateCheckout({
    root: w.work, tag: 'v0.2.0', remoteUrl: w.up, log: () => {},
    install: async () => {},
    build: async () => { const v = fs.readFileSync(path.join(w.work, 'version.txt'), 'utf8'); builds.push(v); if (v === '0.2.0') throw new Error('build broke'); },
    restart: async () => assert.fail('no restart after a failed update'),
  }), /build broke\. Rolled back to .* rebuilt it/);
  assert.deepEqual(builds, ['0.2.0', '0.1.0']);
  assert.equal(w.head(), before);
  assert.equal(git(w.work, 'status', '--porcelain'), '');
});

test('update refuses what is not a git checkout and tags that are not releases', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-tarball-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(updateCheckout({ root: dir, tag: 'v0.2.0', remoteUrl: 'x', log: () => {} }), /not a git checkout/);
  const w = world(t);
  await assert.rejects(updateCheckout({ root: w.work, tag: 'main', remoteUrl: w.up, log: () => {} }), /not a release tag/);
});

test('one update at a time: a lock in the git dir, taken over when stale; works in a linked worktree', async (t) => {
  const w = world(t);
  const unlock = await lockCheckout(w.work);
  assert.ok(fs.existsSync(path.join(w.work, '.git', 'agentbox-ui-update.lock')));
  await assert.rejects(lockCheckout(w.work), /another update is running/);
  (await lockCheckout(w.work, { now: Date.now() + 2 * 3600e3 }))();
  unlock();
  assert.equal(fs.existsSync(path.join(w.work, '.git', 'agentbox-ui-update.lock')), false);
  // A linked worktree: .git is a file there, the lock goes into the worktree's own git dir.
  const linked = path.join(w.dir, 'linked');
  git(w.work, 'worktree', 'add', '-q', '--detach', linked, 'HEAD');
  const unlockLinked = await lockCheckout(linked);
  await assert.rejects(lockCheckout(linked), /another update is running/);
  unlockLinked();
});

test('restart: the LaunchAgent on macOS, the systemd user unit on Linux, nothing when none runs', async () => {
  const calls = [];
  const run = (ok) => async (cmd, args) => { calls.push([cmd, ...args].join(' ')); return { code: ok(cmd, args) ? 0 : 1, stdout: '', stderr: '' }; };
  assert.equal(await restartService({ run: run(() => true), platform: 'darwin', uid: 501, log: () => {} }), 'launchd:gui/501/io.github.hermes-ui');
  assert.deepEqual(calls.splice(0), ['launchctl print gui/501/io.github.hermes-ui', 'launchctl kickstart -k gui/501/io.github.hermes-ui']);
  assert.equal(await restartService({ run: run(() => true), platform: 'linux', service: 'my-board', log: () => {} }), 'systemd:my-board');
  assert.deepEqual(calls.splice(0), ['systemctl --user is-active --quiet my-board', 'systemctl --user restart my-board']);
  assert.equal(await restartService({ run: run(() => false), platform: 'linux', log: () => {} }), null);
  assert.deepEqual(calls.splice(0), ['systemctl --user is-active --quiet agentbox-ui'], 'no restart without a running unit');
  assert.equal(await restartService({ run: run(() => true), platform: 'win32' }), null);
});

test('CLI: --check reports, refuses without a terminal unless --yes, updates with --yes', async (t) => {
  const w = world(t);
  const pkgDir = path.join(w.dir, 'pkg');
  fs.mkdirSync(pkgDir);
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  const envFile = path.join(w.dir, '.env');
  fs.writeFileSync(envFile, 'AGENTBOX_UI_TOKEN=t\nAGENTBOX_UI_UPDATE_REPO=acme/board\n');
  const out = [];
  const base = { root: w.work, pkgDir, fetchImpl: fakeFetch([release('v0.2.0')]), log: (s) => out.push(s), err: (s) => out.push(s) };
  const argv = (...a) => [...a, '--env-file', envFile];

  assert.equal(await runUpdateCommand(argv('--check'), base), 10);
  assert.match(out.join('\n'), /0\.2\.0 is available \(this is 0\.1\.0\)/);

  const stdinTTY = process.stdin.isTTY;
  process.stdin.isTTY = false;
  t.after(() => { process.stdin.isTTY = stdinTTY; });
  assert.equal(await runUpdateCommand(argv(), { ...base, update: async () => assert.fail('asked first') }), 1);
  assert.match(out.at(-1), /pass --yes/);

  let got;
  assert.equal(await runUpdateCommand(argv('--yes', '--no-restart'), { ...base, update: async (o) => { got = o; return { changed: true, restarted: await o.restart() }; } }), 0);
  assert.equal(got.tag, 'v0.2.0');
  assert.equal(got.remoteUrl, 'https://github.com/acme/board.git', 'the repository from AGENTBOX_UI_UPDATE_REPO');
  assert.match(out.join('\n'), /Updated to 0\.2\.0\. Restart the backend/);

  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: '0.2.0' }));
  assert.equal(await runUpdateCommand(argv('--check'), base), 0);
  assert.match(out.at(-1), /up to date/);
  assert.equal(await runUpdateCommand(argv(), { ...base, fetchImpl: fakeFetch([], 500) }), 1);
});

test('CLI arguments', () => {
  assert.deepEqual(parseUpdateArgs(['--check', '--service', 'x', '--env-file', '/e']), { check: true, yes: false, pre: false, noRestart: false, service: 'x', rest: ['--env-file', '/e'] });
  assert.equal(parseUpdateArgs(['--service=y']).service, 'y');
  assert.throws(() => parseUpdateArgs(['--service']), /needs a name/);
});

test('background check: onNewer once per run with a newer release, errors logged once', async () => {
  const seen = [], logs = [];
  let releases = [release('v0.1.0')];
  let fail = false;
  const fetchImpl = async () => (fail ? { ok: false, status: 503 } : { ok: true, status: 200, json: async () => releases });
  const stop = startUpdateCheck({ current: '0.1.0', onNewer: (r) => seen.push(r.latest.tag), fetchImpl, firstDelayMs: 1, intervalMs: 10, log: (s) => logs.push(s) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(25);
  assert.deepEqual(seen, []);
  releases = [release('v0.2.0')];
  await wait(25);
  assert.ok(seen.length >= 1 && seen.every((tag) => tag === 'v0.2.0'));
  fail = true;
  await wait(40);
  stop();
  assert.deepEqual(logs, ['update check: GitHub answered 503 for the releases of MaxGierlachowski/agentbox-ui']);
});

test('update-schedule prints a daily LaunchAgent and systemd service + timer', () => {
  const env = { dir: '/srv/agentbox ui', home: '/home/dev', pathEnv: '/usr/bin' };
  const plist = renderSchedule(scheduleArgs(['launchd', '--at', '3:30', '--node', '/usr/bin/node']), env);
  assert.match(plist, /<string>io\.github\.hermes-ui\.update<\/string>/);
  assert.match(plist, /<string>\/srv\/agentbox ui\/bin\/agentbox-ui\.mjs<\/string>\n {4}<string>update<\/string>\n {4}<string>--yes<\/string>/);
  assert.match(plist, /<key>Hour<\/key><integer>3<\/integer>\n {4}<key>Minute<\/key><integer>30<\/integer>/);
  const service = renderSchedule(scheduleArgs(['systemd-service', '--node', '/usr/bin/node', '--', '--service', 'board']), env);
  assert.ok(service.includes('ExecStart=/usr/bin/node "/srv/agentbox ui/bin/agentbox-ui.mjs" update --yes --service board'));
  assert.ok(service.includes('Type=oneshot'));
  const timer = renderSchedule(scheduleArgs(['systemd-timer']), env);
  assert.ok(timer.includes('OnCalendar=*-*-* 04:00:00') && timer.includes('Persistent=true') && timer.includes('WantedBy=timers.target'));
  assert.throws(() => scheduleArgs(['cron']), /first argument/);
  assert.throws(() => scheduleArgs(['launchd', '--at', '25:00']), /HH:MM/);
  assert.throws(() => scheduleArgs(['launchd', '--node', 'node']), /absolute/);
});
