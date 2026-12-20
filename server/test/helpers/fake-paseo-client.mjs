// Fake @getpaseo/client for server/test/paseo-daemon-status-race.test.mjs: connect() resolves after
// FAKE_PASEO_CLIENT_DELAY_MS (default 50ms, simulating a real daemon round trip), or rejects when
// FAKE_PASEO_CLIENT_FAIL is set. agents.list()/subscribe() are no-ops good enough for connectDaemon().

export function createPaseoClient() {
  return {
    async connect() {
      await new Promise((r) => setTimeout(r, Number(process.env.FAKE_PASEO_CLIENT_DELAY_MS || 50)));
      if (process.env.FAKE_PASEO_CLIENT_FAIL) throw new Error('fake daemon refused');
    },
    agents: {
      subscribe() {},
      async list() { return { entries: [] }; },
      ref() { return { address: { serverId: 'fake' }, current: () => null, refresh: async () => {} }; },
    },
    async close() {},
  };
}
