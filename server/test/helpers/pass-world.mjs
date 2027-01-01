// A throwaway world for the Proton Pass plugin's tests (ADR 0058): a data dir with the fake pass-cli's "Proton
// servers" (test/fixtures/fake-pass-cli.mjs), tokens and vaults. No real token, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE_CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'fake-pass-cli.mjs');
export const MARKER = 'MARKER-s3cr3t-7f3a9c';
export const tokenOf = (c, key = 'k3y') => `pst_${c.repeat(64).slice(0, 64)}::${key}`;
export const TOKEN_A = tokenOf('a');
export const TOKEN_B = tokenOf('b');
export const TOKEN_AGENT = tokenOf('c');

/** The fake's "Proton servers": tokens A, B (plain) and an agent token, two vaults, three logins. */
export function fakeServer({ roles = { s1: 'Editor', s2: 'Viewer' }, items } = {}) {
  return {
    epoch: 0, logins: 0, logouts: 0, offline: false, loginDelayMs: 0,
    tokens: {
      [TOKEN_A]: { name: 'Agentbox', vaults: ['s1', 's2'], roles },
      [TOKEN_B]: { name: 'Agentbox 2', vaults: ['s1'], roles: { s1: 'Editor' } },
      [TOKEN_AGENT]: { name: '[Agent] Box', vaults: ['s1', 's2'], roles },
    },
    vaults: [{ name: 'Agents', share_id: 's1' }, { name: 'Shared', share_id: 's2' }],
    items: items || {
      s1: [
        { id: 'i1', title: 'Example', username: 'max', password: MARKER, urls: ['https://example.com'], totp_uri: 'otpauth://totp/x?secret=ABC', totp_code: '424242', note: `note ${MARKER}` },
        { id: 'i2', title: 'Local app', username: 'dev', password: `${MARKER}-local`, urls: ['http://127.0.0.1'] },
      ],
      s2: [{ id: 'i3', title: 'Read only', username: 'ro', password: `${MARKER}-ro`, urls: ['https://ro.example.com'] }],
    },
  };
}

export function passWorld(o = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-pass-'));
  const server = fakeServer(o);
  const file = path.join(dataDir, 'fake-server.json');
  fs.writeFileSync(file, JSON.stringify(server, null, 2));
  return {
    dataDir,
    get: () => JSON.parse(fs.readFileSync(file, 'utf8')),
    set(patch) { const s = this.get(); patch(s); fs.writeFileSync(file, JSON.stringify(s, null, 2)); },
    calls: () => { try { return fs.readFileSync(path.join(dataDir, 'fake-calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } },
    cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }),
  };
}

/** Every file under `dir` as text (for the marker search). */
export function allText(dir, skip = []) {
  const out = [];
  const walk = (d) => {
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, n.name);
      if (skip.some((s) => f.endsWith(s))) continue;
      if (n.isDirectory()) walk(f); else out.push([f, fs.readFileSync(f, 'utf8')]);
    }
  };
  walk(dir);
  return out;
}
