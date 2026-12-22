// Demo mode (app/src/lib/demo-plugins.ts, app/src/lib/demo.ts): what this plugin's agent source shows in /demo
// while the plugin is switched on (off by default, like on a backend; /demo?paseo=on or Settings → Plugins).
// demo.ts stays generic: it merges `agents(...)` into the chats, threads, inbox and Skills & MCPs while the
// plugin runs, and takes it out again when it is switched off. Fictional data only.

import { createConfigSection } from './config-section.mjs';

/**
 * @param {{ L: (en: string, de: string) => string, T: number }} o  L picks the demo's language, T is "now" (unix seconds)
 */
function agents({ L, T }) {
  const iso = (s) => new Date(s * 1000).toISOString();
  const base = { provider: 'paseo', providerLabel: 'Paseo', rel: 'created', account: null, kind: 'claude', archived: false, pendingCount: 0 };
  const chip = (id, title, state, p = {}) => ({ ...base, id, title, state, status: state, createdAt: iso(T - 1500), updatedAt: iso(T - 120), ...p });
  // Agents blocked by a usage limit (/demo?limits=1): archived, waiting for a free account, or being continued.
  const limited = (id, title, account, archived = true) => chip(id, title, archived ? 'archived' : 'error', { status: 'error', account, archived, createdAt: iso(T - 2400), updatedAt: iso(T - 90) });
  const limitMsg = 'You\'ve hit your limit · resets 3pm (Europe/Berlin)';
  const created = (id, ts, agentId, title, account = null) => ({ id, role: 'agent', ts, text: '', agent: { action: 'create', ref: agentId, agentId, title, account, provider: 'paseo', providerLabel: 'Paseo' } });

  const fix = chip('demo-agent-fix', 'Fix Astro build', 'running', { backgroundTasks: 2 });
  const lh = chip('demo-agent-lh', 'Lighthouse check', 'finished');
  const smoke = chip('demo-agent-smoke', 'Staging smoke test', 'running');
  const limit1 = limited('demo-agent-limit-1', 'Refactor billing', 'Bot-03');
  const limit2 = limited('demo-agent-limit-2', 'Migrate API tests', 'Bot-01', false);
  return {
    /** The agent source as GET /api/inbox, GET /api/push and the agents list report it. */
    source: { id: 'paseo', label: 'Paseo', connected: true, canRespond: true, via: 'demo' },
    /** The plugin's status line in Settings → Plugins. */
    status: L('Connected (demo daemon)', 'Verbunden (Demo-Daemon)'),
    /** Per chat: its chips, and what the card says about them (agentNote, limit). Chats that do not exist are skipped. */
    sessions: {
      'demo-site': { agents: [fix, lh] },
      'demo-logs': { agents: [smoke] },
      'demo-limit-agent': {
        agents: [limit1],
        agentNote: L('Usage limit reached: "Refactor billing" continues once an account is free', 'Limit erreicht: „Refactor billing“ geht weiter, sobald ein Account frei ist'),
        limit: { state: 'limited', source: 'agent', provider: 'paseo', agentId: limit1.id, agentTitle: limit1.title, account: 'Bot-03', since: T - 300, resetAt: T + 2 * 3600 + 10 * 60, text: limitMsg },
      },
      'demo-limit-resume': {
        agents: [limit2],
        agentNote: L('Usage limit over: "Migrate API tests" continues', 'Limit vorbei: „Migrate API tests“ geht weiter'),
        limit: { state: 'resuming', source: 'agent', provider: 'paseo', agentId: limit2.id, agentTitle: limit2.title, account: 'Bot-01', since: T - 5 * 3600, resetAt: null, text: limitMsg },
      },
    },
    /** Rows of the chats' threads (role 'agent'), by message id. */
    messages: {
      'demo-site': [created(6, T - 2900, fix.id, fix.title)],
      'demo-limit-agent': [created(2, T - 2400, limit1.id, limit1.title, limit1.account)],
      'demo-limit-resume': [created(2, T - 2400, limit2.id, limit2.title, limit2.account)],
    },
    /** GET /api/sessions/:id/agents (the agents list carries `via` like the backend's; transcript = the chat started it). */
    agents: [
      { ...fix, via: 'transcript', known: true, goal: L('Fix the landing page build', 'Landingpage-Build reparieren'), cwd: '~/projects/landing', model: 'claude', deepLink: 'paseo://agent/demo-agent-fix', deepLinkLabel: 'Paseo',
        backgroundTaskList: [
          { id: 'bg-1', kind: 'agent', description: L('Check the adapter config', 'Adapter-Konfiguration prüfen'), startedAt: iso(T - 600) },
          { id: 'bg-2', kind: 'shell', description: 'npm run build -- --watch', startedAt: iso(T - 300) },
        ] },
      { ...lh, via: 'manual', known: true, cwd: '~/projects/landing', deepLink: null },
      { ...smoke, via: 'transcript', known: true, cwd: '~/projects/landing', deepLink: null },
      { ...limit1, via: 'transcript', known: true, cwd: '~/projects/billing', deepLink: null },
      { ...limit2, via: 'transcript', known: true, cwd: '~/projects/api', deepLink: null },
    ],
    /** GET /api/agents/:id/timeline (others: one line). */
    timelines: {
      'demo-agent-fix': [
        { role: 'user', ts: T - 1500, text: L('Fix the landing page build.', 'Repariere den Build der Landingpage.') },
        { role: 'tool', ts: T - 1400, toolName: 'Bash', summary: 'npm install', text: 'added 1 package in 4.2s', status: 'completed' },
        { role: 'todo', ts: T - 1300, todos: [{ text: L('Install the adapter', 'Adapter installieren'), done: true }, { text: L('Check the build', 'Build prüfen'), done: false }] },
        { role: 'assistant', ts: T - 1200, text: L('The adapter is installed and the build works again.', 'Der Adapter ist installiert, der Build läuft wieder.') },
      ],
    },
    /** "Needs you": permissions the agents wait for (sessionId's title is filled in by the demo). */
    open: [{
      key: 'demo-o3', source: 'agent', provider: 'paseo', providerLabel: 'Paseo', kind: 'permission', sessionId: 'demo-site', title: null, at: T - 200, canRespond: true,
      agent: { id: fix.id, title: fix.title, account: null, cwd: '~/projects/landing', deepLink: null, deepLinkLabel: 'Paseo' },
      permission: { id: 'demo-perm', kind: 'tool', name: 'Bash', title: 'Bash: git push', description: L('Pushes the fix to the feature branch.', 'Pusht den Fix auf den Feature-Branch.'), command: 'git push origin fix/astro-adapter', actions: null },
    }],
    /** Inbox history entries of the source. */
    items: [
      { id: 'demo-i2', kind: 'agent-done', source: 'agent', provider: 'paseo', providerLabel: 'Paseo', sessionId: 'demo-site', title: null, agentTitle: lh.title, agentId: lh.id, text: L('Performance 98, accessibility 100.', 'Performance 98, Barrierefreiheit 100.'), at: T - 2400, read: false },
    ],
    /** Skills & MCPs targets the plugin adds (the Claude accounts of its providers); their copies are in the demo library. */
    libraryTargets: [
      { id: 'claude:research', kind: 'claude', label: 'Claude (Research)', profile: null, provider: 'claude-research', enabled: true, writable: true, root: '~/.claude-research', skillsDir: '~/.claude-research/skills', mcpFile: '~/.claude-research/.claude.json', error: null },
    ],
  };
}

/** The building blocks on the plugin's settings page (PluginInfo.checks); the demo's "Set up" flips one to ok. */
function checks({ L }) {
  const ok = (id, label, detail = null) => ({ id, label, state: 'ok', detail, action: null });
  return [
    ok('daemon', L('Paseo daemon reachable', 'Paseo-Daemon erreichbar'), 'ws://127.0.0.1:6767/ws'),
    ok('mcp', L('paseo-mcp (Paseo plugin)', 'paseo-mcp (Paseo-Plugin)'), L('loaded, version 0.6.0', 'geladen, Version 0.6.0')),
    ok('accounts', 'paseo-multi-account', L('3 accounts (Bot-01, Bot-02, Bot-03)', '3 Accounts (Bot-01, Bot-02, Bot-03)')),
    ok('profile:default:mcp', L('Hermes profile default: MCP entry', 'Hermes-Profil default: MCP-Eintrag')),
    ok('profile:default:bridge', L('Hermes profile default: hermes-paseo-bridge', 'Hermes-Profil default: hermes-paseo-bridge')),
    { id: 'profile:work:skill', label: L('Hermes profile work: skill', 'Hermes-Profil work: Skill'), state: 'warn', detail: L('Not installed yet', 'Noch nicht installiert'), action: { id: 'setup', label: L('Set up', 'Einrichten') } },
  ];
}

/**
 * Settings → Paseo (ADR 0041) in the demo: the real section (config-section.mjs) against an in-memory daemon
 * that merges a config patch like Paseo does. Fictional providers and models.
 */
function sections() {
  const config = {
    idleRuntimeCleanup: true,
    resumeOnStartup: true,
    relay: { enabled: false },
    mcp: { injectIntoAgents: true },
    providers: {
      claude: { enabled: true, additionalModels: [{ id: 'claude-opus-5-6', label: 'Opus 5.6', isDefault: true }], options: { thinking: 'on' } },
      'claude-work': { enabled: true, extends: 'claude', label: 'Claude (Work)' },
      'claude-team': { enabled: false, extends: 'claude', label: 'Claude (Team)' },
      codex: { enabled: false },
    },
  };
  const catalog = [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-haiku-5-5', 'Haiku 5.5']].map(([id, label]) => ({ id, label }));
  const models = (p) => {
    const list = catalog.map((m) => ({ ...m }));
    for (const a of p.additionalModels || []) { const i = list.findIndex((m) => m.id === a.id); if (i >= 0) list[i] = { ...list[i], ...a }; else list.push({ ...a }); }
    if (!list.some((m) => m.isDefault)) list[0].isDefault = true;
    return list;
  };
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const client = {
    config: {
      get: async () => ({ config: clone(config) }),
      patch: async (patch) => {
        for (const [k, v] of Object.entries(patch)) {
          if (k === 'providers') for (const [id, p] of Object.entries(v)) config.providers[id] = { ...config.providers[id], ...p };
          else config[k] = v;
        }
        return { config: clone(config) };
      },
    },
    providers: {
      snapshot: async () => ({
        entries: Object.entries(config.providers).map(([id, p]) => {
          const claude = id === 'claude' || p.extends === 'claude';
          return { provider: id, label: p.label || (id === 'claude' ? 'Claude' : id[0].toUpperCase() + id.slice(1)), enabled: p.enabled !== false, status: claude && p.enabled !== false ? 'ready' : 'unavailable', models: claude ? models(p) : [] };
        }),
      }),
    },
  };
  return [createConfigSection({ client: async () => client, backup: () => '~/.local/share/agentbox-ui/plugins/paseo/config-backups/config-demo.json' })];
}

export default {
  // Off by default, like on a backend (the plugin is opt-in).
  enabled: false,
  settings: { source: 'auto', respond: true },
  // `/demo?paseo=on`: switched on from the start (demo-plugins.ts treats the variant `on` as "enabled").
  variants: { on: {} },
  agents,
  checks,
  sections,
};
