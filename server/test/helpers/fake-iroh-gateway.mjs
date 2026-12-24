// A stand-in for the iroh-gateway binary (IROH_GATEWAY_BIN): announces a made-up endpoint id like the real
// one, says it is forwarding, and stays up (SIGHUP reloads are counted in its log). Requests "over iroh" are
// then sent by the test itself on loopback with X-Iroh-Remote-Id, as the real gateway would forward them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FAKE_ENDPOINT_ID = 'e'.repeat(64);

/** Writes the executable stand-in into a fresh temp dir and returns its path. */
export function fakeIrohGateway() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbox-ui-fake-iroh-'));
  const file = path.join(dir, 'iroh-gateway');
  fs.writeFileSync(file, `#!/usr/bin/env node
console.log('IROH_ENDPOINT_ID=${FAKE_ENDPOINT_ID}');
console.log('forwarding to ' + (process.env.BACKEND_URL || 'backend'));
process.on('SIGHUP', () => console.log('reloaded config'));
process.on('SIGTERM', () => process.exit(0));
setInterval(() => {}, 1 << 30);
`, { mode: 0o755 });
  return file;
}

/** The allow-list part of the gateway config the backend wrote (data/iroh/gateway.env). */
export function gatewayAccess(dataDir) {
  const text = fs.readFileSync(path.join(dataDir, 'iroh', 'gateway.env'), 'utf8');
  const get = (k) => (text.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1] ?? null;
  return { clients: get('IROH_ALLOW_CLIENTS'), paths: get('IROH_ALLOW_PATHS') };
}
