// pass-cli on this machine (ADR 0058): either the path the owner set (used as it is), or the version pinned here,
// downloaded from proton.me into the plugin's data dir on "Set up" and used only when its SHA-256 matches the hash
// below. Never "latest": a new version is a change to this file (URLs and hashes from
// https://proton.me/download/pass-cli/versions.json, checked by downloading).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const PINNED = {
  version: '2.8.2',
  files: {
    'linux-x64': { url: 'https://proton.me/download/pass-cli/2.8.2/pass-cli-linux-x86_64', sha256: 'c23dd5acb5acbc66a6a19741c2e3f36080e949c2e753e23ecf4ced95b8cbe555' },
    'linux-arm64': { url: 'https://proton.me/download/pass-cli/2.8.2/pass-cli-linux-aarch64', sha256: 'ea1b91740b65e153b5bda44b1b30fab7a8a98af8be24c290cb2fcd688918e1b1' },
    'darwin-x64': { url: 'https://proton.me/download/pass-cli/2.8.2/pass-cli-macos-x86_64', sha256: 'f269a7097bb7564f7b5fd00871a12a60791fba5af113d8e47c952531b544b5cc' },
    'darwin-arm64': { url: 'https://proton.me/download/pass-cli/2.8.2/pass-cli-macos-aarch64', sha256: '2b1d382eb991326ade5fe34ce636e3f039332f9f50b0f5c16263633f47bbcdc9' },
  },
};
const MAX_BYTES = 200 * 1024 * 1024;

export const pinnedFile = (dataDir) => path.join(dataDir, 'bin', `pass-cli-${PINNED.version}`);
const platformKey = (platform = process.platform, arch = process.arch) => `${platform}-${arch}`;

const hashFile = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const verified = new Map(); // file -> "size:mtime" that matched

/** Which pass-cli runs: { ok, path, pinned, error? }. The pinned file is hashed once per process (and when it changes). */
export function cliState({ dataDir, cliPath = '', platform, arch }) {
  if (cliPath) {
    try { fs.accessSync(cliPath, fs.constants.X_OK); return { ok: true, path: cliPath, pinned: false }; } catch { return { ok: false, path: null, pinned: false, error: `${cliPath} is not an executable file` }; }
  }
  const file = pinnedFile(dataDir);
  let st;
  try { st = fs.statSync(file); } catch { return { ok: false, path: null, pinned: true }; }
  const want = PINNED.files[platformKey(platform, arch)];
  if (!want) return { ok: false, path: null, pinned: true, error: `no pass-cli build for ${platformKey(platform, arch)}` };
  const stamp = `${st.size}:${st.mtimeMs}`;
  if (verified.get(file) !== stamp) {
    if (hashFile(file) !== want.sha256) return { ok: false, path: null, pinned: true, error: 'the downloaded pass-cli does not match its pinned hash; press Set up again' };
    verified.set(file, stamp);
  }
  return { ok: true, path: file, pinned: true };
}

/**
 * Downloads the pinned build for this machine, checks its SHA-256 while streaming and only then moves it into place.
 * `files` / `fetchImpl` are for tests.
 */
export async function installCli({ dataDir, platform, arch, files = PINNED.files, fetchImpl = fetch, log = { info() {} } }) {
  const want = files[platformKey(platform, arch)];
  if (!want) throw Object.assign(new Error(`Proton offers no pass-cli for ${platformKey(platform, arch)}`), { status: 409 });
  const dir = path.join(dataDir, 'bin');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.download-${process.pid}-${Date.now()}`);
  let res;
  try { res = await fetchImpl(want.url, { redirect: 'follow', signal: AbortSignal.timeout(5 * 60_000) }); } catch (err) {
    throw Object.assign(new Error(`could not download pass-cli (${err.cause?.code || err.name}); is the box online?`), { status: 502 });
  }
  if (!res.ok || !res.body) throw Object.assign(new Error(`downloading pass-cli failed: ${res.status}`), { status: 502 });
  if (res.url && !/^https:\/\//.test(res.url) && /^https:/.test(want.url)) throw Object.assign(new Error('the download was redirected away from https; refused'), { status: 502 });
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(tmp, 'w', 0o600);
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw Object.assign(new Error('the download is far larger than pass-cli; refused'), { status: 502 });
      h.update(chunk);
      fs.writeSync(fd, chunk);
    }
  } catch (err) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw err; }
  fs.closeSync(fd);
  const got = h.digest('hex');
  if (got !== want.sha256) {
    fs.rmSync(tmp, { force: true });
    throw Object.assign(new Error(`the downloaded pass-cli does not match the pinned SHA-256 (expected ${want.sha256.slice(0, 12)}…, got ${got.slice(0, 12)}…); nothing was installed`), { status: 502 });
  }
  fs.chmodSync(tmp, 0o700);
  fs.renameSync(tmp, pinnedFile(dataDir));
  log.info(`pass-cli ${PINNED.version}: ${size} bytes, sha256 ok`);
  return { version: PINNED.version, sha256: got, path: pinnedFile(dataDir) };
}
