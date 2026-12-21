// .github/workflows/desktop-update.yml: which release the desktop apps are offered. Runs the workflow's own
// script with a fake `gh` whose releases are directories ($GH_FAKE/<tag>/<asset>).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';

const workflow = parse(fs.readFileSync(new URL('../../.github/workflows/desktop-update.yml', import.meta.url), 'utf8'));
const script = workflow.jobs.offer.steps.at(-1).run;

const FAKE_GH = `#!/bin/bash
# release view TAG [--json isDraft|assets --jq …] | download TAG -p FILE -D DIR | create TAG … | upload TAG FILE --clobber
tag=$3; release=$GH_FAKE/$tag
[[ "$2 $tag" == "$GH_FAKE_BROKEN" ]] && { echo "HTTP 502" >&2; exit 1; }
case "$2" in
  view) [[ -d $release ]] || exit 1
    case "$*" in *isDraft*) echo false;; *assets*) ls "$release";; esac;;
  download) [[ -f $release/$5 ]] && cp "$release/$5" "$7/";;
  create) mkdir "$release";;
  upload) cp "$4" "$release/";;
esac
`;

function offer(tag, releases, { broken = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-update-'));
  try {
    const store = path.join(root, 'releases');
    const work = path.join(root, 'work');
    for (const dir of [store, work, path.join(root, 'bin')]) fs.mkdirSync(dir);
    fs.writeFileSync(path.join(root, 'bin', 'gh'), FAKE_GH, { mode: 0o755 });
    for (const [name, manifest] of Object.entries(releases)) {
      fs.mkdirSync(path.join(store, name));
      if (manifest) fs.writeFileSync(path.join(store, name, 'latest.json'), JSON.stringify(manifest));
    }
    // GitHub runs a step's script with bash -e.
    const run = spawnSync('bash', ['-e', '-c', script], {
      cwd: work, encoding: 'utf8',
      env: { ...process.env, PATH: `${path.join(root, 'bin')}:${process.env.PATH}`, TAG: tag, GH_FAKE: store, GH_FAKE_BROKEN: broken },
    });
    const file = path.join(store, 'desktop-latest', 'latest.json');
    return { code: run.status, output: run.stdout + run.stderr, offered: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const manifest = (version, signature = 'first') => ({ version, signature });

test('the first release with update files creates desktop-latest; a newer one replaces it', () => {
  assert.deepEqual(offer('v0.18.0', { 'v0.18.0': manifest('0.18.0') }).offered, manifest('0.18.0'));
  assert.deepEqual(offer('v0.18.0', { 'v0.18.0': manifest('0.18.0'), 'desktop-latest': manifest('0.17.9') }).offered, manifest('0.18.0'));
});

test('an older release, an rc and a release without update files change nothing', () => {
  const current = { 'desktop-latest': manifest('0.18.0') };
  for (const [tag, own] of [['v0.17.9', manifest('0.17.9')], ['v0.19.0-rc.1', manifest('0.19.0-rc.1')], ['v0.19.0', null]]) {
    const result = offer(tag, { ...current, [tag]: own });
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(result.offered, manifest('0.18.0'), tag);
  }
});

test('the same version again replaces the manifest: a rebuilt archive has a new signature', () => {
  const result = offer('v0.18.0', { 'v0.18.0': manifest('0.18.0', 'rebuilt'), 'desktop-latest': manifest('0.18.0') });
  assert.deepEqual(result.offered, manifest('0.18.0', 'rebuilt'));
});

test('a failing request fails the run: no skipped version check, no silent "still a draft"', () => {
  const releases = { 'v0.17.0': manifest('0.17.0'), 'desktop-latest': manifest('0.18.0') };
  for (const broken of ['download desktop-latest', 'download v0.17.0', 'view v0.17.0']) {
    const result = offer('v0.17.0', releases, { broken });
    assert.notEqual(result.code, 0, `${broken}: ${result.output}`);
    assert.deepEqual(result.offered, manifest('0.18.0'));
  }
});
