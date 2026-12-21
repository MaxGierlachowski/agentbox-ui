// Loaded with `node --import` into a test for paseo.mjs's connectDaemon(): redirects the optional
// '@getpaseo/client' dependency to a fake client that connects successfully after a short delay (simulating
// a real network round trip), so a test can catch a race between that delayed resolution and an earlier status
// report. Controlled via env FAKE_PASEO_CLIENT_DELAY_MS (default 50) and FAKE_PASEO_CLIENT_FAIL (set to fail).

import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-paseo-client.mjs');

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@getpaseo/client') return next(FAKE, context);
    return next(specifier, context);
  },
});
