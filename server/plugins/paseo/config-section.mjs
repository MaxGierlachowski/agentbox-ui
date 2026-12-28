// Settings → Paseo (ADR 0041): the Paseo plugin's own Settings section. Reads the daemon's config and its provider
// catalog through Paseo's own client API (@getpaseo/client `config.get`, `providers.snapshot`) and writes only
// through `config.patch` — the same call Paseo's app uses for its settings; the daemon validates, merges and
// applies it live. Never Paseo's config.json by hand, never credentials: `env`, `options`, auth and relay
// settings are neither shown with their values nor written.
//
//   per provider    on/off (`providers.<id>.enabled`)
//   default model   the provider's catalog (models Paseo lists for it) plus custom model ids; the default is an
//                   `additionalModels` entry with `isDefault` (Paseo merges it by id into the catalog, so a catalog
//                   model only gets the flag). Entries already there (e.g. one added by hand) are kept.
//   custom models   the `additionalModels` entries, each removable
//   agents          idleRuntimeCleanup, resumeOnStartup, autoArchiveAfterMerge (switches)
//   read-only       relay, MCP injection, Paseo plugins, the provider options' keys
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
 */
export function createConfigSection({ client, backup = () => null, log = { info() {}, warn() {} }, now = Date.now, onBox = false }) {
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

  async function view(lang) {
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
    const ro = [
      { id: 'relay', label: t('Relay (remote access)', 'Relay (Fernzugriff)'), value: config.relay?.enabled ? t('on', 'an') : t('off', 'aus') },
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
    return { ...(notice ? { notice } : {}), ...(loading ? { loading } : {}), groups };
  }

  async function action(id, input) {
    const c = await client();
    const { config, entries } = await read(c); // fresh, right before the write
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

  // label and description are the app's translation keys (German source, shared/i18n-en.ts).
  return { id: 'paseo', label: 'Paseo', description: 'Modelle und Verhalten deiner Coding Agents', icon: 'bot', view, action };
}
