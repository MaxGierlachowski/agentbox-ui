// Loaded with `node --import` into a test server (paseo-plugin-off.test.mjs): Paseo's client package counts as
// not installed (resolving it fails like a missing package), and every module of the Paseo plugin's host part
// that gets loaded is reported on stderr, so a test can prove that a backend with the plugin off loads none.

import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@getpaseo/client' || specifier.startsWith('@getpaseo/')) {
      process.stderr.write(`PASEO-LOAD ${specifier}\n`);
      throw Object.assign(new Error(`Cannot find package '${specifier}'`), { code: 'ERR_MODULE_NOT_FOUND' });
    }
    const r = next(specifier, context);
    if (/\/plugins\/paseo\/host\/(?!index\.mjs)/.test(r.url)) process.stderr.write(`PASEO-LOAD ${r.url}\n`);
    return r;
  },
});
