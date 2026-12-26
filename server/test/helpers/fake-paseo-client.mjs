// Fake @getpaseo/client for server/test/paseo-daemon-status-race.test.mjs: connect() resolves after
// FAKE_PASEO_CLIENT_DELAY_MS (default 50ms, simulating a real daemon round trip), or rejects when
// FAKE_PASEO_CLIENT_FAIL is set. agents.list()/subscribe() are no-ops good enough for connectDaemon().

export function createPaseoClient() {
  return {
    async connect() {
      await new Promise((r) => setTimeout(r, Number(process.env.FAKE_PASEO_CLIENT_DELAY_MS || 50)));
      if (process.env.FAKE_PASEO_CLIENT_FAIL) throw new Error('fake daemon refused');
    },
    workspaces: {
      async list({ page }) {
        if (!Number.isInteger(page.limit) || page.limit < 1 || page.limit > 200) throw new Error('Invalid workspace page limit');
        return { entries: [{ id: 'release', name: 'Release notes', projectDisplayName: 'Docs' }], pageInfo: { nextCursor: null } };
      },
    },
    agents: {
      subscribe() {},
      async list() {
        const agents = JSON.parse(process.env.FAKE_PASEO_AGENTS || '[]');
        return { entries: agents.map((agent) => ({ agent })) };
      },
      ref() { return { address: { serverId: 'fake' }, current: () => null, refresh: async () => {} }; },
    },
    async close() {},
  };
}
