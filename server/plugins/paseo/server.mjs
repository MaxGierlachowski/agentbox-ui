// The sandboxed half of the Paseo plugin: nothing of its own. Everything it does is in host/ (the privileged
// part of a bundled plugin, ADR 0033): an agent source, a limit source and library targets for the host.
import { definePlugin } from '../../src/plugins/api.mjs';
export default definePlugin({});
