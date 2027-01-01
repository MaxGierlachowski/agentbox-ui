// The host part of the Proton Pass plugin (ADR 0058). Nothing of it is imported before start().
//
// On start it
//   - reads the owner's settings (only the owner may change them: manifest `ownerOnly`);
//   - notices a changed or removed access token (a hash of it is kept, never the token) and then ends the old
//     pass-cli session and deletes its files before anything else;
//   - opens the vault (vault.mjs: pass-cli as a separate program, a session of its own in the plugin's data dir,
//     logged in again automatically);
//   - starts the agents' door (tool-server.mjs: loopback, its own token, only the vault routes);
//   - sets up the chosen Hermes profiles and, on opt-in, the coding agents (setup.mjs, host.hermes / host.library);
//   - reports its building blocks as checks with "Set up" buttons, and the activity log as a Settings section.
// Switched off: the profile entries and skills it wrote are removed, the session is ended and its files deleted.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { errorLabel, commandLabel } from '../labels.mjs';

export const normalizeToken = (raw) => {
  let s = String(raw || '').trim();
  s = s.replace(/^export\s+/, '').replace(/^PROTON_PASS_PERSONAL_ACCESS_TOKEN\s*=\s*/, '').trim();
  s = s.replace(/^(['"])(.*)\1$/, '$2').trim();
  return s;
};
const L = (lang) => (en, de) => (lang === 'de' ? de : en);
const hashOf = (s) => (s ? crypto.createHash('sha256').update(`agentbox-pass:${s}`).digest('hex') : null);

export default {
  async start(api) {
    const [{ Vault, VaultError }, { Activity }, { startToolServer, TOOLS_FILE }, { Setup }, { createTools }, { cliState, installCli, PINNED }] = await Promise.all([
      import('./vault.mjs'), import('./activity.mjs'), import('./tool-server.mjs'), import('./setup.mjs'), import('./tools.mjs'), import('./install.mjs'),
    ]);
    const s = api.settings();
    const t = () => L(api.lang());
    const conf = {
      token: normalizeToken(api.secret('token')),
      allowWrite: s.allowWrite !== false,
      allowRead: s.allowRead === true,
      allowRun: s.allowRun !== false,
      profiles: Array.isArray(s.profiles) ? s.profiles.map((x) => String(x).trim()).filter(Boolean) : [],
      codingAgents: s.codingAgents === true,
      cliPath: String(s.cliPath || '').trim(),
      cdpUrl: String(s.cdpUrl || '').trim(),
    };
    fs.mkdirSync(api.dataDir, { recursive: true, mode: 0o700 });
    const stateFile = path.join(api.dataDir, 'state.json');
    const state = (() => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } })();
    const saveState = () => { fs.writeFileSync(`${stateFile}.tmp`, `${JSON.stringify(state)}\n`, { mode: 0o600 }); fs.renameSync(`${stateFile}.tmp`, stateFile); };

    const cli = () => cliState({ dataDir: api.dataDir, cliPath: conf.cliPath });
    const vault = new Vault({ dataDir: api.dataDir, bin: () => cli().path, token: () => conf.token, log: api.log });

    // A changed or removed token: the old session goes first (logout, then its files), whatever the new one does.
    const want = hashOf(conf.token);
    if (state.tokenHash && state.tokenHash !== want) {
      await vault.endSession('the access token changed or was removed');
      api.log.info(conf.token ? 'access token changed: the old session was ended and its files deleted' : 'access token removed: the session was ended and its files deleted');
    }
    if (state.tokenHash !== want) { state.tokenHash = want; saveState(); }

    const activity = new Activity(path.join(api.dataDir, 'activity.json'));
    const toolsFile = path.join(api.dataDir, TOOLS_FILE);
    const tools = createTools({ vault, activity, conf, toolsFile, lockFile: api.env?.('AGENTBOX_UI_BROWSER_LOCK') || undefined, log: api.log });
    const server = await startToolServer({ dataDir: api.dataDir, handle: tools.handle, warn: (m) => api.log.warn(m) });

    // First look at the vault in the background: the settings page shows "checking …" meanwhile.
    let look = { state: 'pending' };
    const refresh = async () => {
      if (!conf.token) look = { state: 'no_token' };
      else if (!cli().ok) look = { state: 'no_cli' };
      else {
        try { look = { state: 'ok', ...(await vault.status()) }; } catch (err) { look = { state: 'error', code: err instanceof VaultError ? err.code : 'failed', text: err.message }; }
      }
      api.status(look.state === 'ok' ? 'ok' : 'setup', statusLine(look, t()));
      api.changed();
    };
    refresh().catch((err) => api.log.warn(`vault: ${err.message}`));
    // A token session lasts two hours: vault.mjs logs in again on use; this keeps the status honest meanwhile.
    const timer = setInterval(() => refresh().catch(() => {}), 10 * 60_000);
    timer.unref?.();

    let setup = null;
    let setupTimer = null;
    if (api.granted('host.hermes')) {
      setup = new Setup({
        hermesHome: api.hermesHome, stateFile: path.join(api.dataDir, 'managed.json'), toolsFile, profiles: conf.profiles,
        codingAgents: conf.codingAgents && api.granted('host.library'), targets: () => (api.granted('host.library') ? api.library.targets() : []),
        log: (level, m) => api.log[level === 'warn' ? 'warn' : 'info'](`setup: ${m}`), reloadMcp: api.hermes.reloadMcp,
      });
      const tick = () => { try { const before = JSON.stringify([...setup.status]); setup.ensure(); if (JSON.stringify([...setup.status]) !== before) api.changed(); } catch (err) { api.log.warn(`setup: ${err.message}`); } };
      tick();
      setupTimer = setInterval(tick, 15_000);
      setupTimer.unref?.();
    }

    const checks = () => {
      const T = t();
      const out = [];
      const c = cli();
      out.push(c.ok
        ? { id: 'cli', label: 'pass-cli', state: 'ok', detail: c.pinned ? T(`version ${PINNED.version}, checked`, `Version ${PINNED.version}, geprüft`) : T(`your own: ${c.path}`, `eigene: ${c.path}`), action: null }
        : { id: 'cli', label: 'pass-cli', state: 'error', detail: c.error || T(`not set up yet: Set up downloads version ${PINNED.version} from proton.me and checks its hash`, `noch nicht eingerichtet: Einrichten lädt Version ${PINNED.version} von proton.me und prüft ihren Hash`), action: conf.cliPath ? null : { id: 'install', label: T('Set up', 'Einrichten') } });
      out.push(signinCheck(look, T));
      if (look.state === 'ok') {
        if (!look.vaults.length) out.push({ id: 'vaults', label: T('Vaults', 'Tresore'), state: 'warn', detail: T('The token has no vault. In Proton Pass: Settings → Access tokens → the token → grant it a vault.', 'Das Token hat keinen Tresor. In Proton Pass: Einstellungen → Zugriffstokens → das Token → einen Tresor freigeben.'), action: null });
        for (const v of look.vaults) {
          const ro = !['editor', 'manager', 'owner', 'admin'].includes(v.role);
          out.push({ id: `vault:${v.shareId}`, label: v.name, state: ro && conf.allowWrite ? 'warn' : 'ok',
            detail: ro ? T(`role ${v.role || 'viewer'}: read only. To let agents save logins, give the token the role Editor for this vault (Proton Pass: Settings → Access tokens), then press Check again.`, `Rolle ${v.role || 'Betrachter'}: nur lesen. Damit Agents Logins speichern können, gib dem Token für diesen Tresor die Rolle Bearbeiten (Proton Pass: Einstellungen → Zugriffstokens) und prüfe dann erneut.`) : T(`role ${v.role}`, `Rolle ${v.role}`),
            action: null });
        }
      }
      if (setup) {
        for (const [key, st] of setup.status) {
          const bad = [st.mcp, st.skill].find((x) => x && x.state !== 'ok');
          const who = st.kind === 'hermes' ? T(`Profile ${st.label}`, `Profil ${st.label}`) : st.label;
          out.push({ id: `setup:${key}`.slice(0, 200), label: who, state: bad ? bad.state : 'ok', detail: bad ? bad.detail : T('tools and skill set up', 'Werkzeuge und Skill eingerichtet'), action: null });
        }
      }
      return out;
    };

    const section = {
      id: 'activity', label: 'Proton Pass', description: 'Was Agents mit dem Tresor gemacht haben', icon: 'key-round',
      view(lang, who) {
        const T = L(lang);
        if (!who?.owner) return { notice: { tone: 'muted', title: T('Only the owner of this box sees what agents did with the vault.', 'Nur wer die Box besitzt, sieht, was Agents mit dem Tresor gemacht haben.') }, groups: [] };
        const rows = activity.recent(100).map((e, i) => ({
          id: `a${i}`,
          label: `${actionLabel(e.action, T)}${e.item ? ` · ${e.item}` : ''}`,
          description: [new Date(e.at).toISOString().replace('T', ' ').slice(0, 16), e.client, placeOf(e, T), e.reason && `„${e.reason}“`, e.error && errorLabel(e.error, T)].filter(Boolean).join(' · '),
          badge: e.ok ? undefined : { text: T('refused', 'abgelehnt'), tone: 'warning' },
        }));
        return { groups: [{ id: 'log', title: T('Activity', 'Verlauf'), description: T('Never contains a value. Proton keeps its own audit log of the token.', 'Enthält nie einen Wert. Proton führt zusätzlich ein eigenes Protokoll zum Token.'), rows: rows.length ? rows : [{ id: 'empty', label: T('Nothing yet', 'Noch nichts') }] }] };
      },
      action() { throw Object.assign(new Error('nothing to do'), { status: 404 }); },
    };

    return {
      checks,
      sections: [section],
      async fix(check, action) {
        const T = t();
        if (check === 'cli' && action === 'install') {
          const r = await installCli({ dataDir: api.dataDir, log: api.log });
          api.log.info(`pass-cli ${r.version} installed (sha256 ${r.sha256.slice(0, 12)}…)`);
          await refresh();
          return { message: T('Set up', 'Eingerichtet') };
        }
        if (check === 'signin' && action === 'retry') {
          vault.forgetLogin();
          await refresh();
          if (look.state !== 'ok') throw Object.assign(new Error(statusLine(look, T)), { status: 409 });
          return { message: T('Connected', 'Verbunden') };
        }
        throw Object.assign(new Error('nothing to do'), { status: 409 });
      },
      async stop(reason) {
        clearInterval(timer);
        if (setupTimer) clearInterval(setupTimer);
        await server.close().catch(() => {});
        if (reason === 'disabled') {
          if (setup) { const kept = setup.undoAll(); if (kept.length) api.log.info(`switched off: kept what was there before (yours): ${kept.join('; ')}`); }
          await vault.endSession('the plugin was switched off');
          delete state.tokenHash;
          saveState();
        }
      },
    };
  },
};

// Why the vault cannot be used, for the owner in their language (vault.mjs has the English for agents and the log).
const LOOK_TEXTS = {
  login_failed: ['Signing in to Proton Pass failed for an unknown reason. See the plugin\'s log (Logs and errors below), then press Check again.', 'Die Anmeldung bei Proton Pass ist aus unbekanntem Grund fehlgeschlagen. Sieh im Log des Plugins nach (unten: Logs und Fehler) und prüfe dann erneut.'],
  revoked: ['The access token is invalid, expired or was deleted in Proton Pass. Create a new one and enter it below.', 'Das Zugriffstoken ist ungültig, abgelaufen oder wurde in Proton Pass gelöscht. Erstelle ein neues und trag es unten ein.'],
  bad_token: ['The access token is not valid (it looks incomplete). Paste the whole token (pst_…::…) again.', 'Das Zugriffstoken ist nicht gültig (es sieht unvollständig aus). Füge das ganze Token (pst_…::…) noch einmal ein.'],
  offline: ['Proton Pass cannot be reached from the box right now (offline?). Press Check again later.', 'Proton Pass ist von der Box aus gerade nicht erreichbar (offline?). Prüfe später erneut.'],
};
const lookText = (look, T) => (LOOK_TEXTS[look.code] ? T(...LOOK_TEXTS[look.code]) : look.text);

function statusLine(look, T) {
  if (look.state === 'ok') return T(`Connected: ${look.tokenName || 'access token'} · ${look.vaults.length} vault${look.vaults.length === 1 ? '' : 's'}`, `Verbunden: ${look.tokenName || 'Zugriffstoken'} · ${look.vaults.length} ${look.vaults.length === 1 ? 'Tresor' : 'Tresore'}`);
  if (look.state === 'no_token') return T('Not connected: enter an access token below.', 'Nicht verbunden: unten ein Zugriffstoken eintragen.');
  if (look.state === 'no_cli') return T('pass-cli is missing: press Set up under Status.', 'pass-cli fehlt: unter Status auf Einrichten tippen.');
  if (look.state === 'pending') return T('Checking the vault …', 'Prüfe den Tresor …');
  return lookText(look, T) || T('The vault cannot be reached.', 'Der Tresor ist nicht erreichbar.');
}

function signinCheck(look, T) {
  const base = { id: 'signin', label: T('Signed in', 'Angemeldet') };
  if (look.state === 'ok') return { ...base, state: 'ok', detail: look.tokenName ? T(`as ${look.tokenName}`, `als ${look.tokenName}`) : T('with the access token', 'mit dem Zugriffstoken'), action: null };
  if (look.state === 'pending') return { ...base, state: 'pending', detail: T('checking …', 'prüfe …'), action: null };
  if (look.state === 'no_token') return { ...base, state: 'off', detail: T('no access token yet', 'noch kein Zugriffstoken'), action: null };
  if (look.state === 'no_cli') return { ...base, state: 'off', detail: T('needs pass-cli first', 'braucht zuerst pass-cli'), action: null };
  return { ...base, state: 'error', detail: lookText(look, T), action: { id: 'retry', label: T('Check again', 'Erneut prüfen') } };
}

/** Where it happened: the website, or the program of a command (older entries kept it as "command <name>"). */
function placeOf(e, T) {
  if (e.command) return commandLabel(e.command, T);
  if (typeof e.origin === 'string' && e.origin.startsWith('command ')) return commandLabel(e.origin.slice(8), T);
  return e.origin;
}

function actionLabel(a, T) {
  return ({
    search: T('Searched', 'Gesucht'), create: T('Saved a login', 'Login gespeichert'), update: T('Changed a login', 'Login geändert'),
    fill: T('Filled a login', 'Login eingetragen'), fill_totp: T('Filled a code', 'Code eingetragen'), reveal: T('Read a secret', 'Geheimnis gelesen'),
    resolve: T('Ran a command with secrets', 'Befehl mit Geheimnissen'),
  })[a] || a;
}
