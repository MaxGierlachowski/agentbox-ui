// `agentbox-ui update`: checks the newest release and brings this git checkout to it (src/update.mjs, ADR 0039).
// Exit codes: 0 up to date or updated, 1 failed or refused, 2 bad arguments, 10 `--check` found a newer release.

import readline from 'node:readline/promises';
import { loadConfig, PKG, ROOT } from './config.mjs';
import { checkForUpdate, defaultRemoteUrl, installedVersion, isGitCheckout, lockCheckout, restartService, updateCheckout, UpdateError } from './update.mjs';

const FLAGS = new Set(['check', 'yes', 'pre', 'no-restart']);

export function parseUpdateArgs(argv) {
  const opts = { check: false, yes: false, pre: false, noRestart: false, service: undefined, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const name = a.startsWith('--') ? a.slice(2) : '';
    if (FLAGS.has(name)) opts[name === 'no-restart' ? 'noRestart' : name] = true;
    else if (name === 'service' || name.startsWith('service=')) {
      opts.service = name.includes('=') ? name.slice(8) : argv[++i];
      if (!opts.service) throw new Error('--service needs a name');
    } else opts.rest.push(a); // --env-file and other config flags
  }
  return opts;
}

export async function runUpdateCommand(argv, { root = ROOT, pkgDir = PKG, fetchImpl, log = console.log, err = console.error, confirm = askYesNo, update = updateCheckout } = {}) {
  let opts;
  try { opts = parseUpdateArgs(argv); } catch (e) { err(`update: ${e.message}`); return 2; }
  const cfg = loadConfig(opts.rest).update;
  const prerelease = opts.pre || cfg.prerelease;
  const current = installedVersion(pkgDir);
  let result;
  try {
    result = await checkForUpdate({ current, repo: cfg.repo, prerelease, fetchImpl });
  } catch (e) { err(`update: could not check for a new release: ${e.message}`); return 1; }
  if (!result.latest) { log(`No release of ${cfg.repo} found; this is ${current}.`); return 0; }
  if (!result.newer) { log(`Agentbox UI ${current} is up to date (newest release: ${result.latest.version}).`); return 0; }
  log(`Agentbox UI ${result.latest.version} is available (this is ${current}): ${result.latest.url}`);
  if (opts.check) return 10;
  if (!isGitCheckout(root)) {
    err(`update: ${root} is not a git checkout. A release tarball or an agentbox is updated by its installer, the desktop app by a new DMG.`);
    return 1;
  }
  if (!opts.yes) {
    if (!process.stdin.isTTY) { err('update: not a terminal; pass --yes to update without asking'); return 1; }
    if (!(await confirm(`Update ${root} to ${result.latest.tag}? [y/N] `))) { log('Nothing changed.'); return 0; }
  }
  let unlock;
  try {
    unlock = await lockCheckout(root);
    const r = await update({
      root, tag: result.latest.tag, remoteUrl: defaultRemoteUrl(cfg.repo), log,
      ...(opts.noRestart ? { restart: async () => null } : opts.service ? { restart: async () => restartService({ log, service: opts.service }) } : {}),
    });
    if (r.changed) {
      log(`Updated to ${result.latest.version}.${r.restarted ? '' : ' Restart the backend to run it (docs/self-hosting.md#updating).'}`);
      log('Check the release notes for steps marked "Backend changed.": ' + result.latest.url);
    }
    return 0;
  } catch (e) {
    err(`update: ${e instanceof UpdateError ? e.message : e.stack || e.message}`);
    return 1;
  } finally { unlock?.(); }
}

async function askYesNo(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(es)?$/i.test((await rl.question(question)).trim()); } finally { rl.close(); }
}
