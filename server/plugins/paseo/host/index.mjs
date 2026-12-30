// The host part of the Paseo plugin (ADR 0033): started when the plugin is switched on, stopped when it is
// switched off. Nothing of Paseo is imported before start(): Agentbox without the plugin loads no Paseo code
// and no Paseo package (@getpaseo/client is an optional dependency, imported when the daemon is first reached).
//
// On start it registers
//   an agent source (host.agents, host.limits): Paseo agents on the cards, their timelines and permissions, the
//     inbox events and pushes, usage limits with the account pool, the bridge's follow-up turns (source.mjs);
//   library providers (host.library): the Claude accounts of Paseo's providers in Skills & MCPs;
//   the routes of older clients (/api/paseo/…), and
//   the Hermes setup (host.hermes): paseo-mcp, hermes-paseo-bridge and the skill in every chosen profile
//     (hermes-setup.mjs), undone when the plugin is switched off.
// Its settings page lists each building block with its state (checks) and a "Set up" where it can do it itself.

import fs from 'node:fs';
import path from 'node:path';
import { accountLabel } from '../account-label.mjs';
import { connectionText, pick, plainCheck } from '../check-text.mjs';

export default {
  /** @param {object} api  the host's extension points and this plugin's own ctx (server.mjs hostApi) */
  async start(api) {
    const { paseoSettings } = await import('./settings.mjs');
    const conf = paseoSettings({ stored: api.stored(), secret: api.secret, env: api.env, hermesHome: api.hermesHome });
    if (conf.off) {
      api.status('setup', 'Off on this backend: AGENTBOX_UI_PASEO=off overrides the switch (remove it from the environment to use Paseo)');
      return { stop() {}, checks: () => [{ id: 'env', label: 'AGENTBOX_UI_PASEO', state: 'off', detail: 'AGENTBOX_UI_PASEO=off: nothing of Paseo runs here.', action: null }] };
    }
    const [{ PaseoSource }, { HermesSetup, findLauncher, SKILL, BRIDGE, MCP_NAME }, { paseoPlugins, paseoHomeOwnership, pluginCheckRow, findPaseoCli, installPaseoPlugin, PASEO_PLUGINS }] = await Promise.all([
      import('./source.mjs'), import('./hermes-setup.mjs'), import('./paseo-setup.mjs'),
    ]);

    const source = new PaseoSource(api, conf);
    const disposers = [];
    if (api.granted('host.agents')) {
      // Unregistering stops it (AgentSources.unregister calls source.stop()).
      disposers.push(api.agents.register(source));
      // Connected or not: the settings page's checks change with it.
      source.paseo.on('status', () => api.changed());
      source.start();
      disposers.push(...legacyRoutes(api));
    }
    if (api.granted('host.library')) {
      disposers.push(api.library.register({
        // Paseo's agent providers (its config.json): one Claude target per provider with its own CLAUDE_CONFIG_DIR.
        providers: () => {
          try {
            const { providers = {} } = JSON.parse(fs.readFileSync(path.join(conf.paseoHome, 'config.json'), 'utf8')).agents;
            return Object.fromEntries(Object.entries(providers).map(([id, p]) => [id, p?.label ? { ...p, label: accountLabel(String(p.label)) } : p]));
          } catch { return {}; }
        },
      }));
    }

    let setup = null;
    if (api.granted('host.hermes')) {
      setup = new HermesSetup({
        hermesHome: api.hermesHome, stateFile: path.join(api.dataDir, 'managed.json'), profiles: conf.profiles, hermesBin: api.hermesBin,
        launcher: findLauncher({ command: conf.mcp.command }), paseoHome: conf.paseoHome,
        log: (level, m) => api.log[level === 'warn' ? 'warn' : 'info'](`hermes setup: ${m}`), changed: api.changed, reloadMcp: api.hermes.reloadMcp,
      });
      const tick = () => { try { const before = JSON.stringify([...setup.status]); setup.ensure(); if (JSON.stringify([...setup.status]) !== before) api.changed(); } catch (err) { api.log.warn(`hermes setup: ${err.message}`); } };
      tick();
      // Profiles added later get it too: looked at like the library looks for changes.
      const t = setInterval(tick, 15_000);
      t.unref?.();
      disposers.push(() => clearInterval(t));
    }

    const checks = () => {
      const out = [];
      const st = source.status();
      const words = { lang: api.lang(), starting: st.starting };
      out.push(plainCheck({ id: 'daemon', name: 'daemon', state: st.connected ? 'ok' : 'error', detail: st.connected ? `connected (${st.via})` : source.why() }, words));
      // The daemon's own home may not be ours to read (it can run under another OS user): proof of function
      // (this connection, the account-pool CLI) stands in for the file read in that case (paseoHomeOwnership).
      const ownership = paseoHomeOwnership(conf.paseoHome);
      const pp = ownership.sameUser ? paseoPlugins(conf.paseoHome) : null;
      const cli = findPaseoCli();
      for (const [key, p] of Object.entries(PASEO_PLUGINS)) {
        const row = pluginCheckRow(key, p, { ownership, pp, mcpMode: source.paseo.mode, mcpConnected: st.connected, accountsPool: source.accounts.pool(), accountsPending: source.accounts.pending, cli });
        out.push(plainCheck({ ...row, name: key, detail: `${row.label}: ${row.detail}` }, words));
      }
      if (setup) {
        for (const [home, s] of setup.status) {
          for (const [k, part] of [['mcp', `mcp_servers.${MCP_NAME}`], ['bridge', BRIDGE], ['skill', `skill ${SKILL}`]]) {
            const c = s[k] || { state: 'pending', detail: '' };
            const action = k === 'bridge' && c.state === 'error' && api.hermesBin ? { id: 'retry' } : null;
            out.push(plainCheck({ id: `${k}:${home}`, name: k, state: c.state, detail: `${part}: ${c.detail || c.state}`, action }, { ...words, profile: s.profile }));
          }
        }
      }
      return out;
    };

    // Settings → Paseo (ADR 0041): Paseo's config through its own client API. The daemon connection of the agent
    // source when it has one, else a short-lived one of its own (paseo-mcp mode, or not connected yet).
    const sections = [];
    if (api.granted('host.agents')) {
      const { createConfigSection } = await import('../config-section.mjs');
      let own = null;
      const quiet = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return quiet; } };
      const client = async () => {
        if (source.paseo.client && source.paseo.daemonOk) return source.paseo.client;
        if (own) return own;
        const { createPaseoClient } = await import('@getpaseo/client');
        const c = createPaseoClient({ url: conf.url, clientId: 'hermes-ui-settings', connectTimeoutMs: 8000, logger: quiet });
        try { await c.connect(); } catch (err) {
          api.log.warn(`paseo settings: ${conf.url}: ${err.message}`);
          throw Object.assign(new Error(connectionText(api.lang(), 'error')), { status: 503 });
        }
        own = c;
        return c;
      };
      // A copy of the daemon's config.json before each write (last 10), when it is ours to read.
      const backup = () => {
        const src = path.join(conf.paseoHome, 'config.json');
        try {
          const dir = path.join(api.dataDir, 'config-backups');
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          const file = path.join(dir, `config-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
          fs.copyFileSync(src, file);
          fs.chmodSync(file, 0o600);
          for (const old of fs.readdirSync(dir).filter((f) => f.startsWith('config-')).sort().slice(0, -10)) fs.rmSync(path.join(dir, old), { force: true });
          return file;
        } catch (err) { api.log.warn(`paseo config: no backup of ${src} (${err.code || err.message})`); return null; }
      };
      // The pairing offer for Paseo's phone app (ADR 0054): `daemon.get_pairing_offer`, which the client's facade does
      // not expose (0.15.0), so its DaemonClient, exported as `internal/daemon-client`, on a connection of its own for
      // this one request. Quiet logger: the answer holds the link, a secret, and is never logged.
      const pairing = async () => {
        const { DaemonClient } = await import('@getpaseo/client/internal/daemon-client');
        const d = new DaemonClient({ url: conf.url, clientId: 'hermes-ui-pairing', clientType: 'cli', connectTimeoutMs: 8000, logger: quiet });
        try {
          try { await d.connect(); } catch (err) {
            api.log.warn(`paseo pairing: ${conf.url}: ${err.message}`);
            throw Object.assign(new Error(connectionText(api.lang(), 'error')), { status: 503 });
          }
          const r = await d.getDaemonPairingOffer({ timeout: 15_000 });
          return { url: typeof r?.url === 'string' ? r.url : '', relayEnabled: r?.relayEnabled === true };
        } finally { await d.close().catch(() => {}); }
      };
      const { default: QRCode } = await import('qrcode');
      const qr = (text) => {
        const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
        return { size: m.size, bits: Buffer.from(m.data).toString('base64') };
      };
      const mark = path.join(api.dataDir, 'phone-access-by-owner');
      const allowed = api.onBox ? {
        get: () => fs.existsSync(mark),
        set: (on) => { if (on) fs.writeFileSync(mark, '', { mode: 0o600 }); else fs.rmSync(mark, { force: true }); },
      } : null;
      const section = createConfigSection({ client, backup, onBox: api.onBox, pairing, qr, allowed, log: { info: (m) => api.log.info(m), warn: (m) => api.log.warn(m) } });
      sections.push(section);
      if (allowed) {
        const look = async () => {
          if (!source.paseo.daemonOk || !await section.closeForeignAccess()) return;
          api.inbox.add({ id: `phone-access:${Date.now()}`, kind: 'notice', title: pick(api.lang(), ['Phone access switched off', 'Zugriff vom Handy ausgeschaltet']), text: pick(api.lang(), ['A program on the box had switched it on. Only the owner can, in Settings → Paseo.', 'Ein Programm auf der Box hatte ihn eingeschaltet. Das kann nur, wem die Box gehört, unter Einstellungen → Paseo.']) });
          api.inbox.changed();
        };
        const t = setInterval(() => look().catch((err) => api.log.warn(`phone access: ${err.message}`)), 5000);
        t.unref?.();
        disposers.push(() => clearInterval(t));
      }
      disposers.push(() => { const c = own; own = null; return c?.close?.(); });
    }

    return {
      checks,
      sections,
      async fix(check, action) {
        if (PASEO_PLUGINS[check] && action === 'install') {
          const cli = findPaseoCli();
          if (!cli) throw new Error('Paseo\'s CLI was not found (paseo on PATH or /Applications/Paseo.app)');
          const r = await installPaseoPlugin(cli, PASEO_PLUGINS[check].repo, { paseoHome: conf.paseoHome });
          if (r) api.log.info(`${PASEO_PLUGINS[check].label} installed: ${r}`);
          return { message: pick(api.lang(), ['Set up', 'Eingerichtet']) };
        }
        if (check.startsWith('bridge:') && action === 'retry' && setup) {
          await setup.retryBridge(check.slice('bridge:'.length));
          return { message: pick(api.lang(), ['Set up', 'Eingerichtet']) };
        }
        throw Object.assign(new Error('nothing to do'), { status: 409 });
      },
      /** reason 'disabled': switched off (undo the Hermes setup); otherwise a restart or shutdown (keep it). */
      async stop(reason) {
        for (const d of disposers.reverse()) { try { await d(); } catch (err) { api.log.warn(`stop: ${err.message}`); } }
        if (setup && reason === 'disabled') {
          const kept = setup.undoAll();
          if (kept.length) api.log.info(`switched off: kept what was there before (yours): ${kept.join('; ')}`);
        }
      },
    };
  },
};

/** Paths of clients from before the plugin (ADR 0033): answered only while it is on, else 404 like any unknown path. */
function legacyRoutes(api) {
  return [
    api.routes.alias('GET', /^\/api\/paseo\/agents$/, () => '/api/agents'),
    api.routes.alias('GET', /^\/api\/paseo\/agents\/([0-9a-f-]{36})\/timeline$/, (m) => `/api/agents/${m[1]}/timeline`),
    api.routes.alias('POST', /^\/api\/paseo\/agents\/([0-9a-f-]{36})\/permissions\/([^/]+)$/, (m) => `/api/agents/${m[1]}/permissions/${m[2]}`),
    api.routes.alias('GET', /^\/api\/sessions\/([^/]+)\/paseo$/, (m) => `/api/sessions/${m[1]}/agents`),
  ];
}
