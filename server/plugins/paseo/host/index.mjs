// The host part of the Paseo plugin (ADR 0033): started when the plugin is switched on, stopped when it is
// switched off. Nothing of Paseo is imported before start(): Agentbox UI without the plugin loads no Paseo code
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

export default {
  /** @param {object} api  the host's extension points and this plugin's own ctx (server.mjs hostApi) */
  async start(api) {
    const { paseoSettings } = await import('./settings.mjs');
    const conf = paseoSettings({ stored: api.stored(), secret: api.secret, env: api.env, hermesHome: api.hermesHome });
    if (conf.off) {
      api.status('setup', 'Off on this backend: AGENTBOX_UI_PASEO=off overrides the switch (remove it from the environment to use Paseo)');
      return { stop() {}, checks: () => [{ id: 'env', label: 'AGENTBOX_UI_PASEO', state: 'off', detail: 'AGENTBOX_UI_PASEO=off: nothing of Paseo runs here.', action: null }] };
    }
    const [{ PaseoSource }, { HermesSetup, findLauncher, SKILL, BRIDGE, MCP_NAME }, { paseoPlugins, findPaseoCli, installPaseoPlugin, PASEO_PLUGINS }] = await Promise.all([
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
        providers: () => { try { return JSON.parse(fs.readFileSync(path.join(conf.paseoHome, 'config.json'), 'utf8'))?.agents?.providers || {}; } catch { return {}; } },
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
      out.push({ id: 'daemon', label: 'Paseo daemon', state: st.connected ? 'ok' : 'error', detail: st.connected ? `connected (${st.via})` : `not reachable (${source.paseo.lastError || conf.url})`, action: null });
      const pp = paseoPlugins(conf.paseoHome);
      const cli = findPaseoCli();
      for (const [key, p] of Object.entries(PASEO_PLUGINS)) {
        const s = pp[key];
        let detail = s.enabled ? 'loaded' : s.installed ? (s.pluginsOn ? 'installed, switched off in Paseo' : 'installed; Paseo plugins are off ("pluginsEnabled": true in config.json)') : 'not installed';
        if (key === 'paseo-mcp' && s.discovery) detail += s.discovery.error ? ` · ${s.discovery.error}` : s.discovery.server ? ` · ${s.discovery.server}` : '';
        if (key === 'paseo-multi-account' && s.accounts != null) detail += ` · ${s.accounts} account${s.accounts === 1 ? '' : 's'}`;
        out.push({ id: key, label: p.label, state: s.enabled ? 'ok' : key === 'paseo-mcp' ? 'error' : 'warn', detail, action: !s.installed && cli ? { id: 'install', label: 'Set up' } : null });
      }
      if (setup) {
        for (const [home, s] of setup.status) {
          for (const [k, label] of [['mcp', `mcp_servers.${MCP_NAME}`], ['bridge', BRIDGE], ['skill', `skill ${SKILL}`]]) {
            const c = s[k] || { state: 'pending', detail: '' };
            out.push({ id: `${k}:${home}`, label: `Hermes ${s.profile}: ${label}`, state: c.state, detail: c.detail || null, action: k === 'bridge' && c.state === 'error' && api.hermesBin ? { id: 'retry', label: 'Set up' } : null });
          }
        }
      }
      return out;
    };

    return {
      checks,
      async fix(check, action) {
        if (PASEO_PLUGINS[check] && action === 'install') {
          const cli = findPaseoCli();
          if (!cli) throw new Error('Paseo\'s CLI was not found (paseo on PATH or /Applications/Paseo.app)');
          const r = await installPaseoPlugin(cli, PASEO_PLUGINS[check].repo, { paseoHome: conf.paseoHome });
          return { message: `${PASEO_PLUGINS[check].label} installed${r ? `: ${r}` : ''}` };
        }
        if (check.startsWith('bridge:') && action === 'retry' && setup) {
          await setup.retryBridge(check.slice('bridge:'.length));
          return { message: `${BRIDGE} set up` };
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
