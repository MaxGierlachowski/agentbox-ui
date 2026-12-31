// Fake @getpaseo/client for server/test/paseo-daemon-status-race.test.mjs: connect() resolves after
// FAKE_PASEO_CLIENT_DELAY_MS (default 50ms, simulating a real daemon round trip), or rejects when
// FAKE_PASEO_CLIENT_FAIL is set. Workspace tests supply active agents and updates.

import { watchFile, unwatchFile } from 'node:fs';
import { join } from 'node:path';

export function createPaseoClient() {
  const updates = JSON.parse(process.env.FAKE_PASEO_UPDATES || '[]');
  return {
    async connect() {
      await new Promise((r) => setTimeout(r, Number(process.env.FAKE_PASEO_CLIENT_DELAY_MS || 50)));
      if (process.env.FAKE_PASEO_CLIENT_FAIL) throw new Error('fake daemon refused');
    },
    getConnectionState: () => ({ status: 'connected' }),
    workspaces: {
      async list({ page }) {
        if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 200) throw new Error('Invalid workspace page limit');
        return { entries: [{ id: 'release', name: 'Release notes', projectDisplayName: 'Docs' }], pageInfo: { nextCursor: null } };
      },
    },
    agents: {
      subscribe(handler) {
        if (updates.length) {
          const trigger = join(process.env.HOME, 'publish-updates');
          watchFile(trigger, { persistent: false, interval: 50 }, (stat) => {
            if (!stat.size) return;
            unwatchFile(trigger);
            for (const agent of updates) handler({ kind: 'upsert', agent });
          });
        }
      },
      async list({ page }) {
        if (process.env.FAKE_PASEO_LIST_FAIL) throw new Error('agent list unavailable');
        const agents = JSON.parse(process.env.FAKE_PASEO_AGENTS || '[]');
        if (process.env.FAKE_PASEO_PAGE && !page?.cursor) return { entries: [], pageInfo: { nextCursor: 'more' } };
        return { entries: agents.map((agent) => ({ agent })), pageInfo: { nextCursor: null } };
      },
      ref() { return { address: { serverId: 'fake' }, current: () => null, refresh: async () => {} }; },
    },
    async close() {},
  };
}
