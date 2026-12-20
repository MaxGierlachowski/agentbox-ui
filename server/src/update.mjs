// Updating a self-hosted backend (ADR 0039): `agentbox-ui update` and the daily release check.
//
// What counts as a release: a published (not draft) GitHub Release whose tag is `vX.Y.Z` (or `vX.Y.Z-rc.N`, a
// pre-release by its version). GitHub's own "pre-release" flag is ignored: every 0.x release carries it.
// Only a git checkout of the repository is updated here; a release tarball (an agentbox) or the desktop app's
// bundled backend is updated by whatever installed it.
//
// The update of a checkout: fetch the release tag, fast-forward to it (never a merge, never over local changes),
// `npm ci` (root and app/), `npm run build`, then restart the LaunchAgent or systemd user unit if one runs this
// backend. When installing or building fails, the checkout goes back to the commit it came from and is rebuilt.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const DEFAULT_REPO = 'MaxGierlachowski/agentbox-ui';
export const LAUNCHD_LABEL = 'io.github.hermes-ui';
export const SYSTEMD_UNIT = 'agentbox-ui';
const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** 'v1.2.3-rc.1' or '1.2.3' → { major, minor, patch, pre: ['rc', 1] }; null when it is not such a version. */
export function parseVersion(s) {
  const m = TAG_RE.exec(String(s ?? '').startsWith('v') ? String(s) : `v${s}`);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? +p : p)) : [] };
}

/** Semver order: < 0 when a is older than b. A pre-release is older than its release (1.0.0-rc.1 < 1.0.0). */
export function compareVersions(a, b) {
  const x = typeof a === 'string' ? parseVersion(a) : a;
  const y = typeof b === 'string' ? parseVersion(b) : b;
  if (!x || !y) throw new Error(`not a version: ${!x ? a : b}`);
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === 'number' && typeof q === 'number') return p - q;
    if (typeof p === 'number') return -1;
    if (typeof q === 'number') return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** The newest release in a GitHub releases list: published, tag vX.Y.Z, pre-releases only when asked for. */
export function pickLatest(releases, { prerelease = false } = {}) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const v = parseVersion(r.tag_name);
    if (!v || !String(r.tag_name).startsWith('v') || (v.pre.length && !prerelease)) continue;
    if (!best || compareVersions(v, best.v) > 0) best = { v, release: r };
  }
  if (!best) return null;
  const { release } = best;
  return { tag: release.tag_name, version: release.tag_name.slice(1), url: release.html_url, publishedAt: release.published_at };
}

/** The releases of `repo` from the GitHub API (no token: 60 requests per hour and address, plenty for this). */
export async function fetchReleases(repo = DEFAULT_REPO, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  if (!REPO_RE.test(repo)) throw new Error(`AGENTBOX_UI_UPDATE_REPO must be owner/name, not "${repo}"`);
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/releases?per_page=50`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agentbox-ui-updater', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the releases of ${repo}`);
  return res.json();
}

/** { current, latest: { tag, version, url } | null, newer } for the running version against `repo`'s releases. */
export async function checkForUpdate({ current, repo = DEFAULT_REPO, prerelease = false, fetchImpl } = {}) {
  if (!parseVersion(current)) throw new Error(`unknown current version "${current}"`);
  const latest = pickLatest(await fetchReleases(repo, { fetchImpl }), { prerelease });
  return { current, latest, newer: !!latest && compareVersions(latest.version, current) > 0 };
}

/** The version in server/package.json of this install. */
export function installedVersion(pkgDir) {
  return JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
}

/** True when `root` is the top of a git work tree (a clone of the repository, not an unpacked tarball). */
export function isGitCheckout(root) {
  return fs.existsSync(path.join(root, '.git'));
}

/**
 * Runs a command; resolves { code, stdout, stderr }. `inherit` shows its output live (npm), otherwise it is
 * captured (git). npm is looked up next to the node running this, so a LaunchAgent without nvm finds it.
 */
export function runCommand(cmd, args, { cwd, inherit = false } = {}) {
  return new Promise((resolve) => {
    const env = { ...process.env, PATH: [path.dirname(process.execPath), process.env.PATH].filter(Boolean).join(path.delimiter) };
    const child = spawn(cmd, args, { cwd, env, stdio: inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
    child.on('error', (err) => resolve({ code: 127, stdout, stderr: stderr || err.message }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

class UpdateError extends Error {}

/**
 * Brings the checkout in `root` to release `tag`. Steps are injectable for tests: `run(cmd, args, opts)`
 * (git), `install()` and `build()` (npm), `restart()` (the service). Throws UpdateError with a message for
 * the user when the update is refused or failed (after rolling back what it changed).
 */
export async function updateCheckout({
  root, tag, remoteUrl, log = console.log,
  run = runCommand,
  install = async () => { await npmOk(run, ['ci', '--no-audit', '--no-fund'], root); await npmOk(run, ['--prefix', 'app', 'ci', '--no-audit', '--no-fund'], root); },
  build = async () => npmOk(run, ['run', 'build'], root),
  restart = async () => restartService({ run, log }),
}) {
  const git = async (...args) => {
    const r = await run('git', args, { cwd: root });
    if (r.code !== 0) throw new UpdateError(`git ${args.join(' ')} failed: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout.trim();
  };
  if (!isGitCheckout(root)) throw new UpdateError(`${root} is not a git checkout. A release tarball or an agentbox is updated by its installer, the desktop app by a new DMG (docs/self-hosting.md#updating).`);
  if (!TAG_RE.test(tag)) throw new UpdateError(`not a release tag: ${tag}`);
  const dirty = await git('status', '--porcelain', '--untracked-files=no');
  if (dirty) throw new UpdateError(`local changes in ${root}; commit or stash them first:\n${dirty}`);
  const branch = (await run('git', ['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root })).stdout.trim();
  const from = await git('rev-parse', 'HEAD');

  log(`Fetching ${tag} …`);
  await git('fetch', '--no-tags', remoteUrl, `+refs/tags/${tag}:refs/tags/${tag}`);
  const to = await git('rev-parse', `${tag}^{commit}`);
  if (to === from) { log(`Already at ${tag}.`); return { changed: false, from, to }; }
  if ((await run('git', ['merge-base', '--is-ancestor', 'HEAD', to], { cwd: root })).code !== 0) {
    throw new UpdateError(`HEAD (${from.slice(0, 10)}${branch ? `, ${branch}` : ''}) has commits that are not in ${tag}, so it cannot fast-forward. Following main or carrying own commits? Update by hand: git pull, npm ci, npm --prefix app ci, npm run build.`);
  }
  // On a branch: fast-forward it. Detached (e.g. a checked-out tag): move HEAD to the new tag.
  if (branch) await git('merge', '--ff-only', '--quiet', to);
  else await git('checkout', '--quiet', '--detach', to);
  log(`Checked out ${tag} (${from.slice(0, 10)} → ${to.slice(0, 10)}). Installing and building …`);

  try {
    await install();
    await build();
  } catch (err) {
    log(`Update failed (${err.message}); going back to ${from.slice(0, 10)} …`);
    // The tree was clean before, so --keep only moves HEAD (and refuses if something changed tracked files).
    if (branch) await git('reset', '--quiet', '--keep', from);
    else await git('checkout', '--quiet', '--detach', from);
    try { await install(); await build(); } catch (again) {
      throw new UpdateError(`${err.message}. Rolled back to ${from.slice(0, 10)}, but rebuilding it failed too (${again.message}); run npm ci, npm --prefix app ci and npm run build by hand before restarting.`);
    }
    throw new UpdateError(`${err.message}. Rolled back to ${from.slice(0, 10)} and rebuilt it; the running backend was not restarted.`);
  }
  const restarted = await restart();
  return { changed: true, from, to, restarted };
}

async function npmOk(run, args, cwd) {
  const r = await run('npm', args, { cwd, inherit: true });
  if (r.code !== 0) throw new Error(`npm ${args.join(' ')} exited with ${r.code}`);
}

/**
 * Restarts the service that runs this backend, if there is one this user may restart: the LaunchAgent
 * (macOS, docs/self-hosting.md "Autostart") or the systemd user unit (Linux). Returns what it restarted, or
 * null (then the caller tells the user to restart by hand). A system unit needs root and is left alone.
 */
export async function restartService({ run = runCommand, log = console.log, platform = process.platform, uid = process.getuid?.(), service } = {}) {
  if (platform === 'darwin') {
    const target = `gui/${uid}/${service || LAUNCHD_LABEL}`;
    if ((await run('launchctl', ['print', target])).code !== 0) return null;
    const r = await run('launchctl', ['kickstart', '-k', target]);
    if (r.code !== 0) { log(`launchctl kickstart -k ${target} failed: ${r.stderr.trim()}`); return null; }
    log(`Restarted the LaunchAgent ${target}.`);
    return `launchd:${target}`;
  }
  if (platform === 'linux') {
    const unit = service || SYSTEMD_UNIT;
    if ((await run('systemctl', ['--user', 'is-active', '--quiet', unit])).code !== 0) return null;
    const r = await run('systemctl', ['--user', 'restart', unit]);
    if (r.code !== 0) { log(`systemctl --user restart ${unit} failed: ${r.stderr.trim()}`); return null; }
    log(`Restarted the systemd user unit ${unit}.`);
    return `systemd:${unit}`;
  }
  return null;
}

/**
 * One update at a time per checkout (a scheduled run and a manual one): a lock file in the checkout's git dir
 * (`git rev-parse --git-path`, so a linked worktree gets its own). A lock older than an hour is from a run that
 * died and is taken over. Resolves to the release function.
 */
export async function lockCheckout(root, { now = Date.now(), run = runCommand } = {}) {
  const r = await run('git', ['rev-parse', '--git-path', 'agentbox-ui-update.lock'], { cwd: root });
  if (r.code !== 0) throw new UpdateError(`${root} is not a git checkout: ${r.stderr.trim()}`);
  const file = path.resolve(root, r.stdout.trim());
  const take = () => { const fd = fs.openSync(file, 'wx'); fs.writeSync(fd, `${process.pid}\n`); fs.closeSync(fd); };
  try { take(); } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    if (now - fs.statSync(file).mtimeMs < 3600e3) throw new UpdateError(`another update is running (${file}); remove the file if it is not`);
    fs.rmSync(file, { force: true });
    take();
  }
  return () => fs.rmSync(file, { force: true });
}

/**
 * Background check of the running backend: after `firstDelayMs`, then every `intervalMs`, asks GitHub for the
 * newest release and calls onNewer(result) when it is newer than `current`. Failures (offline, rate limit) are
 * logged once per kind and retried next time. Returns stop().
 */
export function startUpdateCheck({ current, repo, prerelease, onNewer, fetchImpl, intervalMs = 24 * 3600e3, firstDelayMs = 60e3, log = console.warn }) {
  let lastError = '';
  const tick = async () => {
    try {
      const r = await checkForUpdate({ current, repo, prerelease, fetchImpl });
      lastError = '';
      if (r.newer) await onNewer(r);
    } catch (err) {
      if (err.message !== lastError) log(`update check: ${err.message}`);
      lastError = err.message;
    }
  };
  const first = setTimeout(tick, firstDelayMs);
  const every = setInterval(tick, intervalMs);
  first.unref?.(); every.unref?.();
  return () => { clearTimeout(first); clearInterval(every); };
}

export { UpdateError };
export const defaultRemoteUrl = (repo) => `https://github.com/${repo}.git`;
