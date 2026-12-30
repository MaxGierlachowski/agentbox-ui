// Settings → Paseo (ADR 0041): the Paseo plugin's own Settings section. Reads the daemon's config and its provider
// catalog through Paseo's own client API (@getpaseo/client `config.get`, `providers.snapshot`) and writes only
// through `config.patch` — the same call Paseo's app uses for its settings; the daemon validates, merges and
// applies it live. Never Paseo's config.json by hand, never credentials: `env`, `options` and auth settings are
// neither shown with their values nor written; of the relay only `relay.enabled` (ADR 0054).
//
//   per provider    on/off (`providers.<id>.enabled`)
//   default model   the provider's catalog (models Paseo lists for it) plus custom model ids; the default is an
//                   `additionalModels` entry with `isDefault` (Paseo merges it by id into the catalog, so a catalog
//                   model only gets the flag). Entries already there (e.g. one added by hand) are kept.
//   custom models   the `additionalModels` entries, each removable
//   agents          idleRuntimeCleanup, resumeOnStartup, autoArchiveAfterMerge (switches)
//   phone app       phone access (`relay.enabled`) and, on an explicit action only, the pairing code (ADR 0054)
//   read-only       MCP injection, Paseo plugins, the provider options' keys
//
// The pairing link (the daemon's server id and public key: whoever has it controls the coding agents, it does not
// expire) is a secret. It is fetched only by the action `show-code` and goes only into that action's answer: never
// into view(), a message, the undo summary or a log line. Phone access is switched on only by the owner (`who.owner`,
// ADR 0054); switching it off is open to everyone who reaches the section.
//
// Before each write the daemon's config.json is copied into the plugin's data dir (`backup`, index.mjs: last 10
// kept); the last change can be undone (the fields it changed, as they were). No Node imports here: the demo
// mode runs this same section in the browser against an in-memory daemon (demo.mjs).

import { accountLabel } from './account-label.mjs';

const PROVIDER = /^[a-z][a-z0-9-]{0,63}$/;
const MODEL = /^[A-Za-z0-9][\w.:/@+-]{0,199}$/;
const SWITCHES = ['idleRuntimeCleanup', 'resumeOnStartup', 'autoArchiveAfterMerge'];
const PASEO_DEFAULT = '';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
/** Paseo refuses `relay.enabled` when its launch set it (PASEO_RELAY_ENABLED, --relay / --no-relay). */
const launchOverride = (err) => /launch override|PASEO_RELAY_ENABLED/.test(String(err?.message || ''));
const L = (lang) => (en, de) => (lang === 'de' ? de : en);
const statusText = (status, t) => (status === 'ready' ? '' : status === 'loading' ? t('Loading …', 'Lädt …') : t('not available', 'nicht verfügbar'));
const plainModels = (list) => (Array.isArray(list) ? list : []).filter((m) => m && typeof m.id === 'string').map((m) => ({ ...m }));

/**
 * @param {object} o
 * @param {() => Promise<object>} o.client  a connected Paseo client facade (config.get/patch, providers.snapshot)
 * @param {() => string|null} [o.backup]  copies the daemon's config.json before a write; its path, or null
 * @param {{ info: Function, warn: Function }} [o.log]
 * @param {() => number} [o.now]
 * @param {boolean} [o.onBox]  an Agentbox: no technical names, and its Claude accounts stay under "AI account"
 * @param {() => Promise<{ url: string, relayEnabled: boolean }>} [o.pairing]  the daemon's pairing offer
 *   (`daemon.get_pairing_offer`); url is empty while the relay is off. Without it there is no phone group.
 * @param {{ get: () => boolean, set: (on: boolean) => void }} [o.allowed]  whether the owner wants phone access, kept
 *   apart from Paseo's config: every coding agent can change that one (see closeForeignAccess)
 * @param {(text: string) => { size: number, bits: string }} [o.qr]  QR modules of a text (as POST /api/pair `qr`)
 */
export function createConfigSection({ client, backup = () => null, log = { info() {}, warn() {} }, now = Date.now, onBox = false, pairing = null, qr = null, allowed = null }) {
  let last = null; // { summary, at, undo: patch }

  async function read(c) {
    const [{ config }, snap] = await Promise.all([c.config.get(), c.providers.snapshot().catch(() => ({ entries: [] }))]);
    return { config: config || {}, entries: Array.isArray(snap?.entries) ? snap.entries : [] };
  }

  /** Writes `patch` through Paseo's config API, remembering `undo` (the same fields as they were) for one step back. */
  async function write(c, patch, undo, summary) {
    const file = backup();
    await c.config.patch(patch);
    last = { summary, at: now(), undo, backup: file };
    log.info(`paseo config: ${summary}${file ? ` (backup ${file})` : ''}`);
    return summary;
  }

  /** The provider rows: every provider of the catalog or the config, claude and the ones extending it first. */
  function providers(config, entries) {
    const conf = config.providers && typeof config.providers === 'object' ? config.providers : {};
    const ids = [...new Set([...entries.map((e) => e.provider || e.id), ...Object.keys(conf)])].filter((id) => PROVIDER.test(String(id || '')));
    const rows = ids.map((id) => {
      const e = entries.find((x) => (x.provider || x.id) === id) || {};
      const p = conf[id] || {};
      const models = (Array.isArray(e.models) ? e.models : []).filter((m) => m && typeof m.id === 'string');
      return {
        id, label: accountLabel(String(p.label || e.label || id)), extends: typeof p.extends === 'string' ? p.extends : null,
        enabled: p.enabled !== false && e.enabled !== false, status: String(e.status || 'unknown'),
        models, defaultId: models.find((m) => m.isDefault)?.id || null,
        additional: plainModels(p.additionalModels), optionKeys: p.options && typeof p.options === 'object' ? Object.keys(p.options) : [],
      };
    });
    const rank = (r) => (r.id === 'claude' ? 0 : r.extends === 'claude' ? 1 : r.enabled ? 2 : 3);
    // Only what is ready: Paseo knows more agents than are installed here. One the config names stays, except the
    // accounts of a box: they are switched off on purpose, "Claude" starts their agents (paseo-multi-account).
    const shown = rows.filter((r) => (onBox && r.extends === 'claude' && !r.enabled ? false : r.status === 'ready' || r.id in conf));
    return shown.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  }

  /**
   * The Paseo app on a phone (ADR 0054): phone access on or off, and while it is on a button for the code. `offer`
   * (the pairing link) is given only by the action `show-code`: GET of the section never carries it.
   */
  function phoneGroup(config, t, owner, offer) {
    const on = config.relay?.enabled === true;
    const rows = [{
      id: 'phone-access', label: t('Phone access', 'Zugriff vom Handy'),
      description: [
        t('Lets the Paseo app on your phone reach the coding agents here. The connection goes through Paseo\'s relay (relay.paseo.sh), end-to-end encrypted. A paired phone has full access to all agents, terminals and files on this box, whatever rights the people here have. So does anyone who has the code.', 'Damit erreicht die Paseo-App auf deinem Handy die Coding Agents hier. Die Verbindung läuft über Paseos Relay (relay.paseo.sh), Ende-zu-Ende-verschlüsselt. Ein gekoppeltes Handy hat vollen Zugriff auf alle Agents, Terminals und Dateien dieser Box, unabhängig von den Rechten der Personen hier. Das gilt für jeden, der den Code hat.'),
        on ? t('Switching it off disconnects every phone at once. The code stays the same: a phone that has it connects again once phone access is back on.', 'Ausschalten trennt sofort jedes verbundene Handy. Der Code bleibt derselbe: Ein Handy, das ihn hat, verbindet sich wieder, sobald der Zugriff wieder an ist.') : '',
        !owner && !on ? t('Only the owner of this box can switch it on.', 'Einschalten kann nur, wem diese Box gehört.') : '',
      ].filter(Boolean).join(' '),
      ...(on ? { badge: { text: t('on', 'an'), tone: 'warning' } } : {}),
      control: { kind: 'switch', value: on, action: 'phone-access', ...(!owner && !on ? { disabled: true } : {}) },
    }];
    if (on && owner && pairing) {
      if (offer) {
        rows.push({
          id: 'phone-code', label: t('Scan with the Paseo app', 'Mit der Paseo-App scannen'),
          description: t('Install the Paseo app on your phone, open it and scan this code. Reading this on the phone itself? Copy or open the link instead.', 'Installiere die Paseo-App auf deinem Handy, öffne sie und scanne diesen Code. Liest du das auf dem Handy selbst? Dann kopiere oder öffne den Link.'),
          control: { kind: 'qr', value: offer.url, qr: offer.qr },
        });
        rows.push({ id: 'phone-hide', label: t('Done pairing?', 'Fertig gekoppelt?'), description: t('Hide the code again.', 'Verbirg den Code wieder.'), control: { kind: 'button', label: t('Hide code', 'Code verbergen'), action: 'hide-code' } });
      } else {
        rows.push({ id: 'phone-show', label: t('Pairing code', 'Kopplungscode'), description: t('Show it only while you pair a phone.', 'Zeig ihn nur, während du ein Handy koppelst.'), control: { kind: 'button', label: t('Show code', 'Code zeigen'), action: 'show-code' } });
      }
    }
    return { id: 'phone', title: t('Paseo app on your phone', 'Paseo-App auf dem Handy'), rows };
  }

  async function view(lang, who = {}, offer = null) {
    const t = L(lang);
    const c = await client();
    const { config, entries } = await read(c);
    const list = providers(config, entries);
    const loading = entries.some((e) => e.status === 'loading' && e.enabled !== false);
    const groups = [];
    groups.push({
      id: 'providers', title: t('Providers', 'Provider'),
      description: onBox ? t('The coding agents installed here.', 'Die Coding Agents, die hier installiert sind.') : t('On or off in Paseo. Only installed ones are listed. Accounts that extend Claude are providers of their own.', 'In Paseo an oder aus. Hier stehen die installierten. Konten, die Claude erweitern, sind eigene Provider.'),
      rows: list.map((p) => ({
        id: `enabled:${p.id}`, label: p.label,
        description: [...(onBox ? [] : [p.id, p.extends && t(`extends ${p.extends}`, `erweitert ${p.extends}`)]), statusText(p.status, t)].filter(Boolean).join(' · '),
        ...(p.status === 'ready' ? { badge: { text: t('ready', 'bereit'), tone: 'success' } } : {}),
        control: { kind: 'switch', value: p.enabled && p.status !== 'unavailable', action: 'enabled' }, input: { provider: p.id },
      })),
    });
    const withModels = list.filter((p) => p.enabled && (p.models.length || p.additional.length || p.id === 'claude' || p.extends === 'claude'));
    groups.push({
      id: 'default-model', title: t('Default model', 'Standardmodell'),
      description: onBox ? t('What a new coding agent starts with.', 'Womit ein neuer Coding Agent startet.') : t('What a new Paseo agent of that provider starts with. The list is the provider\'s catalog in Paseo; a custom model ID is added as an additional model.', 'Womit ein neuer Paseo-Agent dieses Providers startet. Die Liste ist der Katalog des Providers in Paseo; eine eigene Modell-ID kommt als zusätzliches Modell dazu.'),
      rows: withModels.map((p) => {
        const options = p.models.map((m) => ({ value: m.id, label: m.label || m.id }));
        for (const a of p.additional) if (!options.some((o) => o.value === a.id)) options.push({ value: a.id, label: a.label || a.id, hint: t('custom', 'eigene') });
        const flagged = p.additional.find((a) => a.isDefault)?.id || null;
        return {
          id: `default:${p.id}`, label: p.label,
          description: flagged ? t('Set here', 'Hier gesetzt') : t('Paseo\'s own default', 'Paseos eigener Standard'),
          control: {
            kind: 'select', value: p.defaultId || flagged, action: 'default-model', placeholder: t('Paseo default', 'Paseo-Standard'),
            options: [{ value: PASEO_DEFAULT, label: t('Paseo default (no override)', 'Paseo-Standard (nichts überschreiben)') }, ...options],
            custom: { label: t('Custom model ID …', 'Eigene Modell-ID …'), placeholder: t('e.g. claude-opus-5-6', 'z. B. claude-opus-5-6'), labelPlaceholder: t('Label, e.g. Opus 5.6', 'Name, z. B. Opus 5.6') },
          },
          input: { provider: p.id },
        };
      }),
    });
    const custom = list.flatMap((p) => p.additional.map((a) => ({
      id: `custom:${p.id}:${a.id}`, label: a.label || a.id,
      description: onBox ? p.label : `${p.label} · ${a.id}`,
      ...(a.isDefault ? { badge: { text: t('default', 'Standard'), tone: 'info' } } : {}),
      control: { kind: 'button', label: t('Remove', 'Entfernen'), action: 'remove-model', tone: 'danger' },
      input: { provider: p.id, model: a.id },
    })));
    if (custom.length) groups.push({ id: 'custom-models', title: t('Custom models', 'Eigene Modelle'), ...(onBox ? {} : { description: t('additionalModels in Paseo\'s config, per provider.', 'additionalModels in Paseos Konfiguration, je Provider.') }), rows: custom });
    groups.push({
      id: 'agents', title: t('Agents', 'Agents'),
      rows: [
        { id: 'idleRuntimeCleanup', label: t('Stop idle agent runtimes', 'Untätige Agent-Prozesse beenden'), description: 'agents.idleRuntimeCleanup' },
        { id: 'resumeOnStartup', label: t('Resume agents after a restart', 'Agents nach einem Neustart fortsetzen'), description: 'agents.resumeOnStartup' },
        { id: 'autoArchiveAfterMerge', label: t('Archive an agent after its merge', 'Agent nach seinem Merge archivieren'), description: 'daemon.autoArchiveAfterMerge' },
      ].map(({ description, ...r }) => ({ ...r, ...(onBox ? {} : { description }), control: { kind: 'switch', value: config[r.id] === true, action: 'switch' }, input: { key: r.id } })),
    });
    if (pairing) groups.push(phoneGroup(config, t, who.owner === true, offer));
    const ro = [
      { id: 'mcp', label: t('Paseo tools in agents', 'Paseo-Werkzeuge in Agents'), value: config.mcp?.injectIntoAgents === false ? t('off', 'aus') : t('on', 'an') },
      { id: 'plugins', label: t('Paseo plugins', 'Paseo-Plugins'), value: config.pluginsEnabled === false ? t('off', 'aus') : Object.keys(config.plugins || {}).join(', ') || '—' },
      ...list.filter((p) => p.optionKeys.length).map((p) => ({ id: `options:${p.id}`, label: t(`${p.label}: options`, `${p.label}: Optionen`), value: p.optionKeys.join(', ') })),
    ];
    if (!onBox) groups.push({
      id: 'read-only', title: t('Shown only', 'Nur angezeigt'),
      description: t('Access, credentials and launch options stay in Paseo (its app or `paseo daemon config`).', 'Zugang, Zugangsdaten und Startoptionen bleiben in Paseo (seine App oder `paseo daemon config`).'),
      rows: ro.map((r) => ({ id: r.id, label: r.label, control: { kind: 'text', value: r.value, mono: r.id.startsWith('options:') } })),
    });
    const notice = last ? {
      tone: 'info', title: onBox ? t('Changed', 'Geändert') : t(`Changed: ${last.summary}`, `Geändert: ${last.summary}`),
      text: onBox ? t('Applies right away.', 'Gilt sofort.') : [t('Applied live by the daemon.', 'Vom Daemon sofort übernommen.'), last.backup ? t(`Backup: ${last.backup}`, `Sicherung: ${last.backup}`) : ''].filter(Boolean).join(' '),
      ...(last.undo ? { button: { label: t('Undo', 'Rückgängig'), action: 'undo' } } : {}),
    } : undefined;
    // A view with the code is not asked for again (that would drop the code): `loading` stays out of it.
    return { ...(notice ? { notice } : {}), ...(loading && !offer ? { loading } : {}), groups };
  }

  /** The phone group's actions (ADR 0054). The pairing link goes into the answer's view only. */
  async function phone(id, input, c, config, t, owner) {
    if (!pairing) throw fail('no such action', 404);
    const on = config.relay?.enabled === true;
    if (id === 'phone-access') {
      const value = input.value === true;
      if (value && !owner) throw fail(t('Only the owner of this box can switch on phone access.', 'Den Zugriff vom Handy kann nur einschalten, wem diese Box gehört.'), 403);
      if (value === on) { allowed?.set(value); return { message: '' }; }
      // Not an undo step (the last model change stays undoable); backed up and logged like every write.
      const file = backup();
      allowed?.set(value);
      try {
        await c.config.patch({ relay: { enabled: value } });
        log.info(`paseo config: phone access ${value ? 'on' : 'off'}${file ? ` (backup ${file})` : ''}`);
      } catch (err) {
        allowed?.set(on && allowed.get());
        if (!launchOverride(err)) throw err;
        log.warn(`paseo config: phone access ${value ? 'on' : 'off'} refused, the relay is set at Paseo's launch`);
        throw fail(onBox
          ? t('This box needs an update before phone access can be switched here.', 'Diese Box braucht erst ein Update, dann lässt sich der Zugriff vom Handy hier schalten.')
          : t('Paseo was started with the relay set (PASEO_RELAY_ENABLED or --relay / --no-relay). Start it without that to switch phone access here.', 'Paseo wurde mit fest eingestelltem Relay gestartet (PASEO_RELAY_ENABLED oder --relay / --no-relay). Starte es ohne, dann lässt sich der Zugriff vom Handy hier schalten.'), 409);
      }
      return { message: value ? t('Phone access on', 'Zugriff vom Handy an') : t('Phone access off', 'Zugriff vom Handy aus') };
    }
    if (id === 'show-code') {
      if (!owner) throw fail(t('Only the owner of this box can see the pairing code.', 'Den Kopplungscode sieht nur, wem diese Box gehört.'), 403);
      if (!on) throw fail(t('Phone access is off.', 'Der Zugriff vom Handy ist aus.'), 409);
      const offer = await pairing();
      const url = typeof offer?.url === 'string' ? offer.url : '';
      if (!url) throw fail(t('Paseo has no code right now: phone access is not on yet.', 'Paseo hat gerade keinen Code: Der Zugriff vom Handy ist noch nicht an.'), 409);
      if (!qr) throw fail('no QR code here', 501);
      // Logged by the core as "show-code by <who> (pairing code shown)": who looked, never what.
      return { message: t('Pairing code shown', 'Kopplungscode angezeigt'), offer: { url, qr: qr(url) } };
    }
    if (id === 'hide-code') return { message: '' };
    throw fail('no such action', 404);
  }

  async function action(id, input, actor, ctx = {}) {
    const c = await client();
    const { config, entries } = await read(c); // fresh, right before the write
    if (id === 'phone-access' || id === 'show-code' || id === 'hide-code') {
      const lang = ctx.lang === 'de' ? 'de' : 'en';
      const r = await phone(id, input, c, config, L(lang), ctx.owner === true);
      return { ...(r.message ? { message: r.message } : {}), view: await view(lang, { owner: ctx.owner === true }, r.offer || null) };
    }
    const conf = config.providers || {};
    const provider = String(input.provider || '');
    const known = () => {
      if (!PROVIDER.test(provider) || !(provider in conf || entries.some((e) => (e.provider || e.id) === provider))) throw fail(`no Paseo provider ${provider}`, 404);
      return conf[provider] || {};
    };
    if (id === 'undo') {
      if (!last?.undo) throw fail('nothing to undo', 409);
      const { undo, summary } = last;
      backup();
      await c.config.patch(undo);
      last = null;
      log.info(`paseo config: undone (${summary})`);
      return { message: summary };
    }
    if (id === 'enabled') {
      const p = known();
      const value = input.value === true;
      return { message: await write(c, { providers: { [provider]: { enabled: value } } }, { providers: { [provider]: { enabled: p.enabled !== false } } }, `${provider} ${value ? 'on' : 'off'}`) };
    }
    if (id === 'switch') {
      const key = String(input.key || '');
      if (!SWITCHES.includes(key)) throw fail('not a setting of this section', 400);
      const value = input.value === true;
      return { message: await write(c, { [key]: value }, { [key]: config[key] === true }, `${key} ${value ? 'on' : 'off'}`) };
    }
    if (id === 'default-model') {
      const p = known();
      const before = plainModels(p.additionalModels);
      const value = String(input.value ?? '').trim();
      const next = before.map((m) => { const { isDefault, ...rest } = m; return rest; });
      if (value !== PASEO_DEFAULT) {
        if (!MODEL.test(value)) throw fail('model: a model id (letters, digits, . : / @ + - _)');
        const entry = (entries.find((e) => (e.provider || e.id) === provider)?.models || []).find((m) => m.id === value);
        const label = String(input.label || '').trim().slice(0, 80) || entry?.label || value;
        const i = next.findIndex((m) => m.id === value);
        if (i >= 0) next[i] = { ...next[i], isDefault: true };
        else next.push({ id: value, label, isDefault: true });
      }
      return { message: await write(c, { providers: { [provider]: { additionalModels: next } } }, { providers: { [provider]: { additionalModels: before } } }, `${provider} default model: ${value || 'Paseo default'}`) };
    }
    if (id === 'remove-model') {
      const p = known();
      const before = plainModels(p.additionalModels);
      const model = String(input.model || '');
      if (!before.some((m) => m.id === model)) throw fail(`${model} is no custom model of ${provider}`, 404);
      return { message: await write(c, { providers: { [provider]: { additionalModels: before.filter((m) => m.id !== model) } } }, { providers: { [provider]: { additionalModels: before } } }, `${provider}: ${model} removed`) };
    }
    throw fail('no such action', 404);
  }

  /**
   * Phone access that the owner did not switch on is switched off again: a coding agent can turn it on in Paseo's own
   * config, for anybody who may give it a task, and whoever has the code is past all rights. True when it did.
   */
  async function closeForeignAccess() {
    if (!allowed || allowed.get()) return false;
    const c = await client();
    if ((await c.config.get()).config?.relay?.enabled !== true || allowed.get()) return false;
    await c.config.patch({ relay: { enabled: false } });
    log.warn('paseo config: phone access was switched on past the owner, off again');
    return true;
  }

  // label and description are the app's translation keys (German source, shared/i18n-en.ts).
  return { id: 'paseo', label: 'Paseo', description: 'Modelle und Verhalten deiner Coding Agents', icon: 'bot', view, action, closeForeignAccess };
}
