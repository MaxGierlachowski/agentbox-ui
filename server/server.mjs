#!/usr/bin/env node
// Agentbox: local web UI for Hermes sessions. Binds to 127.0.0.1 only.
//   reads   ~/.hermes/state.db (read-only) for the board and transcripts,
//   writes  through the gateway WebSocket the Hermes desktop app uses (session.create / prompt.submit),
//   pushes  live updates to the browser via Server-Sent Events.

import http from 'node:http';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { AsyncLocalStorage } from 'node:async_hooks';
import { clientIp, Limiter } from '@mxgi/app-kit/server';
import { loadConfig, PKG, ROOT } from './src/config.mjs';
import { installedVersion, isGitCheckout, startUpdateCheck } from './src/update.mjs';
import { needsBasePath, renderIndex, withBasePath } from './src/page.mjs';
import { IrohGateway } from './src/iroh.mjs';
import { t, setLang, getLang, productText } from './src/i18n.mjs';
import { Store } from './src/store.mjs';
import { emptyShell, sessionPage } from './src/session-page.mjs';
import { Board } from './src/board.mjs';
import { DEFAULT_PROJECT, Projects, projectNote } from './src/projects.mjs';
import { Labels } from './src/labels.mjs';
import { botProfiles, ensureConsultPlugin, ensureHandoff } from './src/handoff.mjs';
import { Consults, requestOf } from './src/ace-consult.mjs';
import { HermesGateway } from './src/hermes-ws.mjs';
import { Remote } from './src/remote.mjs';
import { Devices, DeviceConnections, managesDevices, ownsAccess } from './src/devices.mjs';
import { createImageResolver, real, sendFile } from './src/local-files.mjs';
import { mediaKind } from './src/media-tags.mjs';
import { attachmentHeader, createFileAccess, inlineType } from './src/file-access.mjs';
import { fileRefKeys } from '../shared/file-refs.ts';
import { ACTOR_HEADER, MISSING_RIGHT, MISSING_RIGHT_STATUS, MISSING_RIGHT_TEXT, allows, can, decodeActor, mayAssign, seesProject } from '../shared/rights.ts';
import { loadSlashMenu, noAnswer, runSlashCommand } from './src/slash-commands.mjs';
import { EVENTS, RULES, isCommand, routeOf, seesPlace, verdict } from './src/access.mjs';
import { People } from './src/people.mjs';
import { CardPeople } from './src/card-people.mjs';
import { Boxes } from './src/boxes/index.mjs';
import { createAce, wakesOf } from './src/boxes/ace.mjs';
import { handleBoxes } from './src/boxes/routes.mjs';
import { extractUpdates, splitContext, stripUpdates, wrapContext } from '../shared/item-chat.ts';
import { ArtifactIndex, KINDS as ARTIFACT_KINDS, deliveredFiles, toolFiles } from './src/artifacts.mjs';
import { Inbox } from './src/inbox.mjs';
import { Push } from './src/push.mjs';
import { parseNotify, parseSignin, readNotifyBody } from './src/notify.mjs';
import { PushGate } from './src/push-gate.mjs';
import { cachedModelOptions, modelChoice, pickerOptions } from './src/models.mjs';
import { Automations } from './src/automations.mjs';
import { authorNote, BOT_REPLY_CLOSE, BOT_REPLY_OPEN, inertRefs, limitsText, ownWords, parseUserMessage, previewOf } from './src/user-markers.mjs';
import { Settings } from './src/settings.mjs';
import { EventBus } from './src/events.mjs';
import { ACTOR as BOT_ACTOR, SystemBot, buildConversationPrompt, LATER_MINUTES, NO_REPORT, parseAction } from './src/system-bot.mjs';
import { HermesAdmin } from './src/hermes-admin.mjs';
import { changeMemory, readMemory } from './src/memory.mjs';
import { SpendMeter } from './src/spend.mjs';
import { Prices } from './src/prices.mjs';
import { readUsage } from './src/usage.mjs';
import { SubscriptionLimits } from './src/subscriptions.mjs';
import { listProfiles, profileContents, profileHome, profileHomes, PROFILE_NAME } from './src/hermes-profiles.mjs';
import { attachDocuments, checkFiles, saveDocument } from './src/documents.mjs';
import { asTyped, isCommandEntry, Outbox, queuedRow, turnRefusal, typedPart } from './src/outbox.mjs';
import { resultStatus } from './src/tool-status.mjs';
import { callsOf, callSummary } from './src/tool-calls.mjs';
import { HermesAgents } from './src/hermes-agents.mjs';
import { agentColumn, agentsBusy, isBusyState, sortAgents } from './src/agent-column.mjs';
import { agentBlock, blockKey, hermesBlock, hermesLimit, hermesRecovery, hermesRetryLimit, isLimitText, limitSentence, limitState, poolRecovery } from './src/agent-limit.mjs';
import { HermesPool } from './src/hermes-pool.mjs';
import { AgentSources } from './src/agent-sources.mjs';
import { LimitStore } from './src/limit-store.mjs';
import { Library } from './src/library/index.mjs';
import { handleLibrary } from './src/library/routes.mjs';
import { createPluginHost } from './src/plugins/host.mjs';
import { QuickChats, parseFeedCursor, profileOf, threadSummary } from './src/quick-chat.mjs';
import { Snoozes, parseUntil, wakesOn } from './src/snooze.mjs';
import { Archives, parseArchiveCursor } from './src/archive.mjs';
import { LiveStream, buildReader } from './src/live.mjs';
import { discoverTargets } from './src/library/targets.mjs';
import { TOKEN_FILE as MCP_TOKEN_FILE, ensureMcpToken, mcpAllowed, mcpBodyError } from './src/mcp-access.mjs';
import { SERVER_NAME as MCP_NAME, ensureEntries, hermesHomes, hermesRoot, selfEntry, writeDiscovery } from './src/mcp-register.mjs';
import { AceSuggestions } from './src/ace-suggestions.mjs';
import { boxReader } from './src/box-read.mjs';
import { boxHelpers } from './src/boxes/helpers.mjs';
import { BOT_TOKEN_FILE, actionOf, botAllowed, botProfileName, botSoul } from './src/system-bot-access.mjs';
import { BUDGET_KINDS, relayCheck } from './src/ace-policy.mjs';
import { AgentboxAdmin } from './src/agentbox-admin.mjs';
import { archiveBotSkill, ensureBotConfig, ensureBotSoul, ensureAceBasics, listBotSkills, memoryEntries, migrateFromMat, needsReset, readBotModel, readBotSkill, removeMemoryEntry, resetFromClone, resetLeftoverUser, setBotSkillEnabled, writeBotModel } from './src/system-bot-profile.mjs';
import { STATE_FILE as BOT_STATE_FILE, grantRecommendedOnce, grantedSources, listDataSources, shareLogins, readState as readBotState, recommended as recommendedSources, reduceBotMcp, setDataSource, setOverrides as setSourceOverrides, setTrust as setSourceTrust, writeState as writeBotState } from './src/system-bot-sources.mjs';
import { listToolsForGrant } from './src/library/probe.mjs';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const cfg = loadConfig(process.argv.slice(2));
setLang(cfg.lang);
const TOKEN = cfg.token;
const PORT = cfg.port;
const HOST = cfg.host;
const HERMES_HOME = cfg.hermesHome;
// Real paths of files that stored assistant replies attached with MEDIA:<path>; filled by mapRows().
const mediaFiles = new Set();
// Agent sources of plugins (ADR 0033) add their own roots (where their agents' attachments live) while they are on.
const resolveImage = createImageResolver({
  roots: () => [path.join(HERMES_HOME, 'cache'), ...agentSources.imageRoots(), ...cfg.imageRoots],
  tempPrefixes: () => agentSources.imageTempPrefixes(),
  files: mediaFiles,
});
// Files chats mention: file chips, MEDIA attachments of any type, preview and download (src/file-access.mjs).
const files = createFileAccess({ roots: cfg.files.roots, maxPreviewBytes: cfg.files.maxPreviewMb * 1024 * 1024, maxDownloadBytes: cfg.files.maxDownloadMb * 1024 * 1024 });
const SYSTEM_SOURCES = new Set(['cron', 'tool', 'subagent', 'oneshot', 'webhook', 'kanban', 'api_server']);

const WEB_DIST = cfg.uiDir;

const store = new Store(path.join(HERMES_HOME, 'state.db'));
// Artifacts of all chats (ADR 0044, src/artifacts.mjs): an index in our own data dir, one per Hermes profile.
const artifacts = new ArtifactIndex({ file: path.join(cfg.dataDir, 'artifacts', `${profileOf(HERMES_HOME)}.db`), store, files, source: store.path });
// Hermes' own child agents (delegate_task, terminal `hermes chat`): always there, part of the core.
const hermesAgents = new HermesAgents({ store, hermesHome: HERMES_HOME });
// Agents of other tools, registered by bundled plugins while they are on (ADR 0033, src/agent-sources.mjs).
const agentSources = new AgentSources();
// Library targets plugins add (host.library): their coding agents' own skill and MCP configs.
const libraryProviderSets = new Map(); // plugin id -> () => providers (Skills & MCPs targets)
function libraryProviders() {
  const out = {};
  for (const fn of libraryProviderSets.values()) { try { Object.assign(out, fn() || {}); } catch { /* its own */ } }
  return out;
}
const devices = new Devices(cfg.dataDir);
// Open requests per paired device: removing a device ends its streams at once (ADR 0048).
const deviceConns = new DeviceConnections();
const inbox = new Inbox(cfg.dataDir, cfg.inbox);
// The people of a box (ADR 0053), null when there is only one; whose the cards are is empty then.
const people = cfg.members ? new People(cfg.dataDir) : null;
const cardPeople = new CardPeople(cfg.dataDir);
people?.prune((id) => inbox.has(id));
/** Whose device a push goes to. Those from before there were people are the owner's. */
const holderOf = (deviceKey) => (!people ? deviceKey : deviceKey.startsWith('person:') ? deviceKey.split(':')[1] : people.list().find((p) => p.role === 'owner')?.id);
const push = cfg.push.enabled ? new Push(cfg.dataDir, { holderOf, subject: cfg.push.subject || (/^https:/.test(cfg.uiUrl) ? cfg.uiUrl : ''), fcmServiceAccount: cfg.push.fcmServiceAccount }) : null;
// Remote access (AGENTBOX_UI_REMOTE). In proxy mode (AGENTBOX_UI_AUTH=proxy) it is always off: the proxy in
// front of us (agentbox) owns remote access and device pairing.
const remote = cfg.auth === 'proxy'
  ? Object.assign(new EventEmitter(), { state: { mode: 'off', status: 'off', url: null, error: null }, start() {}, stop() {} })
  : cfg.remote === 'iroh'
    ? new IrohGateway({ port: PORT, dataDir: cfg.dataDir, iroh: cfg.iroh })
    : new Remote({ mode: cfg.remote, port: PORT, dataDir: cfg.dataDir, authKey: cfg.tailscale.authKey, hostname: cfg.tailscale.hostname });
let lastRemoteLog = '';
remote.on('state', (st) => {
  const line = `remote ${st.mode}: ${st.status}${st.url ? ` ${st.url}` : ''}${st.endpointId ? ` endpoint ${st.endpointId}` : ''}${st.relayUrl ? ` via ${st.relayUrl}` : ''}${st.loginUrl ? ` login: ${st.loginUrl}` : ''}${st.error ? ` (${st.error})` : ''}`;
  if (line !== lastRemoteLog) console.log((lastRemoteLog = line));
  broadcast('remote', remoteView());
});
const remoteView = () => ({ ...remote.state, uiUrl: cfg.uiUrl || null, auth: cfg.auth, pairingUrl: cfg.auth === 'proxy' ? cfg.pairingUrl || null : null, basePath: cfg.basePath });
// The iroh gateway admits only paired devices (plus everyone while a pairing code is open).
const syncIrohAccess = () => {
  if (cfg.remote !== 'iroh') return;
  remote.setAccess(devices.irohIds(), devices.pairingOpen());
};
setInterval(syncIrohAccess, 30000);
// After a device is gone: its push subscriptions and every open request of it (streams included) end now.
function afterRemove(id, except = null) {
  push?.removeDevice(id);
  const cut = deviceConns.cut(id, except);
  if (cut) console.log(`devices: ended ${cut} open connection(s) of ${id}`);
}
/**
 * Cancels the open pairing codes these devices minted (a removed device must not get back in through a code it
 * opened before) and tells open pairing views. The caller syncs the gateway afterwards.
 */
function cancelCodesOf(ids) {
  const gone = devices.cancelCodesOf(ids);
  for (const id of gone) broadcast('pairing', { id, status: 'cancelled' });
  if (gone.length) console.log(`devices: cancelled ${gone.length} open pairing code(s) of removed device(s)`);
  return gone;
}
/** Removes one device and everything that still lets it in; `except`: the response that is removing it. */
function removeDevice(id, { except = null, by = null } = {}) {
  const name = devices.get(id)?.name;
  if (!devices.revoke(id)) return false;
  cancelCodesOf([id]);
  afterRemove(id, except);
  syncIrohAccess();
  broadcast('devices', devices.list());
  console.log(`devices: "${name}" removed${by ? ` by ${by}` : ''}`);
  return true;
}
// A device was added: every other device learns of it, in the inbox and as a push nobody can switch off.
function announceDevice(device, by) {
  if (!device) return;
  const who = by || t('deviceAddedHost');
  const title = t('deviceAddedTitle', { name: device.name });
  inbox.add({ id: `device:${device.id}`, kind: 'automation', source: 'notify', group: 'Agentbox', status: 'ok', level: 'warn', title, text: t('deviceAddedText', { name: device.name, by: who }), body: t('deviceAddedText', { name: device.name, by: who }), sessionId: null });
  notify({ category: 'security', source: 'notify', title: 'Agentbox', body: title, tag: `device:${device.id}`, url: `#/inbox/item/${encodeURIComponent(`device:${device.id}`)}`, ttl: 86400 });
}
// What this caller may do with pairing: the policy (AGENTBOX_UI_PAIRING), whether it may mint a code here, and
// that this backend manages devices at all (older backends lack the field; the app then only lists them).
function pairingView(req, auth) {
  const policy = cfg.pairing;
  const allowed = cfg.auth !== 'proxy' && managesDevices(auth) && (policy === 'devices' || isLocal(req));
  return { manage: cfg.auth !== 'proxy' && managesDevices(auth), policy, allowed, ttlMs: 10 * 60 * 1000 };
}
const board = new Board(cfg.dataDir);
// Projects and labels (ADR 0038): projects are Hermes Projects (projects.db, written through the gateway), labels
// live in board.json. cardProject: the project a card was started in, until its session row carries the folder.
const labels = new Labels(board);
board.data.cardProject ||= {};
// Card id -> the folders its assistant was told about (projects with several folders, ADR 0051).
board.data.projectSent ||= {};
// The built-in MCP server's own token (ADR 0031, src/mcp-access.mjs): data/mcp-token, scoped to the board tools.
const MCP_TOKEN_PATH = path.join(cfg.dataDir, MCP_TOKEN_FILE);
const MCP_TOKEN = ensureMcpToken(MCP_TOKEN_PATH);
// The Chat tab's sessions (ADR 0022): marked when created, never board cards.
const quick = new QuickChats(cfg.dataDir);
// Runtime settings from the app (Settings → Ace): the default chat model and the system bot (ADR 0032).
const settings = new Settings(cfg.dataDir, { onChange: (now, before) => systemBotSettingsChanged(now, before) });
// A chat's model: the pick of the new-chat dialog, else the default from Settings, else the gateway's own.
const chatModel = (pick) => ({ ...modelChoice(settings.models.chat), ...modelChoice(pick) });
// Every source reports here (src/events.mjs); the system bot listens.
const events = new EventBus();
// The system bot's own token (ADR 0032): the board tools of its Hermes profile; its writes are its actions.
const BOT_TOKEN_PATH = path.join(cfg.dataDir, BOT_TOKEN_FILE);
const BOT_TOKEN = ensureMcpToken(BOT_TOKEN_PATH);
// The system bot itself (created further down, once the board helpers it needs exist).
let systemBot = null;
let suggestions = null; // what it suggests in the first two weeks (ADR 0050), on a box only
// Its questions to hidden helpers (ADR 0043), created with it.
let consults = null;
// Its posts in the Chat tab: feed entries of their own (quick-chat.json), no Hermes session until a reply.
const BOT_POST = 'sysbot:';
const isBotPost = (id) => typeof id === 'string' && id.startsWith(BOT_POST);
// Runs of the bot waiting for their reply: sessionId -> { text, resolve, timer }.
const botWaiters = new Map();
// The bot's own Hermes profile, <profile>-ace next to the served one (created on first use, ADR 0032).
const botProfile = { name: botProfileName(profileOf(HERMES_HOME)), home: path.join(hermesRoot(HERMES_HOME), 'profiles', botProfileName(profileOf(HERMES_HOME))), mode: 'off', error: null, failedAt: 0 };
// 0.17.0: the bot was called Mat before; its profile <profile>-mat moves to <profile>-ace once.
try {
  const rename = (from, to) => execFileSync(cfg.library.hermesBin, ['profile', 'rename', from, to], { env: { ...process.env, HERMES_HOME: hermesRoot(HERMES_HOME) }, timeout: 180000, stdio: ['ignore', 'ignore', 'pipe'] });
  if (migrateFromMat(path.join(hermesRoot(HERMES_HOME), 'profiles', botProfileName(profileOf(HERMES_HOME), 'mat')), botProfile.home, { rename, warn: (m) => console.warn(`system-bot: ${m}`) })) console.log(`system-bot: profile moved to ${botProfile.name} (Mat is now Ace)`);
} catch (err) { console.warn(`system-bot: could not move the old profile to ${botProfile.name}: ${err.message}`); }
// Ace's local Hermes administration (ADR 0037): Hermes' own CLI, fixed argv, the profile's HERMES_HOME.
const hermesAdmin = new HermesAdmin({
  bin: cfg.library.hermesBin,
  homes: () => ({ served: HERMES_HOME, own: fs.existsSync(botProfile.home) ? botProfile.home : null }),
  // Settings → Agents (ADR 0040): any profile of this Hermes home by name.
  named: (name) => profileHome(hermesRoot(HERMES_HOME), name),
  // Profile lifecycle (ADR 0042): run in the Hermes root; served, Ace's and default stay; Ace's SOUL is his Settings'.
  root: () => hermesRoot(HERMES_HOME),
  keep: () => [PROFILE, botProfile.name],
  soulLocked: () => [botProfile.name],
  backupDir: path.join(cfg.dataDir, 'profile-backups'),
});
// 0.12.1: Ace administers Agentbox itself too: settings, plugins, the served profile's skills (made on first use:
// settings, the plugin host and the library exist by then).
let agentboxAdminObj = null;
const agentboxAdmin = () => (agentboxAdminObj ||= new AgentboxAdmin({ settings, plugins, library, target: () => servedTarget(), backupDir: path.join(cfg.dataDir, 'system-bot-backups') }));
// Snoozed board cards (ADR 0026) and Chat-tab entries (ADR 0027): hidden until their time or new activity.
// A card's snooze is kept in board.json, a feed entry's in quick-chat.json; one timer for both.
const snoozes = new Snoozes([board, quick], { storeOf: (id) => (quick.has(id) ? quick : board) });
// Archived board cards (ADR 0028) and Chat-tab entries (ADR 0026), the same split: board.json / quick-chat.json.
const archives = new Archives([board, quick], { storeOf: (id) => (quick.has(id) ? quick : board) });
// The plugin host (created further down, after the gateway and the board helpers it needs).
let plugins = null;
/** The plugin item a hidden session is the own chat of (ADR 0046): { plugin, pluginName, item }, else null. */
const itemChatOf = (id) => (id && plugins?.itemChatOf ? plugins.itemChatOf(id) : null);
/** Where a tap on an item chat's notification goes: the item's detail, never a thread of its own. */
const itemChatFields = (id) => { const ic = itemChatOf(id); return ic ? { itemChat: true, plugin: ic.plugin, pluginItem: ic.item } : {}; };
const itemChatUrl = (ic) => `#/plugin:${ic.plugin}/${encodeURIComponent(ic.item)}`;
// Skills and MCP servers of every target; changes reach the clients as `library` events (they refetch).
const library = cfg.library.enabled
  ? new Library({ dataDir: cfg.dataDir, hermesHome: HERMES_HOME, providers: () => libraryProviders(), env: cfg.library.env, hermesBin: cfg.library.hermesBin, intervalS: cfg.library.intervalS, builtin: { names: [MCP_NAME], beforeScan: () => ensureMcp() } })
  : null;
const outbox = new Outbox(board);
outbox.onDelivered = (e, row) => {
  cardPeople.wrote(e.sessionId, row.id, e.by);
  // The turn of one skill says itself what was typed. A command that sent a prompt of its own (/plan), or a turn of several messages, does not.
  const partOf = (submission) => submission === e.submissionId && typedPart(e);
  if (e.typed && [row.content, asTyped(row, partOf)].some((text) => parseUserMessage(text).text !== e.typed)) (board.data.typed[e.sessionId] ||= {})[e.submissionId] = typedPart(e);
};
const gateway = new HermesGateway({ hermesHome: HERMES_HOME });
const projects = new Projects({ home: HERMES_HOME, call: (method, params) => gateway.call(method, params) });

// ---------- people (ADR 0053, src/access.mjs) ----------
// `who` is the person of a request, null when there is only one (or for Ace's tools): then everything is allowed.
const asker = new AsyncLocalStorage(); // the person behind a request that goes through a plugin
const missingRight = () => Object.assign(new Error(MISSING_RIGHT_TEXT), { status: MISSING_RIGHT_STATUS, code: MISSING_RIGHT });
const need = (who, right) => { if (who && !can(who, right)) throw missingRight(); };
const needAll = (who) => { if (who?.projects) throw missingRight(); };

/** Where a card, chat or post belongs and whose it is: null for what is no card, undefined when there is none. */
function placeOf(id) {
  if (!id) return null;
  if (isBotPost(id)) return quick.has(id) ? placeOf(quick.get(id).bot?.cardId) ?? null : undefined;
  if (id.startsWith('draft:')) return board.data.drafts[id] ? { ...placeFields(id, null), ...cardPeople.of(id) } : undefined;
  if (systemBot?.isOwn(id) || consults?.owns(id)) return null;
  const ic = itemChatOf(id);
  if (ic) return { plugin: ic.plugin, ...cardPeople.of(id) };
  const root = rootOf(id); // an agent's own session belongs to the chat that started it
  const row = store.folderOf(root);
  return row ? { ...placeFields(root, row.cwd), ...cardPeople.of(root) } : undefined;
}
function placeOfAgent(id) {
  const parent = hermesAgents.index.get(id)?.parent;
  if (parent) return placeOf(parent);
  const src = agentSources.owner(id);
  if (!src) return id.startsWith('hermes:') ? null : undefined;
  return placeOf([...(src.sessions?.() || [])].find((sid) => src.agentsFor(sid).some((a) => a.id === id)));
}
function placeOfMedia(dir) {
  const id = [...Object.keys(board.data.media), ...Object.keys(board.data.drafts)].find((x) => board.mediaName(x) === dir);
  return id ? placeOf(id) ?? null : null;
}
const placeOfKind = (kind, id) => (kind === 'agent' ? placeOfAgent(id) : kind === 'media' ? placeOfMedia(id) : placeOf(id));
/** Whether a person sees this card. Most see every project: no look at the card then. */
function sees(who, id) {
  if (!who) return true;
  if (who.projects === null && !itemChatOf(id)) return can(who, 'board.view');
  const place = placeOf(id);
  return place !== undefined && seesPlace(who, place);
}
const mayChange = (who, id) => !who || RULES.change(who, placeOf(id) ?? null);
/** For lists: undefined (no filter) for everybody who sees all projects. */
const only = (who) => (who?.projects ? (id) => sees(who, id) : undefined);

/** The project of something new: the wanted one, else the default, else the person's first. */
function projectFor(who, wanted) {
  const project = typeof wanted === 'string' && wanted ? wanted : null;
  if (!who || seesProject(who, project || DEFAULT_PROJECT)) return project || DEFAULT_PROJECT;
  if (project) throw Object.assign(new Error('unknown project'), { status: 404 });
  if (!who.projects.length) throw missingRight();
  return who.projects[0];
}

// Files of a transcript are asked for by their path alone (/api/file, /api/hermes-file): the chats that name a path.
const pathChats = new Map();
function rememberPaths(id) {
  if (!people?.list().some((p) => p.projects)) return;
  for (const key of sessionRefs(id)?.keys() || []) {
    if (!pathChats.has(key)) pathChats.set(key, new Set());
    pathChats.get(key).add(id);
  }
}
const seesPath = (who, file) => !who?.projects || [...(pathChats.get(file) || pathChats.get(String(file).replace(/^file:\/\//, '')) || [])].some((id) => sees(who, id));

/** Who did something, for the history of a card (null without people: nothing is kept). */
const byOf = (who) => (!people ? null : who ? { kind: 'person', id: who.id, name: who.name } : { kind: 'ace', id: null, name: settings.systemBot.name });
const byAutomation = () => (people ? { kind: 'automation', id: null, name: 'Agentbox' } : null);

/** Ace learns who writes, and what this person may not do: he must not do it for them. */
function noteOf(who) {
  if (!who || (who.role === 'owner' && !people.several())) return '';
  const names = who.projects?.map((id) => (id === DEFAULT_PROJECT ? 'Default' : projects.get(id)?.name)).filter(Boolean);
  return limitsText(who.rights, names || null, { boxes: cfg.boxes });
}
const namesWriter = (who) => !!who && (who.role !== 'owner' || people.several());

// Whose words the running turn of a chat works on. A message that waits for its own turn does not count yet.
const turns = new Map(); // sessionId -> Set of ids
function joinTurn(id, who, { running }) {
  // What Ace sends on his own account is still for whoever he works for right now.
  const ids = who ? [who.id] : people ? askingPeople() : [];
  if (!who) cardPeople.sentFor(id, ids);
  const before = running ? turns.get(id) || [cardPeople.lastWriter(id)] : [];
  turns.set(id, new Set([...before, ...ids]));
}
/** The turn is over: the next one works on what waited. */
function nextTurn(id) {
  const waiting = outbox.forSession(id).filter((e) => e.by && e.status !== 'failed' && e.status !== 'lost').map((e) => e.by);
  if (waiting.length) turns.set(id, new Set(waiting)); else turns.delete(id);
}
/** Everybody whose words Ace, or an agent he started, works on right now. The box lets him do only what all of them may. */
function askingPeople() {
  const ids = [];
  for (const [id, lv] of live) if (lv.running) ids.push(...(turns.get(id) || [cardPeople.lastWriter(id)]));
  const started = new Set([...agentSources.list().flatMap((s) => [...(s.sessions?.() || [])]), ...childWatch.keys()]);
  for (const id of started) if (agentsBusy(agentsFor(id))) ids.push(...cardPeople.writers(id));
  if (systemBot?.running?.convo) ids.push(systemBot.convo(systemBot.running.convo)?.messages.findLast((m) => m.role === 'user')?.by);
  return [...new Set(ids.filter(Boolean))].sort();
}

/** What a person's app gets of a live event (EVENTS in src/access.mjs), undefined for nothing. */
function eventFor(personId, event, data) {
  if (event === 'ping') return data;
  const who = people.active(personId);
  const rule = who && EVENTS[event];
  if (!rule) return undefined;
  if (rule === 'id') return !data.id || sees(who, data.id) ? data : undefined;
  if (rule !== 'own') return allows(who, rule) ? data : undefined;
  if (event === 'inbox-read') return data.person === who.id ? { ids: data.ids } : undefined;
  if (!can(who, event === 'artifacts' ? 'files.view' : 'board.view')) return undefined;
  switch (event) {
    case 'places': return placesView(who);
    case 'artifacts': return { ...data, ids: data.ids.filter((id) => sees(who, id)) };
    case 'inbox': return inboxView(who);
    case 'boxes': return boxes.event(who, data);
    case 'inbox-item': return concerns(who, data) ? itemFor(who, data) : undefined;
    case 'board-archive': return { count: archives.count(board, only(who)) };
    default: return undefined;
  }
}

let boxes = null; // the questions of connected boxes, null while that is switched off

// ---------- live state from gateway events ----------
const live = new Map(); // sessionId -> { running, activity, prompts: Map<prompt_id, prompt>, generation, at }
/** Whether a turn of this chat runs now (the gateway's last word). */
const turnRuns = (id) => !!live.get(id)?.running;
const getLive = (id) => {
  if (!live.has(id)) live.set(id, { running: undefined, activity: '', prompts: new Map(), generation: null, at: 0 });
  return live.get(id);
};

// Pending approval/clarify prompts as the board shows them (shape of CanonicalPendingPrompt).
function promptView(p) {
  return {
    promptId: p.prompt_id,
    kind: p.kind,
    generation: p.execution_generation,
    command: p.command || null,
    description: p.description || null,
    question: p.question || null,
    choices: Array.isArray(p.choices) ? p.choices : [],
    multiSelect: !!p.multi_select,
    edit: p.edit || null,
    timeoutS: p.timeout_s ?? null,
    at: p.at || Date.now(),
  };
}
function setPrompts(id, prompts) {
  const lv = getLive(id);
  lv.prompts = new Map((prompts || []).filter((p) => p?.prompt_id && (p.kind === 'approval' || p.kind === 'clarify')).map((p) => [p.prompt_id, { ...p, at: Date.now() }]));
}

const plain = (s) => String(s ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`|^#+\s|^\s*[-*]\s/gm, '');
const clip = (s, n) => {
  const t = plain(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// First prompt as the card shows it: the user's own words, or the title of a delivered event.
function cleanPrompt(text) {
  const p = previewOf(text);
  return p.event ? p.text : p.text.replace(/^"|"$/g, '').trim();
}

// Latest user row is a delivered event (webhook, cron, background notice) newer than the last reply.
function eventActivity(row) {
  if (!row.last_user || (row.last_user_id ?? 0) <= (row.last_assistant_id ?? 0)) return '';
  const p = previewOf(row.last_user, { kind: row.last_user_kind });
  return p.event ? `🔔 ${p.route ? `${p.route}: ` : ''}${p.text}` : '';
}

function columnFor(row, lv, src) {
  if (row.archived) return 'done';
  if (lv?.prompts?.size) return 'waiting';
  const running = lv?.running === true || ((row.admitted || row.leased) && lv?.running !== false);
  if (running) return 'doing';
  if (SYSTEM_SOURCES.has(src) && src !== 'kanban') {
    // Cron/oneshot runs stamp ended_at when they finish; until then the run is in flight.
    if (!row.ended_at && row.message_count > 0 && Date.now() / 1000 - (row.last_activity_at || row.started_at) < 1800) return 'doing';
    if (!row.ended_at && !row.message_count && Date.now() / 1000 - row.started_at < 90) return 'doing';
    return 'done';
  }
  if (!row.last_msg_id) return 'new';
  if (isCronMirror(row)) return 'done';
  // Interactive sessions never go to Done by themselves: only the user moves them there.
  return 'waiting';
}

// Slack sessions that only carry a cron job's delivery (no conversation of their own).
const isCronMirror = (row) => /^\[Cron delivery/.test(row.first_prompt || '');

function sourceLabel(row) {
  if (quick.has(row.id)) return 'chat';
  if (board.data.created[row.id]) return 'kanban';
  if (row.created_source === 'desktop' || row.source === 'gui' || row.source === 'local') return 'desktop';
  return row.source;
}

// ---------- agents of a chat: Hermes' own children and those of agent sources (ADR 0033) ----------
// Lineage: links are kept under the root session (parent_session_id chain), the one the board shows.
const roots = new Map(); // sessionId -> root id (known sessions only; parents never change)
function rootOf(id) {
  if (roots.has(id)) return roots.get(id);
  const r = store.rootOf(id);
  if (r) roots.set(id, r);
  return r || id;
}
const knownSession = (id) => roots.has(id) || (rootOf(id), roots.has(id));
// A follow-up turn on its way (ADR 0019): a source says a helper finished and Hermes has not started the turn
// with its result yet, so the card stays in Doing.
const wakeFor = (row, lv) => agentSources.wake(row.id, Math.max(row.last_activity_at || 0, (lv?.at || 0) / 1000));
// All agents of a chat: those of the agent sources and Hermes' own children.
const agentsFor = (sessionId) => sortAgents([...agentSources.agentsFor(sessionId), ...hermesAgents.agentsFor(sessionId)]);
// Chats with a running Hermes child: re-checked on a timer (a process can end without a state.db write,
// and profile databases are not part of the poll).
const childWatch = new Map(); // chat id -> signature of its children's states

// Rows that never held a message (cron ticks, chats other Hermes clients opened): src/session-page.mjs.
const isEmptyShell = (row) => emptyShell(row, { systemSources: SYSTEM_SOURCES, ours: !!board.data.created[row.id] || quick.has(row.id) });

// ---------- usage limits (src/agent-limit.mjs, docs/features.md "Usage limits", ADR 0021) ----------
const LIMIT_OPTS = { grace: cfg.limits.grace };
// Hermes' own last-turn limits and the continuations sent (one per limit), across restarts.
const limitStore = new LimitStore(cfg.dataDir);
const hermesPool = new HermesPool({ hermesHome: HERMES_HOME });
// What a continuation says. To an agent of a source: carry on (its chat keeps the whole context). To Hermes
// (its own limit, or an agent its source cannot continue directly): a marked notice turn
// (src/user-markers.mjs shows it as an event, not as the user's words).
function hermesContinue(block) {
  if (block.source === 'hermes') return '[Agentbox UI: usage limit over]\nThe usage limit that stopped your last turn is over. Continue where you left off.';
  const text = agentSources.limits(block.provider)?.hermesText?.(block) || `Agent "${block.agentTitle}" (${block.agentId}) stopped on a usage limit; its account is free again. Continue it.`;
  return `[Agentbox UI: usage limit over]\n${text}`;
}
const continuing = new Set();
/**
 * Continues blocked work once (the record is written before sending): an agent directly through its source,
 * Hermes' own limit (or an agent its source cannot reach) through a turn of the chat. A failed send is not
 * retried another way.
 */
async function continueWork(sessionId, block, key) {
  if (continuing.has(key) || limitStore.resume(key) || block.archived) return;
  continuing.add(key);
  const lim = block.source === 'agent' ? agentSources.limits(block.provider) : null;
  const direct = !!lim?.canContinue?.();
  limitStore.markResume(key, { how: direct ? block.provider : 'hermes', sessionId, agentId: block.agentId });
  try {
    if (direct) await lim.continueAgent(block.agentId);
    else {
      const lv = getLive(sessionId);
      await gateway.submit(sessionId, { text: hermesContinue(block) });
      lv.running = true; lv.activity = t('started'); lv.at = Date.now();
    }
    limitStore.updateResume(key, { ok: true });
    console.log(`limit: continued ${block.source === 'hermes' ? `chat ${sessionId.slice(0, 8)}` : `agent ${block.agentId.slice(0, 8)}`} (usage limit over)`);
  } catch (err) {
    limitStore.updateResume(key, { ok: false, error: clip(err.message, 200) });
    console.warn(`limit: continuing ${sessionId.slice(0, 8)} failed: ${err.message}`);
  } finally {
    continuing.delete(key);
    pushCard(sessionId);
  }
}

// Cards with a limit: re-checked while it lasts (the pool, the clock and Hermes' auth.json decide when it
// is over). sessionId -> { at: next check (unix s), hermes: whether it waits for Hermes' credentials }
const limitCards = new Map();
function limitFor(row, agents, lv, { done = false, wake = false } = {}) {
  const sessionId = row.id;
  const now = Date.now() / 1000;
  let limit = null;
  if (!done) {
    const texts = new Map();
    for (const a of agents) {
      if (a.provider === 'hermes') continue;
      const x = agentSources.limits(a.provider)?.limitTextOf?.(a);
      if (x) texts.set(a.id, x);
    }
    const candidates = agents.some((a) => a.provider !== 'hermes' && (isLimitText(a.lastError) || texts.has(a.id)));
    let block = candidates ? agentBlock({ agents, now, opts: LIMIT_OPTS, limitTextOf: (id) => texts.get(id) || null, chatActivity: Math.max(row.last_activity_at || 0, (lv?.at || 0) / 1000) }) : null;
    let recovery = null;
    if (block) {
      const lim = agentSources.limits(block.provider);
      recovery = poolRecovery(block, lim?.pool?.() || [], { now, poolAt: lim?.poolAt?.() || 0, opts: LIMIT_OPTS });
    }
    else if (lv?.running && lv.retryLimit) {
      // Hermes waits inside its running turn for a rate limit: blocked; the turn goes on by itself.
      const r = lv.retryLimit;
      block = { source: 'hermes', agentId: null, agentTitle: 'Ace', account: null, archived: false, since: r.at, resetAt: r.resetAt, text: r.text };
      recovery = { recovered: false, resetAt: r.resetAt };
    } else {
      block = hermesBlock(limitStore.hermesLimit(sessionId), { now, running: !!lv?.running, opts: LIMIT_OPTS });
      if (block) recovery = hermesRecovery(block, hermesPool.credentials(block.provider), { now, opts: LIMIT_OPTS });
    }
    if (block) {
      const key = blockKey(block, sessionId);
      const canResume = cfg.limits.resume && !lv?.retryLimit && !block.archived && (block.source === 'agent' && agentSources.limits(block.provider)?.canContinue?.() ? true : gateway.connected);
      const previous = limitStore.previous(block.source === 'agent' ? { agentId: block.agentId } : { sessionId });
      const st = limitState({ block, recovery, resume: limitStore.resume(key), previous, canResume, busy: sessionRunning(sessionId, row) || wake, now, opts: LIMIT_OPTS });
      limit = st.limit;
      if (st.resume) continueWork(sessionId, block, key);
    }
    if (limit) limitCards.set(sessionId, { at: now + (limit.resetAt && limit.resetAt > now ? Math.min(60, limit.resetAt - now + 1) : 60), hermes: block.source === 'hermes' });
  }
  if (!limit) limitCards.delete(sessionId);
  return limit;
}
// A source's account pool changed: cards with a limit look again.
const limitsChanged = () => { for (const sid of limitCards.keys()) pushCard(sid); };
// A limit ends by time (reset, Hermes' credentials, the resume timeout) and by the pool: re-check.
setInterval(() => {
  const now = Date.now() / 1000;
  for (const [sid, c] of limitCards) if (now >= c.at) pushCard(sid);
  if (limitCards.size) for (const src of agentSources.list()) { try { src.limits?.pool?.(); } catch { /* its own */ } }
}, 15_000).unref?.();

function toCard(row) {
  const lv = live.get(row.id);
  const src = sourceLabel(row);
  let column = columnFor(row, lv, src);
  const autoColumn = column;
  const ov = board.data.overrides[row.id];
  // Done sticks until the user writes again (new user message); other manual columns until any new message.
  const overridden = ov && (ov.column === 'done'
    ? (row.last_user_id ?? 0) <= (ov.userMsgId ?? ov.msgId) && !(lv?.running && lv.at > ov.at)
    : (row.last_msg_id ?? 0) <= ov.msgId);
  if (overridden) column = ov.column;
  const pending = lv?.prompts?.size ? [...lv.prompts.values()].map(promptView) : [];
  // N6: Hermes is done, but agents it started or steers are still at work -> Doing, not Waiting
  // (src/agent-column.mjs; agents of the sources and Hermes' own subagents / terminal runs alike).
  // A source may add the account an agent runs on (account; poolAccount: its id in the source's account pool).
  const agents = agentsFor(row.id).map((a) => (a.provider === 'hermes' ? a : agentSources.limits(a.provider)?.decorate?.(a) || a));
  const kids = agents.filter((a) => a.provider === 'hermes');
  if (kids.some((a) => a.state === 'running')) childWatch.set(row.id, kids.map((a) => `${a.id}=${a.state}`).join(','));
  else childWatch.delete(row.id);
  const wake = !SYSTEM_SOURCES.has(row.source) && wakeFor(row, lv);
  // Usage limit (src/agent-limit.mjs): an agent of the chat, or Hermes itself, is blocked by a limit.
  // Moved to Done by the user: neither shown nor continued.
  const limit = SYSTEM_SOURCES.has(row.source) ? null : limitFor(row, agents, lv, { done: !!overridden && column === 'done', wake });
  const ac = agentColumn({ autoColumn, column, overridden: !!overridden, pending: pending.length, system: SYSTEM_SOURCES.has(row.source), agents, limit, wake, t });
  column = ac.column;
  const agentNote = ac.note;
  const asks = boxes?.asksOf(row.id);
  let activity = '';
  if (pending.length) {
    const p = pending[0];
    activity = p.kind === 'approval' ? t('approvalNeeded', { what: p.description || p.command }) : t('question', { what: p.question });
  } else if (agentNote && autoColumn === 'waiting') activity = limit ? `⏳ ${agentNote}` : agentNote;
  else if (limit && autoColumn === 'doing') activity = `⏳ ${agentNote || t('limitNote', { title: limit.agentTitle })}`;
  else if (autoColumn === 'doing') activity = lv?.activity || row.last_activity_description || (row.message_count ? t('working') : t('starting'));
  else if (eventActivity(row)) activity = eventActivity(row);
  else if (row.last_assistant) activity = `💬 ${clip(deliveredFiles(row.last_assistant).text, 180)}`;
  else if (row.last_activity_description) activity = row.last_activity_description;
  const ic = itemChatOf(row.id);
  // An item's own chat (ADR 0046): its first prompt carries the item's context; its answers may hold update blocks.
  // Until the first message is in the transcript (or when it never got there) the outbox has it.
  const first = row.first_prompt || outbox.forSession(row.id)[0]?.text || '';
  const prompt = cleanPrompt(ic ? splitContext(first).text : first);
  if (ic && activity.startsWith('💬')) activity = `💬 ${clip(stripUpdates(deliveredFiles(row.last_assistant || '').text), 180)}`;
  const running = autoColumn === 'doing' || ((!!agentNote || wake || !!limit) && column === 'doing');
  // Snoozed or archived (ADR 0026, 0028): new activity brings the card / feed entry back before its time.
  const latest = { lastMsgId: row.last_msg_id ?? 0, running, needsYou: pending.length > 0 || agents.some((a) => a.pendingPermissions?.length) };
  if (wakesOn(snoozes.get(row.id), latest)) snoozes.wake(row.id, 'activity');
  if (wakesOn(archives.get(row.id), latest)) archives.unarchive(row.id);
  return {
    id: row.id,
    title: row.title || clip(prompt, 70) || t('newSession'),
    source: src,
    system: (SYSTEM_SOURCES.has(row.source) || isCronMirror(row)) && !board.data.created[row.id],
    column,
    autoColumn,
    override: !!overridden,
    running,
    agentNote,
    ...(limit ? { limit } : {}),
    agents: agentChips(agents),
    activity: clip(activity, 220),
    initialPrompt: clip(prompt, 400),
    createdAt: row.started_at,
    updatedAt: Math.max(row.last_activity_at || row.started_at || 0, (lv?.at || 0) / 1000),
    messageCount: row.message_count,
    test: !!board.data.test[row.id] || /^TEST\b/.test(row.title || ''),
    pending,
    ...snoozeFields(row.id),
    ...(archives.get(row.id) ? { archivedAt: archives.get(row.id).at } : {}),
    ...(quick.has(row.id) ? { quick: true } : {}),
    ...(ic ? { itemChat: { plugin: ic.plugin, item: ic.item } } : {}),
    // Delivered artifacts of the chat (ADR 0044): the count on its header button, no request per card.
    ...(artifacts.countFor(row.id) ? { artifacts: artifacts.countFor(row.id) } : {}),
    ...placeFields(row.id, row.cwd),
    ...cardPeople.of(row.id),
    ...(asks ? { asks } : {}),
  };
}

/** The card's project (ADR 0038: by its folder, else where it was started) and label. */
function placeFields(id, cwd) {
  // The folder decides once the row has one; before that (a draft, an older Hermes) the project it was started in.
  const started = board.data.cardProject[id] || board.data.drafts[id]?.project;
  const project = cwd ? projects.forPath(cwd) : (started && projects.get(started) ? started : DEFAULT_PROJECT);
  const label = board.data.cardLabels[id];
  return { project, ...(label && labels.get(label) ? { label } : {}) };
}

// ---------- projects and labels (ADR 0038) ----------
// What the app needs to show both: the projects (Hermes Projects; `supported` false on a Hermes without them),
// every label, the Hermes profiles a label can name, and whether the handoff to them is wired (src/handoff.mjs).
let handoffState = { status: 'off' };
function placesView(who = null) {
  const list = projects.list().map(({ id, name, color, folder, folders }) => ({ id, name, color, folder, folders }));
  const mine = (id) => !who || seesProject(who, id);
  return {
    supported: fs.existsSync(path.join(HERMES_HOME, 'projects.db')) || gateway.connected,
    projects: [{ id: DEFAULT_PROJECT, name: 'Default', color: null, folder: null, folders: [] }, ...list].filter((x) => mine(x.id)),
    labels: labels.list().filter((l) => mine(l.project)),
    profiles: botProfiles(hermesRoot(HERMES_HOME), [botProfile.name, profileOf(HERMES_HOME)]),
    handoff: handoffState,
  };
}
// What the clients know of the projects. The box adds its cloned repositories as projects past this server, so a
// change is also looked for (list() only reads again when the file changed).
let sentProjects = JSON.stringify(projects.list());
function broadcastPlaces() {
  sentProjects = JSON.stringify(projects.list());
  broadcast('places', placesView());
}
setInterval(() => {
  if (JSON.stringify(projects.list()) === sentProjects) return;
  broadcastPlaces();
  broadcast('reload', { board: true }); // chats in a new project's folder belong to it from now on
}, 1500).unref();
// Labels changed: tell the clients, and bring the delegation backend's profile list up to date (one run at a time).
let handoffRun = Promise.resolve();
function labelsChanged() {
  broadcastPlaces();
  handoffRun = handoffRun.then(wireHandoff);
}
async function wireHandoff() {
  try {
    const r = await ensureHandoff({ home: HERMES_HOME, profiles: labels.profiles(), run: (args) => hermesAdmin.run('served', args) });
    if (r.status === 'error') console.warn(`labels: delegation backend not wired: ${r.error}`);
    else if (r.status === 'other-backend') console.warn(`labels: delegation.backend is ${r.backend}; bot labels need agentbox-labels`);
    else if (r.changed) console.log('labels: delegation backend agentbox-labels wired');
    const next = { status: r.status, ...(r.error ? { error: r.error } : {}), ...(r.backend ? { backend: r.backend } : {}) };
    if (JSON.stringify(next) !== JSON.stringify(handoffState)) { handoffState = next; broadcastPlaces(); }
  } catch (err) { console.warn(`labels: ${err.message}`); }
}

/** Projects were joined (ADR 0051): what this server keeps for the others now belongs to the one they are part of. */
function movePlaces(from, to) {
  labels.moveProject(from, to);
  for (const [id, p] of Object.entries(board.data.cardProject)) if (p === from) board.data.cardProject[id] = to;
  for (const d of Object.values(board.data.drafts)) if (d.project === from) d.project = to;
  board.save();
  if (settings.systemBot.project === from) settings.update({ systemBot: { project: to } });
}

/** The folders of a card's project when there are several, once per card and again after they changed. */
function foldersNote(id, cwd) {
  const p = projects.get(placeFields(id, cwd).project);
  if (!p || p.folders.length < 2) return null;
  const key = p.folders.join('\n');
  return board.data.projectSent[id] === key ? null : { key, text: projectNote(p, cwd || p.folder) };
}

/** A label for a new card: it must exist and belong to the card's project. */
function checkLabel(id, project) {
  const l = labels.get(id);
  if (!l) throw Object.assign(new Error('unknown label'), { status: 404 });
  if (l.project !== (project || DEFAULT_PROJECT)) throw Object.assign(new Error('the label belongs to another project'), { status: 400 });
}

/** snoozedUntil while a card is snoozed, returnedAt once it came back (until it is opened). */
function snoozeFields(id) {
  const s = snoozes.get(id);
  if (s) return { snoozedUntil: s.until };
  const r = snoozes.returned(id);
  return r ? { returnedAt: r.at } : {};
}

const agentChips = (agents) => agents.map(({ id, title, state, status, rel, account, kind, archived, pendingPermissions, createdAt, updatedAt, provider, providerLabel, match, via, successorOf, predecessorTitle, backgroundTasks }) => ({ id, title, state, status, rel, account, kind, archived, pendingCount: pendingPermissions?.length || 0, createdAt, updatedAt, provider, ...(providerLabel ? { providerLabel } : {}), ...(provider === 'hermes' ? { match } : {}), ...(via && via !== 'transcript' ? { via } : {}), ...(successorOf ? { successorOf, predecessorTitle } : {}), ...(backgroundTasks ? { backgroundTasks } : {}) }));

function draftCard(d) {
  const agents = board.data.workspaces[d.id] ? agentSources.agentsFor(d.id) : [];
  const { column, note } = agentColumn({ autoColumn: 'waiting', column: 'new', agents, t });
  return {
    id: d.id,
    title: d.title || clip(d.text, 70) || t('newTask'),
    source: 'kanban',
    system: false,
    column,
    autoColumn: column,
    override: false,
    running: false,
    draft: true,
    activity: note || t('draftNotStarted'),
    initialPrompt: clip(d.text || (d.audio ? t('voiceMessage') : ''), 400),
    createdAt: d.createdAt,
    updatedAt: d.createdAt,
    messageCount: 0,
    test: !!d.test,
    ...(d.model ? { model: d.model } : {}),
    pending: [],
    agents: agentChips(agents),
    agentNote: note,
    ...snoozeFields(d.id),
    ...placeFields(d.id, null),
    ...cardPeople.of(d.id),
  };
}

function cardById(id) {
  if (systemBot?.isOwn(id)) return null; // the system bot's own runs are never cards (ADR 0032)
  if (isBotPost(id)) return quick.has(id) ? botPostItem(id) : null;
  if (id.startsWith('draft:')) return board.data.drafts[id] ? draftCard(board.data.drafts[id]) : null;
  const row = store.getSession(id);
  return row && !isEmptyShell(row) ? toCard(row) : null;
}

// ---------- SSE ----------
// hello (bootId, build) on connect and a ping every 15 s: clients detect dead streams and resync (src/live.mjs).
// How this backend gets updates: agentbox runs it behind its proxy, a git checkout updates with
// `agentbox-ui update` (ADR 0039), anything else (tarball, desktop app) through its installer.
const install = cfg.auth === 'proxy' ? 'agentbox' : isGitCheckout(ROOT) ? 'git' : 'other';
const sse = new LiveStream({ build: cfg.ui ? buildReader(WEB_DIST) : () => null, about: { version: installedVersion(PKG), install, ...(cfg.boxes && { boxes: true, ...(cfg.boxesSelf && { boxesSelf: true }) }) } });
function broadcast(event, data) { sse.broadcast(event, data, (person, d) => eventFor(person, event, d)); }
// A board card as `session`; a Chat-tab session as `quick`, with its thread line, never on the board (ADR 0022).
// An item's own chat (ADR 0046) as `item-chat`: only the item's detail shows it (clients that do not know the event ignore it).
const emitCard = (card) => {
  chatToPlugin(card);
  if (card.itemChat) return broadcast('item-chat', card);
  return card.quick ? broadcast('quick', quickItem(card)) : broadcast('session', card);
};
/** The text of the chat's last assistant message (a plugin's summary comment, hermes.chat.events). */
function lastAssistantText(id) {
  const rows = store.messages(id);
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].role === 'assistant' && String(rows[i].content || '').trim()) return String(rows[i].content);
  return '';
}
// A chat a plugin opened (ctx.hermes.chat): the plugin hears when it moves column, finishes a turn or is archived
// (ADR 0030). Board cards only; a plugin's chat is never a Chat-tab entry (ADR 0022).
function chatToPlugin(card) {
  if (!card || card.quick || card.draft || card.system || !plugins?.ownsChat(card.id)) return;
  const busy = card.running || card.pending.length > 0 || agentsBusy(card.agents) || !!card.limit;
  // An item's chat: the answer's update blocks for the plugin (shared/item-chat.ts), and a turn's error.
  const lv = card.itemChat ? live.get(card.id) : null;
  const error = lv?.error && Date.now() - lv.error.at < 120000 ? lv.error.text : undefined;
  plugins.chatSeen({ sessionId: card.id, column: card.column, running: busy, archived: !!card.archivedAt, title: card.title, lastAssistantText: () => lastAssistantText(card.id),
    ...(card.itemChat ? { updates: () => extractUpdates(lastAssistantText(card.id)).blocks, error } : {}) })
    .catch((err) => console.warn(`plugins: chat event: ${err.message}`));
}
const pushTimers = new Map();
// Cards whose column only changes with time (cron shells that never ran, idle -> done) get re-checked.
const timeWatch = new Map(); // id -> last pushed column
// A cron run in flight, or an empty chat that may turn into a shell (isEmptyShell) and must then leave the board.
const timedCard = (card) => (card.autoColumn === 'doing' && card.system) || (card.autoColumn === 'new' && !card.messageCount && !card.draft);
function pushCard(id, now = false) {
  const send = () => {
    pushTimers.delete(id);
    const card = cardById(id);
    if (card) {
      observeCard(card);
      // A Chat-tab session goes to the feed only, with its thread line (ADR 0022).
      emitCard(card);
      if (timedCard(card)) timeWatch.set(id, card.column);
    } else if (timeWatch.has(id)) {
      timeWatch.delete(id);
      broadcast('removed', { id });
    }
  };
  if (now) { clearTimeout(pushTimers.get(id)); send(); return; }
  if (!pushTimers.has(id)) pushTimers.set(id, setTimeout(send, 350));
}

gateway.on('status', (ok) => { console.log(`gateway ${ok ? 'connected' : 'disconnected'}`); broadcast('gateway', { connected: ok }); });
gateway.on('log', (m) => console.log(m));
gateway.on('event', (ev) => {
  const id = ev.session_id;
  if (ev.type === 'sessions.changed') { poll(); return; }
  if (!id) return;
  // A hidden helper of the system bot (ADR 0043): its approvals reach the user, nothing else of it shows anywhere.
  if (consults?.owns(id) && !botWaiters.has(id)) { consultGatewayEvent(id, ev); return; }
  // The system bot's own runs: never a card, never in the inbox; their reply goes to the bot (ADR 0032).
  if (systemBot?.isOwn(id) || botWaiters.has(id)) { botGatewayEvent(id, ev); return; }
  const lv = getLive(id);
  const p = ev.payload || {};
  lv.at = Date.now();
  if (ev.execution_generation != null) lv.generation = ev.execution_generation;
  switch (ev.type) {
    case 'message.start':
      lv.running = true; lv.activity = t('thinking'); lv.retryLimit = null; break;
    case 'reasoning.delta':
      lv.running = true; if (!/^🔧/.test(lv.activity)) lv.activity = t('thinking'); break;
    case 'thinking.delta':
    case 'status.update': {
      // Hermes waits inside the turn for a rate limit ("rate limited — resets in …, retrying"): blocked.
      const r = hermesRetryLimit(p.text);
      if (!r) { if (ev.type === 'thinking.delta') return; break; }
      lv.running = true; lv.retryLimit = r; lv.activity = `⏳ ${clip(r.text, 160)}`;
      break;
    }
    case 'message.delta':
      lv.running = true; lv.activity = t('writing'); lv.retryLimit = null;
      if (p.text) broadcast('delta', { id, text: p.text });
      break;
    case 'tool.start':
      lv.running = true; lv.retryLimit = null;
      lv.activity = `🔧 ${p.name}${p.preview ? `: ${clip(p.preview, 140)}` : ''}`;
      broadcast('message', { id, message: { role: 'tool', toolName: p.name, summary: clip(p.preview, 140), text: '', ts: Date.now() / 1000, live: true, status: 'running', ...(p.tool_id ? { callId: String(p.tool_id) } : {}) } });
      break;
    case 'tool.complete':
      lv.activity = `✓ ${p.name}${p.summary ? `: ${clip(p.summary, 140)}` : ''}`; break;
    case 'message.complete':
      lv.running = false; lv.activity = p.error ? `⚠️ ${clip(p.error, 160)}` : '';
      lv.error = p.error ? { at: Date.now(), text: clip(p.error, 300) } : null;
      lv.refusal = turnRefusal(p);
      reconcileOutbox(id);
      nextTurn(id);
      lv.retryLimit = null;
      // Hermes' own credentials all hit a limit (it rotates within its pool and retries before a turn
      // fails); a turn without one ends it. Stored: the gateway does not replay it after a restart.
      limitStore.setHermesLimit(id, hermesLimit(p));
      for (const k of lv.prompts.keys()) settledElsewhere(k, 'expired');
      lv.prompts.clear(); // a finished turn has no open prompts (late *.settled may never come)
      pushInbox();
      setTimeout(() => { broadcast('reload', { id, final: true }); pushCard(id, true); }, 300);
      return;
    case 'approval.request':
    case 'clarify.request':
      if (p.prompt_id) {
        const pr = { kind: ev.type.split('.')[0], ...p, at: Date.now() };
        lv.prompts.set(p.prompt_id, pr);
        recordRequest(id, pr);
      }
      broadcast('reload', { id, final: false });
      break;
    case 'approval.settled':
    case 'clarify.settled':
      lv.prompts.delete(p.prompt_id);
      settledElsewhere(p.prompt_id);
      break;
    case 'approval.cancelled':
      for (const [k, v] of lv.prompts) if (v.kind === 'approval') { lv.prompts.delete(k); settledElsewhere(k, 'cancelled'); }
      break;
    case 'session.title':
    case 'session.info':
      break;
    default:
      return;
  }
  pushCard(id);
});

gateway.on('snapshot', (id, snap) => {
  const lv = getLive(id);
  if (snap?.execution_generation != null) lv.generation = snap.execution_generation;
  if (typeof snap?.running === 'boolean') lv.running = snap.running;
  setPrompts(id, snap?.prompts);
  if (consults?.owns(id)) { for (const pr of [...lv.prompts.values()]) consultPrompt(id, pr); return; }
  for (const pr of lv.prompts.values()) recordRequest(id, pr);
  pushCard(id);
});

// Follow running interactive sessions so their approval/clarify prompts reach the board,
// even when they were started in Slack or the desktop app. Bounded, oldest dropped first.
const followed = [];
function follow(id) {
  if (!gateway.connected || gateway.subscribed.has(id)) return;
  gateway.resume(id).catch((err) => console.warn(`resume ${id}: ${err.message}`));
  followed.push(id);
  while (followed.length > 60) {
    const old = followed.shift();
    if (old !== openFollow) { gateway.subscribed.delete(old); gateway.call('session.detach', { session_id: old }).catch(() => {}); }
  }
}
let openFollow = null;

// ---------- DB poll (sessions from Slack, cron, desktop appear live) ----------
let lastMark = store.watermark();
let lastIds = store.maxIds();
function poll() {
  try {
    const mark = store.watermark();
    if (mark === lastMark) return;
    const changed = store.changedSince(lastIds.msg, lastIds.act);
    const prevMsg = lastIds.msg;
    lastMark = mark;
    lastIds = store.maxIds();
    for (const sid of agentSources.scan()) changed.push(sid);
    for (const sid of hermesAgents.scan()) changed.push(sid);
    // A child session that changed (subagent row, terminal run) updates its chat's card.
    for (const id of [...changed]) {
      const parent = hermesAgents.parentOf(id);
      if (parent) changed.push(parent);
    }
    artifacts.kick([...new Set(changed)]);
    for (const id of new Set(changed)) {
      const row = store.getSession(id);
      if (row && (row.admitted || row.leased) && !SYSTEM_SOURCES.has(row.source)) follow(id);
      reconcileOutbox(id);
      pushCard(id);
      broadcast('reload', { id, final: false, sinceMsg: prevMsg });
    }
  } catch (err) { console.error('poll', err.message); }
}
setInterval(poll, 1500);
setInterval(() => {
  for (const [id, sig] of childWatch) {
    const kids = hermesAgents.agentsFor(id);
    if (kids.map((a) => `${a.id}=${a.state}`).join(',') !== sig) pushCard(id, true);
  }
}, 5000);
setInterval(() => {
  for (const [id, col] of timeWatch) {
    const card = cardById(id);
    if (!card) { timeWatch.delete(id); broadcast('removed', { id }); continue; }
    if (card.column !== col) { emitCard(card); }
    if (timedCard(card)) timeWatch.set(id, card.column); else timeWatch.delete(id);
  }
}, 15000);

// ---------- thread ----------
// Default window for a freshly opened thread: enough to feel complete without paying for a full
// long-chat re-render. Also the page size for each "load older" fetch.
const THREAD_PAGE_SIZE = 60;

/** The whole transcript (the Chat tab's thread line, ADR 0022). The thread view loads it in pages. */
function threadMessages(id) {
  return mapRows(id, store.messages(id));
}

// Newest-first window, for the thread view (so a long chat opens instantly) and for scrolling further
// back. `beforeId` omitted = the live tail (also merges outbox/queued-FIFO entries not in the
// transcript yet); given = a purely historical older page, nothing pending to merge there.
// `aroundId` (a search hit older than the latest window): from just before it up to the newest row.
function threadMessagesPage(id, { beforeId, limit = THREAD_PAGE_SIZE, aroundId } = {}) {
  let page = store.messagesPage(id, { beforeId, limit });
  if (aroundId && !beforeId && page.hasMore && page.rows.length && page.rows[0].id > aroundId) page = store.messagesAround(id, aroundId);
  const { rows, hasMore } = page;
  rememberPaths(id);
  // Only the rows before the page decide which earlier user row owns older media and which tool calls
  // the page's agent rows refer to.
  const first = hasMore && rows.length ? rows[0].id : null;
  return { messages: mapRows(id, rows, { live: !beforeId, firstId: first }), hasMore };
}

/**
 * Transcript rows -> thread messages. `firstId` (a page that does not start at the beginning): media
 * uploaded before the last user row ahead of the page belong to that row, not to one in the page, and
 * agent tool rows (of a source) whose call was made on an earlier page get it looked up.
 */
function mapRows(id, rows, { live = true, firstId = null } = {}) {
  const ic = itemChatOf(id);
  const floor = firstId ? store.lastUserIdBefore(id, firstId) ?? -Infinity : -Infinity;
  const media = (board.data.media[id] || []).filter((m) => m.afterMsgId >= floor);
  const queued = new Map(outbox.forSession(id).filter((e) => e.rowId).map((e) => [e.rowId, e]));
  const arriving = new Map(outbox.forSession(id).filter((e) => e.typed).map((e) => [e.submissionId, typedPart(e)]));
  const typedFor = (submission) => board.data.typed[id]?.[submission] || arriving.get(submission);
  const calls = new Map(); // tool_call_id -> [{ name, args }], for the agent items of sources
  if (firstId && agentSources.size) {
    const defined = new Set(rows.filter((r) => r.role === 'assistant' && r.tool_calls).flatMap((r) => [...callsOf(r.tool_calls).keys()]));
    for (const r of rows) {
      if (r.role !== 'tool' || !r.tool_call_id || defined.has(r.tool_call_id) || !agentSources.threadSource(r.tool_name)) continue;
      defined.add(r.tool_call_id);
      const json = store.toolCallsFor(id, r.tool_call_id, firstId);
      if (json) for (const [k, v] of callsOf(json)) if (k === r.tool_call_id) calls.set(k, v);
    }
  }
  const seenCalls = new Map();
  const out = [];
  // Hermes' own child agents, inline right after the message that started them (live state: the chips).
  const kids = new Map();
  for (const a of hermesAgents.agentsFor(id)) kids.set(a.msgId, [...(kids.get(a.msgId) || []), a]);
  let after = null;
  // Calls of this page's assistant rows without a result row yet: they run while the turn runs (src/tool-status.mjs).
  // Only on the live tail, whose rows reach the newest one; an older page's results may sit on a newer page.
  const running = live && turnRuns(id);
  const answered = running ? new Set(rows.filter((r) => r.role === 'tool' && r.tool_call_id).map((r) => r.tool_call_id)) : null;
  let open = []; // the running calls of the last assistant row: shown after its finished ones
  for (const r of rows) {
    if (after) { out.push(...after); after = null; }
    if (r.display_kind === 'hidden') continue;
    if (open.length && r.role !== 'tool') { out.push(...open); open = []; }
    if (r.role === 'assistant' && kids.has(r.id)) {
      after = kids.get(r.id).sort((a, b) => a.callId.localeCompare(b.callId) || a.index - b.index).map((a, i) => ({
        id: r.id, key: `h${r.id}.${i}`, role: 'agent', text: '', ts: r.timestamp,
        agent: { action: 'create', ref: a.id, agentId: a.id, title: a.title, account: a.profile, provider: 'hermes', kind: a.kind },
      }));
    }
    if (running && r.role === 'assistant' && r.tool_calls) {
      const pending = [];
      for (const [callId, made] of callsOf(r.tool_calls)) {
        if (answered.has(callId)) continue;
        made.forEach((c, i) => {
          if (agentSources.size && agentSources.threadSource(c.name)) return;
          const m = { id: r.id, key: `run${r.id}.${callId}.${i}`, role: 'tool', toolName: c.name || 'Tool', text: '', ts: r.timestamp, status: 'running', callId };
          const summary = clip(callSummary(c.args), 140);
          if (summary) m.summary = summary;
          pending.push(m);
        });
      }
      open = pending;
    }
    if (r.role === 'assistant' && r.tool_calls) for (const [k, v] of callsOf(r.tool_calls)) calls.set(k, v);
    if (r.role === 'tool' && agentSources.size) {
      // An agent of a source started / messaged / archived here: an inline card with live state.
      const item = agentSources.threadItem(r, calls, seenCalls);
      if (item) {
        out.push({ id: r.id, role: 'agent', text: '', ts: r.timestamp, agent: item });
        continue;
      }
    }
    if (r.role === 'tool') {
      // A single call through the wrapper `tool_call` shows as the tool it was for.
      const made = calls.get(r.tool_call_id) || [];
      const mine = made.length > 1 ? made.filter((c) => c.name === r.tool_name) : made;
      const call = mine.length === 1 ? mine[0] : null;
      const msg = { id: r.id, role: 'tool', toolName: call?.name || r.tool_name || 'Tool', text: clip(r.content, 4000), ts: r.timestamp, status: resultStatus(call?.name || r.tool_name, r.content) };
      if (r.tool_call_id) msg.callId = r.tool_call_id;
      const summary = clip(callSummary(call?.args), 140);
      if (summary) msg.summary = summary;
      const found = fileInfos(id, fileRefKeys(r.content));
      if (found.length) msg.files = found;
      out.push(msg);
      continue;
    }
    if (r.role === 'assistant' && !String(r.content || '').trim()) continue;
    if (r.role === 'user') {
      const p = parseUserMessage(asTyped(r, typedFor), { kind: r.display_kind, meta: r.display_metadata });
      if (p.type === 'event') {
        out.push({ id: r.id, role: 'event', text: p.text, ts: r.timestamp, event: p.event });
        continue;
      }
      const msg = { id: r.id, role: 'user', text: p.text, ts: r.timestamp, attachments: [], meta: p.meta };
      // An item's chat (ADR 0046): the thread shows what the user wrote, the context it carried on demand.
      if (ic) { const c = splitContext(msg.text); msg.text = c.text; if (c.context) msg.context = clip(c.context, 20000); }
      if (p.steer) msg.steer = true;
      const by = cardPeople.writerOf(id, r.id) || queued.get(r.id)?.by;
      if (by) msg.by = by;
      if (p.threadContext) msg.threadContext = clip(p.threadContext, 6000);
      // Images, audio and documents Hermes stored for this turn are referenced by path in the text.
      for (const f of p.files) msg.attachments.push(wasSent(f.path) ? fileAttachment(f, id) : { kind: 'file', name: f.name || path.basename(f.path) });
      const hasImage = p.files.some((f) => f.kind === 'image');
      for (let i = media.length - 1; i >= 0; i--) {
        if (r.id > media[i].afterMsgId) {
          if (!(hasImage && media[i].kind === 'image')) msg.attachments.push(media[i]);
          media.splice(i, 1);
        }
      }
      // Still in Hermes' busy queue (accepted, runs after the current turn).
      if (queuedRow(r)) {
        const e = queued.get(r.id);
        msg.outbox = { id: e?.id || null, status: e?.status === 'lost' ? 'lost' : 'queued', mode: 'queued' };
      }
      out.push(msg);
      continue;
    }
    const msg = { id: r.id, role: r.role, text: r.content, ts: r.timestamp, attachments: [] };
    // Files Hermes sends along with a reply (Slack shows them as attachments); only these exact files
    // become readable through /api/hermes-file, nothing else in their directories.
    // ::preview{file="…"} directives (Hermes' desktop app shows the file there) are handed over the same way.
    const { text, media: paths, previews } = deliveredFiles(msg.text);
    msg.text = ic && r.role === 'assistant' ? stripUpdates(text) : text;
    for (const file of [...paths, ...previews]) msg.attachments.push(fileAttachment({ kind: mediaKind(file), path: file }, id));
    // Paths and file:// links in the reply: chips for the ones that exist and may be opened.
    const found = fileInfos(id, fileRefKeys(text));
    if (found.length) msg.files = found;
    out.push(msg);
  }
  if (after) out.push(...after);
  out.push(...open);
  if (!live) return out;
  // Sent from the board, not in the transcript yet (see src/outbox.mjs).
  const entries = outbox.forSession(id);
  for (const e of entries) {
    if (e.rowId && rows.some((r) => r.id === e.rowId)) continue;
    // Our own notes in front (author, label) and document notes (the entry shows those as its file cards) read
    // as they will in the transcript.
    const p = parseUserMessage(e.text);
    const { text, context } = ic ? splitContext(p.text) : { text: e.typed ?? p.text, context: null };
    out.push({ ...(context ? { context: clip(context, 20000) } : {}), role: 'user', text, ...(e.by ? { by: e.by } : {}), meta: p.meta, ts: e.ts, attachments: e.attachments || [], outbox: { id: e.id, status: e.status, mode: e.mode, error: e.error, ...(e.reason ? { reason: e.reason } : {}), ...(isCommandEntry(e) ? { command: true } : {}) } });
  }
  // Waiting in Hermes' FIFO from another client (Slack, desktop app): shown, not editable here.
  const mine = new Set(entries.map((e) => e.admissionId).filter(Boolean));
  for (const a of store.admissions(id)) {
    if (a.status !== 'queued' || mine.has(a.admission_id) || !a.text) continue;
    const p = parseUserMessage(ic ? splitContext(a.text).text : a.text);
    if (p.type === 'event') continue;
    out.push({ role: 'user', text: p.text, meta: p.meta, attachments: [], outbox: { id: null, status: 'queued' } });
  }
  return out;
}

// A file referenced by path in a transcript: images through the image resolver, audio only as this
// exact file (like MEDIA attachments), anything else as a file card that opens the preview when the
// file may be opened (src/file-access.mjs), else just by name.
function fileAttachment(f, sessionId) {
  const asFile = () => {
    const info = fileInfo(sessionId, f.path, { explicit: true });
    return { kind: 'file', name: f.name || path.basename(f.path), ...(info && { file: info }) };
  };
  if (f.kind === 'file') return asFile();
  if (f.kind === 'audio') {
    const resolved = real(f.path);
    if (!resolved || mediaKind(f.path) !== 'audio') return asFile();
    mediaFiles.add(resolved);
  } else if (f.kind !== 'image') {
    return asFile();
  } else {
    const resolved = real(f.path);
    if (resolved) mediaFiles.add(resolved);
  }
  return { kind: f.kind, url: `/api/hermes-file?path=${encodeURIComponent(f.path)}` };
}

// Where files people send are stored: by us, and by Hermes for its other channels.
const SENT_DIRS = [board.mediaDir, ...['image_cache', 'audio_cache', 'document_cache', 'cache/images', 'cache/audio', 'cache/documents'].map((d) => path.join(HERMES_HOME, d))];
/**
 * On a box with people a path in a user's message opens only what was sent to the box: the note about a file is
 * text like any other, so typed it could name every file there is.
 */
function wasSent(file) {
  if (!people) return true;
  const f = real(file);
  return !!f && SENT_DIRS.some((d) => f.startsWith(real(d) + path.sep));
}

// ---------- files a chat mentions ----------
// Every path a session's transcript mentions (key as written → attached with MEDIA / by the user, i.e.
// allowed outside the file roots). Rebuilt when the transcript grows.
const sessionRefCache = new Map();
function sessionRefs(id) {
  const row = store.getSession(id);
  if (!row) return null;
  const stamp = `${row.last_msg_id}:${row.message_count}`;
  const hit = sessionRefCache.get(id);
  if (hit?.stamp === stamp) return hit.keys;
  const keys = new Map();
  for (const r of store.messages(id)) {
    const text = String(r.content || '');
    if (r.role === 'user') {
      for (const f of parseUserMessage(text, { kind: r.display_kind, meta: r.display_metadata }).files || []) if (f.path && wasSent(f.path)) keys.set(f.path, true);
    } else if (r.role === 'assistant') {
      const d = deliveredFiles(text);
      for (const p of [...d.media, ...d.previews]) keys.set(p, true);
      // Files its tool calls opened (desktop_preview) or wrote (write_file): artifacts of the chat (ADR 0044).
      for (const f of toolFiles(r.tool_calls)) if (!keys.has(f.key)) keys.set(f.key, false);
    }
    // A path somebody typed (wasSent).
    if (people && r.role === 'user') continue;
    for (const k of fileRefKeys(r.role === 'assistant' ? deliveredFiles(text).text : text)) if (!keys.has(k)) keys.set(k, false);
  }
  if (sessionRefCache.size > 200) sessionRefCache.delete(sessionRefCache.keys().next().value);
  sessionRefCache.set(id, { stamp, keys });
  return keys;
}

const fileUrl = (sessionId, key) => `/api/sessions/${encodeURIComponent(sessionId)}/file?path=${encodeURIComponent(key)}`;
/** What the UI gets for an allowed file (shared/types.ts FileInfo), or null. */
function fileInfo(sessionId, key, { explicit = false } = {}) {
  const f = files.resolve(key, { explicit });
  if (!f) return null;
  return { key, path: f.path, name: f.name, size: f.size, mtime: Math.floor(f.mtimeMs / 1000), mime: f.mime, url: fileUrl(sessionId, key), preview: files.previewable(f) };
}
const fileInfos = (sessionId, keys) => keys.map((k) => fileInfo(sessionId, k)).filter(Boolean);

// ---------- artifacts (ADR 0044) ----------
// The chats whose artifacts may show: this profile's (ADR 0020), no hidden rows, no child sessions, nothing of the
// system bot (its own runs, its helpers' questions, ADR 0032/0043). Archived ones stay (marked). `project`: ADR 0038.
function artifactChats({ project = null, who = null } = {}) {
  const out = new Map();
  for (const s of artifacts.sessions()) {
    if (s.hidden || s.parent || (s.profile && s.profile !== PROFILE)) continue;
    if (systemBot?.isOwn(s.id) || consults?.owns(s.id)) continue;
    if (project && placeFields(s.id, s.cwd).project !== project) continue;
    if (who?.projects && !sees(who, s.id)) continue;
    out.set(s.id, s);
  }
  return out;
}

function artifactChat(s, c) {
  return {
    id: s.id, title: s.title || clip(cleanPrompt(s.first_prompt || ''), 70) || t('newSession'), msgId: c.msgId, firstMsgId: c.firstMsgId, at: c.at,
    ...(quick.has(s.id) ? { quick: true } : {}), ...(s.archived || archives.get(s.id) ? { archived: true } : {}),
  };
}

/** GET /api/artifacts: one page (shared/types.ts ArtifactPage). Files are served by the chat's own file endpoint. */
function artifactPage(params, who) {
  const project = params.get('project') || null;
  const chats = artifactChats({ project, who });
  const scope = params.get('scope') === 'all' ? 'all' : 'delivered';
  const kind = ARTIFACT_KINDS.includes(params.get('kind')) ? params.get('kind') : null;
  const r = artifacts.query({
    visible: [...chats.keys()], session: params.get('session') || null, kind, scope,
    q: (params.get('q') || '').slice(0, 200), cursor: params.get('cursor'), limit: Number(params.get('limit')) || 60,
  });
  const items = r.items.map((a) => {
    const named = a.chats.filter((c) => chats.has(c.id));
    // The file comes through a chat that names it: one that attached it itself first (it may lie outside the roots).
    const via = named.find((c) => c.explicit) || named[0];
    let file = null;
    let status = a.status;
    // Checked again for the page (a few stats): a file that went or came back shows so at once.
    if (via) {
      file = fileInfo(via.id, via.key, { explicit: via.explicit });
      if (!file && status === 'ok') artifacts.markMissing(a.path);
      if (file && status === 'missing') artifacts.markRecheck(a.path);
      status = file ? 'ok' : 'missing';
    }
    return {
      id: a.path, path: a.path, name: a.name, kind: a.kind, status, size: status === 'ok' ? (file?.size ?? a.size) : null,
      mtime: file?.mtime ?? (a.mtime ? Math.floor(a.mtime) : null), mime: file?.mime ?? a.mime, at: a.at, delivered: a.delivered,
      ...(file ? { file } : {}),
      chats: named.slice(0, 5).map((c) => artifactChat(chats.get(c.id), c)), chatCount: named.length,
    };
  });
  return { items, nextCursor: r.nextCursor, counts: r.counts, index: artifacts.status() };
}
artifacts.on('change', (ids) => {
  // Counts on the cards follow (toCard), and open artifact views reload.
  for (const id of ids) pushCard(id);
  broadcast('artifacts', { ids: ids.slice(0, 200), index: artifacts.status() });
});

// ---------- sending ----------
// `who`: the person who writes (ADR 0053); `author`: only their name, from a proxy that knows no people.
// The last argument is ours alone, a request's body never reaches it. `typed`: a person wrote it into this chat, so a slash command in it runs. Never for what an agent, a plugin or a
// file brings along: a command can switch off approvals.
async function sendPrompt(id, { text = '', images = [], audio = null, files = [], author = null, who = null }, { typed = false } = {}) {
  const isTypedCommand = typed && !audio && isCommand(text) && (!who || can(who, 'ace.manage'));
  const ran = isTypedCommand ? await runSlashCommand(gateway, id, text.trim()) : null;
  const answer = ran && { name: text.trim().split(/\s/)[0], output: ran.output, ...(ran.unanswered ? { unanswered: true } : {}) };
  if (ran && !ran.message) {
    pushCard(id, true); // it may have changed the chat, e.g. its title
    return { command: { ...answer, ...(images.length || files.length ? { attachmentsUnused: true } : {}) } };
  }
  const row = store.getSession(id);
  const afterMsgId = row?.last_msg_id || 0;
  const attachments = [];
  const media = (board.data.media[id] ||= []);
  for (const img of images) {
    media.push({ afterMsgId, kind: 'image', url: board.saveMedia(id, img) });
    attachments.push(await gateway.uploadImage(img));
  }
  // Documents: stored where Hermes reads them, announced with its own note (src/documents.mjs). The
  // transcript names them, so the thread shows them from there; until then the outbox entry does.
  const docs = attachDocuments(board.mediaDir, id, ran?.message ?? text, files);
  let body = docs.text;
  let voice = null; // what happened to the voice message, reported back to the client
  if (audio) {
    const url = board.saveMedia(id, { ...audio, name: 'voice' });
    media.push({ afterMsgId, kind: 'audio', url });
    let transcript = '';
    let error = '';
    const t0 = Date.now();
    try {
      const res = await gateway.transcribe(audio);
      transcript = res.ok !== false ? (res.transcript || '').trim() : '';
      if (!transcript) {
        error = res.ok === false ? String(res.error || res.detail || 'transcription failed') : 'empty transcript';
        console.warn('transcribe: empty', JSON.stringify(res).slice(0, 200));
      }
    } catch (err) { error = err.message; console.warn('transcribe failed:', err.message); }
    voice = { transcribed: !!transcript, ms: Date.now() - t0, ...(error ? { error: clip(error, 300) } : {}) };
    if (transcript) body = body ? `${body}\n\n🎙 ${transcript}` : transcript;
    else {
      const file = board.mediaPath(...url.split('/').slice(-2).map(decodeURIComponent));
      body = `${body ? `${body}\n\n` : ''}${t('voiceNotTranscribed', { file })}`;
    }
  }
  // As with commands: what Hermes does on its own is for those who may manage Ace, and see everything.
  if (who && (who.projects || !can(who, 'ace.manage'))) body = inertRefs(body);
  board.save();
  const lv = getLive(id);
  const busy = sessionRunning(id, row);
  const before = { running: lv.running, activity: lv.activity };
  // Mid-turn the message waits in Hermes' queue (or joins the turn via steer): keep showing what the
  // running turn does.
  if (!busy) {
    lv.running = true;
    lv.activity = t('started');
  }
  lv.at = Date.now();
  // A new turn always releases a manual column (incl. Done).
  delete board.data.overrides[id];
  // A card whose label names a bot: the main assistant is told once to read the task and delegate it (ADR 0038).
  // A command goes without it, and the next message carries it.
  const note = isTypedCommand ? null : labels.handoffNote(id);
  // With our note in front nothing is a command: from somebody who may not manage Ace it always has one.
  const command = !!ran || (body.trimStart().startsWith('/') && (!who || can(who, 'ace.manage')));
  const by = command ? '' : namesWriter(who) ? authorNote(who.name, noteOf(who)) : author ? authorNote(author) : '';
  const place = command ? null : foldersNote(id, row?.cwd);
  const sent = `${note?.text ?? ''}${place?.text ?? ''}${by}${body || t('seeAttachment')}`;
  // Kept until Hermes writes the message to the transcript (mid-turn messages land there late, or never).
  const afterSeq = store.admissions(id, 1).at(-1)?.seq || 0;
  const submissionId = crypto.randomUUID();
  const entry = outbox.add(id, { text: sent, ...(who ? { by: who.id, body } : {}), submissionId, ...(ran ? { typed: parseUserMessage(text).text.trim(), expanded: ran.message.length } : {}), afterMsgId, afterSeq, attachments: [...media.filter((x) => x.afterMsgId === afterMsgId), ...docs.stored.map((d) => ({ kind: 'file', name: d.name }))] });
  let admission;
  let steered = false;
  if (!busy) joinTurn(id, who, { running: false });
  let steerUnknown = false; // the steer call itself timed out: Hermes may still apply it later, never resend
  let submitUnknown = false; // the same for the turn of a command: sent again, it would run twice
  // cfg.midTurnInput: busy + a known live generation + no voice turn (its admission shape differs) tries
  // session.steer first; a rejection (turn ended just before delivery, a managed worker, unsupported) falls
  // back to prompt.submit below so the message is never lost. A slash command ('/...') is never steered: it
  // is a structured command for the next turn, not a correction to inject into the one running right now, so
  // it always waits in the FIFO like the pre-0.17 behaviour. A steer TIMEOUT is different from a rejection:
  // Hermes answers rejected/throws synchronously when it truly did not take the message, but a timeout only
  // means no answer arrived in time — the steer may still land a moment later. Falling back to prompt.submit
  // on a timeout would risk delivering it twice, so it is left 'unknown' instead and resolved later by
  // reconcileOutbox's transcript match (src/outbox.mjs reconcile(), which does not depend on admissions at all).
  const isSlashCommand = !!ran || sent.trimStart().startsWith('/');
  const trySteer = busy && cfg.midTurnInput === 'steer' && !audio && !isSlashCommand && typeof lv.generation === 'number';
  try {
    if (trySteer) {
      try {
        const res = await gateway.steer(id, { text: sent, generation: lv.generation, attachments }, cfg.steerTimeoutMs);
        if (res?.status !== 'rejected') { admission = res; steered = true; }
      } catch (err) {
        if (/: timeout$/.test(err.message)) steerUnknown = true;
        // else: unsupported_control, invalid_params, a stale claim, … : fall back to the FIFO
      }
    }
    if (!steered && !steerUnknown) {
      try {
        admission = await gateway.submit(id, { text: sent, submissionId, attachments, voice: !!audio, titlePreview: ran ? text.trim() : place || (who && by) ? body : '' });
      } catch (err) {
        if (!isSlashCommand || !noAnswer(err)) throw err;
        submitUnknown = true;
        if (!busy) Object.assign(lv, before); // the turn's own events say whether it started
      }
    } else joinTurn(id, who, { running: true });
    if (note) labels.markSent(id, note.key);
    if (place) { board.data.projectSent[id] = place.key; board.save(); }
  } catch (err) {
    outbox.update(entry.id, { status: 'failed', error: err.message });
    if (!busy) Object.assign(lv, before); // no turn started
    pushCard(id, true);
    broadcast('reload', { id, final: false });
    throw err;
  }
  // steered = joined the running turn (session.steer, Claude-Code-like); queued (+ admission_id) = after the
  // running turn, in Hermes' FIFO; streaming = started a turn now; redirected = into the running turn
  // (sessions the desktop backend runs itself); unknown = a steer call that itself timed out, not resent,
  // waiting for reconcileOutbox's transcript match to say what actually happened.
  // A steered message is in the transcript under the id Hermes gave it, never under ours (src/outbox.mjs).
  const steerId = steered || steerUnknown ? { submissionId: admission?.submission_id } : {};
  outbox.update(entry.id, { ...steerId, status: steerUnknown || submitUnknown ? 'unknown' : 'waiting', mode: steered ? 'steered' : (admission?.status || null), ...(admission?.admission_id ? { admissionId: admission.admission_id } : {}) });
  if (!steered && admission?.execution_generation != null) lv.generation = admission.execution_generation;
  reconcileOutbox(id);
  pushCard(id, true);
  broadcast('reload', { id, final: false });
  return { body, admission, voice, ...(answer?.output ? { command: answer } : {}), entry: outbox.get(entry.id) || { ...entry, status: 'delivered' } };
}

function sessionRunning(id, row = store.getSession(id)) {
  const lv = live.get(id);
  return lv?.running === true || (!!(row?.admitted || row?.leased) && lv?.running !== false);
}

function reconcileOutbox(id) {
  const open = outbox.forSession(id);
  if (!open.length) return false;
  const since = Math.min(...open.map((e) => e.afterMsgId ?? 0));
  const changed = outbox.reconcile(id, store.userRowsSince(id, since), store.admissions(id), sessionRunning(id), Date.now(), live.get(id)?.refusal);
  if (changed) broadcast('reload', { id, final: false });
  return changed;
}
// Sessions with open entries are re-checked even when nothing changes in state.db ("lost" after a Stop).
setInterval(() => {
  for (const id of new Set(outbox.list.map((e) => e.sessionId))) {
    try { reconcileOutbox(id); } catch (err) { console.error('outbox', err.message); }
  }
}, 5000);

// model.options probes providers and can take seconds: one answer serves every picker for 45 s, and
// concurrent requests share one gateway call (models.mjs).
const modelOptionsCached = cachedModelOptions(async () => pickerOptions(await gateway.modelOptions()));

// ---------- Settings → Agents: the Hermes profiles and their default model (ADR 0040) ----------
// One row per profile of this Hermes home (src/hermes-profiles.mjs). The model list of a row is Hermes'
// model.options of THAT profile (the gateway routes it there only when the call names it), cached like the
// new-chat picker's; writes go through Hermes' CLI in that profile's home (hermes-admin.mjs setModel).
const agentProfilesView = () => ({ served: PROFILE, ace: fs.existsSync(botProfile.home) ? botProfile.name : null, profiles: listProfiles(hermesRoot(HERMES_HOME), { served: PROFILE, ace: botProfile.name }) });
/** The hermes-admin address of a profile row: the served one, Ace's own (one source with Settings → Ace), or by name. */
const adminProfile = (name) => (name === PROFILE ? 'served' : name === botProfile.name ? 'own' : `profile:${name}`);
const profileModelOptions = new Map();
// Bot labels a profile delete unlinked, by profile name: linked again when that profile is restored (ADR 0042).
const unlinkedLabels = new Map();
/** A profile lifecycle write: the change with its undo, then the rows as they are now. */
async function profileWrite(res, fn) {
  try {
    const r = await fn();
    return send(res, 200, { change: { kind: r.kind, target: r.target, before: r.before, after: r.after, undo: r.undo, ...(r.backup ? { backup: r.backup } : {}), ...(r.labels ? { labels: r.labels } : {}), ...(r.modelError ? { modelError: r.modelError } : {}) }, ...agentProfilesView() });
  } catch (err) { return send(res, err.status || 500, { error: err.message }); }
}
// Settings → Usage, "Abo-Limits" (src/subscriptions.mjs): the usage windows of the subscriptions Hermes is signed in
// to, from Hermes' own model.options (its usage cache) of this backend's profile, and of the agent sources'
// accounts. Read only while someone looks, at most every 2 minutes per source. Other profiles are not asked:
// Hermes keeps a usage slot per profile, so each would poll the provider again for what is mostly the same login.
const subscriptionLimits = new SubscriptionLimits({
  hermes: async () => [{ profile: PROFILE, result: await gateway.modelOptions() }],
  sources: () => agentSources.list(),
  owners: (slug) => hermesPool.owners(slug),
  log: (m) => console.warn(m),
});

function profileOptions(name) {
  if (name === PROFILE) return modelOptionsCached();
  if (!profileModelOptions.has(name)) profileModelOptions.set(name, cachedModelOptions(async () => pickerOptions(await gateway.modelOptions(name))));
  return profileModelOptions.get(name)();
}

/**
 * The project of something a tool creates (ADR 0043): the one it names (id or name), else for the system bot the
 * default from his settings, else the Default project. A configured project that is gone is an error, never Default.
 */
function toolProject(input, bot) {
  if (input != null && String(input).trim()) return projects.resolve(input);
  const own = bot ? settings.systemBot.project : DEFAULT_PROJECT;
  if (own === DEFAULT_PROJECT) return { id: DEFAULT_PROJECT, name: 'Default', folder: null };
  const p = projects.get(own);
  if (!p) throw Object.assign(new Error(`the default project of ${settings.systemBot.name} (Settings) does not exist any more (${own}); name a project. Projects: ${[{ id: DEFAULT_PROJECT, name: 'Default' }, ...projects.list()].map((x) => `${x.name} (${x.id})`).join(', ')}`), { status: 409 });
  return p;
}
/** The bot's default project and the ones there are, for his prompts and Settings. */
function botProjects() {
  // The folders by name only (usually the repository's), so a renamed project is still recognised.
  const list = [{ id: DEFAULT_PROJECT, name: 'Default' }, ...projects.list().map(({ id, name, folders }) => ({ id, name, folders: folders.map((f) => path.basename(f)) }))];
  const own = settings.systemBot.project;
  const current = list.find((p) => p.id === own)?.name || null;
  return { current, missing: current ? null : own, list };
}

/**
 * Gives the new chat `id` its title, "Title (2)" when another session has it. Never at the creation: Hermes answers a
 * create with a known title with that old session, and the new words would land in it.
 */
async function nameSession(id, title) {
  const base = String(title).replace(/\s+/g, ' ').trim().slice(0, 94).trim(); // Hermes takes 100 characters
  try {
    // Somebody else can take the title first: then Hermes refuses it and the next one is tried.
    for (let tries = 0; base && tries < 10 && !store.getSession(id)?.title; tries++) {
      let free = base;
      for (let n = 2; store.titleTaken(free); n++) free = `${base} (${n})`;
      await gateway.call('slash.exec', { session_id: id, command: `/title ${free}` });
    }
  } catch (err) { console.warn(`chat ${id}: no title: ${err.message}`); }
}

async function startSession({ title, text, images = [], audio = null, files = [], test = false, model, provider, project = DEFAULT_PROJECT, label = null, author = null, who = null, by = null, draftId = null }) {
  const stamp = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const base = clip(String(title || text || files?.[0]?.name || t('voiceTitle')).replace(/^TEST\b\s*[·:]?\s*/i, ''), 40);
  const finalTitle = test ? `TEST · ${base} · ${stamp}` : title || undefined;
  const cwd = projects.cwdFor(project);
  if (label) checkLabel(label, project);
  const { id } = await gateway.createSession({ ...chatModel({ model, provider }), ...(cwd ? { cwd } : {}) });
  if (finalTitle) await nameSession(id, finalTitle);
  board.data.created[id] = Date.now();
  if (project && project !== DEFAULT_PROJECT) board.data.cardProject[id] = project;
  if (label) labels.setCard(id, label, project);
  if (test) board.data.test[id] = true;
  board.save();
  if (draftId) cardPeople.move(draftId, id); else cardPeople.created(id, by);
  pushCard(id, true); // shows up in "New Task" first
  // Submit right after so the card visibly travels New Task -> Doing.
  setTimeout(() => sendPrompt(id, { text, images, audio, files, author, who }).catch((err) => {
    getLive(id).activity = `⚠️ ${err.message}`;
    getLive(id).running = false;
    pushCard(id, true);
  }), 600);
  return id;
}

// A chat that is only created (New Task): it starts when the user sends it. Also what plugins get
// (ctx.hermes.chat), so text built from outside content reaches an agent only after the user saw it.
function createWorkspaceDraft(source, choice, project = DEFAULT_PROJECT, by = null) {
  for (const [id, linked] of Object.entries(board.data.workspaces)) {
    const draft = board.data.drafts[id];
    if (draft && (draft.project || DEFAULT_PROJECT) === project && linked.provider === source.id && linked.id === choice.id) return draftCard(draft);
  }
  const workspace = { ...choice, provider: source.id };
  const title = choice.title || choice.project;
  const text = source.label + ' · ' + title + ' (' + choice.id + ')';
  return createDraft({ workspace, title, text, project, by });
}

function createDraft({ workspace, title = '', text = '', test = false, images = [], audio = null, files = [], model, provider, project = DEFAULT_PROJECT, label = null, by = null }) {
  if (project !== DEFAULT_PROJECT) projects.cwdFor(project); // throws for an unknown project
  if (label) checkLabel(label, project);
  const id = `draft:${crypto.randomUUID()}`;
  const d = { id, title, text, test, ...modelChoice({ model, provider }), ...(project !== DEFAULT_PROJECT ? { project } : {}), createdAt: Date.now() / 1000, images: [], audio: null, files: [] };
  if (label) labels.setCard(id, label, project);
  for (const img of images) d.images.push({ type: img.type, name: img.name, url: board.saveMedia(id, img) });
  // Stored now under the draft's name; the note goes into the text when the draft is started.
  // `rel`: below the media dir, so a moved data dir keeps its drafts.
  for (const f of files || []) {
    const file = saveDocument(board.mediaDir, id, f);
    d.files.push({ type: f.type, name: path.basename(file), rel: path.relative(board.mediaDir, file) });
  }
  if (audio) d.audio = { type: audio.type, name: 'voice', url: board.saveMedia(id, { ...audio, name: 'voice' }) };
  if (workspace) {
    board.data.workspaces[id] = workspace;
    agentSources.get(workspace.provider)?.linksChanged();
  }
  board.data.drafts[id] = d;
  board.save();
  cardPeople.created(id, by);
  const card = draftCard(d);
  broadcast('session', card);
  return card;
}

// ---------- Chat tab (ADR 0022) ----------
// The profile the feed belongs to: this backend's HERMES_HOME (ADR 0020: one profile per agentbox-ui).
const PROFILE = profileOf(HERMES_HOME);
const profileView = () => ({ id: PROFILE, label: PROFILE === 'default' ? 'Default' : PROFILE });

/** A feed entry (shared/types.ts QuickChat): the card, the first message and its thread line. */
function quickItem(card) {
  if (isBotPost(card.id)) return botPostItem(card.id);
  const q = quick.get(card.id);
  // A post of the system bot that got a reply (ADR 0032): its message stays the entry's message, the whole
  // session (the user's reply first) is the thread.
  const post = q?.author === BOT_ACTOR;
  const s = threadSummary(post ? [{ role: 'user', text: q.text, ts: q.createdAt }, ...threadMessages(card.id)] : threadMessages(card.id));
  const m = s.message;
  return {
    ...card,
    quick: true,
    message: { text: m?.text ?? q?.text ?? card.initialPrompt, ts: m?.ts ?? q?.createdAt ?? card.createdAt, attachments: m?.attachments || [], ...(m?.outbox ? { outbox: m.outbox } : {}), ...(m?.by ? { by: m.by } : {}), ...(post ? { author: BOT_ACTOR } : {}) },
    ...(post ? { bot: botView(q) } : {}),
    replies: s.replies,
    lastReplyAt: s.lastReplyAt,
    participants: s.participants,
  };
}

/** The `bot` block of a feed entry (shared/types.ts BotPost): name, kind, the card, the proposal, the actions. */
function botView(q) {
  const b = q.bot || {};
  const actions = (b.actions || []).map((id) => systemBot?.action(id)).filter(Boolean)
    .map(({ id, kind, column, title, undoable, undone }) => ({ id, kind, ...(column ? { column } : {}), title, undoable, undone: !!undone }));
  return {
    name: settings.systemBot.name,
    involve: b.involve || 'report',
    ...(b.cardId ? { cardId: b.cardId, cardTitle: b.cardTitle || sessionTitle(b.cardId) || null } : {}),
    proposal: b.proposal || null,
    choices: postChoices(b),
    ...(b.details ? { details: b.details } : {}),
    ...(b.chatContext != null ? { opensChat: true } : {}),
    ...(b.done ? { done: b.done } : {}),
    ...(b.suggestion ? { suggestion: b.suggestion } : {}),
    ...(b.withdrawn ? { withdrawn: b.withdrawn } : {}),
    laterMinutes: LATER_MINUTES,
    actions,
    state: b.state || null,
    reaction: b.reaction || null,
  };
}

/** A post's action buttons (ADR 0037); a pre-0.12 proposal is one button. */
function postChoices(b) {
  if (Array.isArray(b.choices) && b.choices.length) return b.choices;
  if (b.proposal && b.cardId) { const a = parseAction({ do: b.proposal.action, ...b.proposal, label: b.proposal.action === 'move' ? `Nach ${b.proposal.column} verschieben` : b.proposal.action === 'archive' ? 'Archivieren' : `Snoozen (${Math.round((b.proposal.minutes || LATER_MINUTES) / 60)} h)` }, 0, b.cardId); return a ? [a] : []; }
  return [];
}

/** A post of the system bot without a reply yet: a feed entry of its own, no Hermes session behind it. */
function botPostItem(id) {
  const q = quick.get(id);
  const at = q.createdAt;
  return {
    id, title: clip(q.text, 70), source: 'chat', system: false, column: 'done', autoColumn: 'done', override: false, running: false,
    activity: '', initialPrompt: clip(q.text, 400), createdAt: at, updatedAt: q.updatedAt || at, messageCount: 0, test: false,
    pending: [], agents: [], agentNote: '',
    ...snoozeFields(id),
    ...(archives.get(id) ? { archivedAt: archives.get(id).at } : {}),
    quick: true,
    message: { text: q.text, ts: at, attachments: [], author: BOT_ACTOR },
    bot: botView(q),
    ...botConvoFields(id),
  };
}

/** The thread line of a post: the conversation with the bot (ADR 0034). */
function botConvoFields(id) {
  const c = systemBot?.convo(id);
  const msgs = c?.messages || [];
  const last = msgs.at(-1);
  return {
    replies: msgs.length, lastReplyAt: last ? Math.floor(last.at / 1000) : null,
    participants: [...new Set(msgs.map((m) => (m.role === 'bot' ? 'bot' : 'user')))],
    running: !!c?.running, messageCount: msgs.length,
    ...(last ? { updatedAt: Math.floor(last.at / 1000) } : {}),
  };
}

function quickFeed({ limit, before, visible }) {
  const page = quick.page({ limit, before, visible });
  const { nextCursor } = page;
  // Snoozed and returned entries come with the first page, whatever their age: the filter counts them and
  // one that came back shows at the feed's newest end (ADR 0027).
  const ids = before ? page.ids : [...new Set([...page.ids, ...snoozes.ids(quick).filter(visible || (() => true))])];
  const rows = new Map(store.sessionsByIds(ids.filter((id) => !isBotPost(id))).map((r) => [r.id, r]));
  const items = ids.map((id) => (isBotPost(id) ? botPostItem(id) : rows.get(id) && quickItem(toCard(rows.get(id))))).filter(Boolean);
  return { items, nextCursor };
}

// One message = one session: marked before its first turn, so no poll ever shows it as a board card.
async function startQuick({ text = '', images = [], audio = null, files = [], model, provider, project = DEFAULT_PROJECT, author = null, who = null, by = null }) {
  const cwd = projects.cwdFor(project); // the chat runs in the project's folder; the Chat tab stays one feed
  const { id } = await gateway.createSession({ ...chatModel({ model, provider }), ...(cwd ? { cwd } : {}) });
  if (project !== DEFAULT_PROJECT) { board.data.cardProject[id] = project; board.save(); }
  quick.add(id, { text: String(text || '').slice(0, 4000) });
  cardPeople.created(id, by);
  try { await sendPrompt(id, { text, images, audio, files, author, who }); } catch (err) {
    // Stays in the feed with the message marked as failed ("send again" in the thread).
    console.warn(`quick ${id}: ${err.message}`);
  }
  return id;
}

/** `who` starts it; the words are of whoever wrote the draft, unless something was added now. */
async function startDraft(draftId, { author = null, who = null, added = false } = {}) {
  const d = board.data.drafts[draftId];
  if (!d) throw new Error('draft not found');
  const loadMedia = (m) => m && { type: m.type, name: m.name, data: fs.readFileSync(board.mediaPath(...m.url.split('/').slice(-2).map(decodeURIComponent))).toString('base64') };
  const files = (d.files || []).map((f) => ({ name: f.name, type: f.type, path: path.join(board.mediaDir, f.rel) }));
  const workspace = board.data.workspaces[draftId];
  const context = workspace && JSON.stringify({
    provider: workspace.provider, workspaceId: workspace.id,
    agentIds: agentSources.agentsFor(draftId).filter((agent) => agent.provider === workspace.provider && !agent.archived).map((agent) => agent.id),
  });
  const text = context ? '[Agentbox UI: workspace]\nContinue in the linked workspace. Check the current agents before starting new work.\n' + context + '\n[/Agentbox UI context]\n\n' + d.text : d.text;
  const id = await startSession({ title: d.title, text, test: d.test, ...modelChoice(d), project: d.project || DEFAULT_PROJECT, images: (d.images || []).map(loadMedia), audio: loadMedia(d.audio), files, author, draftId,
    who: (!added && people?.get(cardPeople.of(draftId).createdBy)) || who });
  if (workspace) {
    board.data.workspaces[id] = workspace;
    delete board.data.workspaces[draftId];
    for (const item of inbox.items) {
      if (item.sessionId === draftId) inbox.update(item.id, { sessionId: id }, { publish: false });
    }
    agentSources.get(workspace.provider)?.linksChanged();
  }
  labels.move(draftId, id);
  delete board.data.drafts[draftId];
  snoozes.clear(draftId);
  // Remembered so a plugin that opened the draft finds its chat again (ctx.hermes.findChat); the newest 500.
  board.data.started[draftId] = { id, at: Date.now() };
  const old = Object.keys(board.data.started);
  for (const k of old.slice(0, Math.max(0, old.length - 500))) delete board.data.started[k];
  board.save();
  broadcast('removed', { id: draftId });
  plugins?.chatStarted(draftId, id, { title: d.title }).catch((err) => console.warn(`plugins: chat started: ${err.message}`));
  return id;
}

/** A chat by the id it was opened with: a draft not started yet, the session a started draft became, or null when gone. */
function chatOf(id) {
  if (id.startsWith('draft:') && !board.data.drafts[id]) id = board.data.started[id]?.id || id;
  return cardById(id) ? id : null;
}

// ---------- inbox + notifications (across all chats) ----------
// Open requests ("needs you") are derived live: Hermes approvals/clarify questions of every followed
// session, and agents of the sources with a pending permission. The history (data/inbox.json) records what
// happened: requests and how they were answered, finished turns, errors, agents done/failed. Entries of a
// source that is not registered (its plugin is off) are neither listed nor counted.
const truncate = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');
const sessionTitle = (sid) => {
  if (board.data.drafts[sid]) return board.data.drafts[sid].title;
  const row = sid && store.getSession(sid);
  return row ? (row.title || clip(cleanPrompt(row.first_prompt), 70) || t('newSession')) : null;
};
const inboxVisible = (x) => x.source !== 'agent' || agentSources.has(x.provider || '');

/** The inbox entries of a consult's approvals that ran out. */
const lapsedItems = (consultId) => inbox.items.filter((x) => x.helper?.expired?.consultId === consultId);
/**
 * An approval of a helper ran out (Hermes' time limit, a restart, the end of the question): its inbox entry says so,
 * unread, and offers to ask again. Kept here, not left to Ace. `restored`: only mends an entry a crash left open.
 */
function helperLapsed(c, r, { restored = false } = {}) {
  const id = `req:${r.promptId}`;
  const cur = inbox.get(id);
  if (cur?.helper?.expired || (restored && !cur)) return;
  const { tool, args } = requestOf(r.text);
  const at = Date.now() / 1000;
  const recipient = c.title || c.profile;
  const item = {
    kind: 'approval', source: 'hermes', sessionId: null, title: t('helperTitle', { name: settings.systemBot.name, profile: recipient }),
    text: t('helperLapsed', { call: [tool, args].filter(Boolean).join(' ') }),
    helper: { recipient, question: truncate(c.question, 300), expired: { consultId: c.id, tool, args, asked: false } },
    read: false, at, resolution: { at, by: 'expired' },
  };
  if (cur) inbox.update(id, item); else inbox.add({ id, ...item });
  inbox.prune(); // newest first again
  pushInbox();
}
/** `patch` on the entries of a consult's expired approvals. */
function patchLapsed(consultId, expired, more = {}) {
  if (people && more.read === false) for (const x of lapsedItems(consultId)) people.unread(x.id);
  for (const x of lapsedItems(consultId)) inbox.update(x.id, { ...more, helper: { ...x.helper, expired: { ...x.helper.expired, ...expired } } });
  pushInbox();
}

/** An open request of a hidden helper (ADR 0043): who asks, whom, what for; null for every other session. */
function helperView(sid) {
  const c = consults?.owns(sid) ? consults.bySession(sid) : null;
  return c ? { title: t('helperTitle', { name: settings.systemBot.name, profile: c.title || c.profile }), recipient: c.title || c.profile, question: c.question } : null;
}

const concerns = (who, item) => people.concerns(who, item, placeOf(item.sessionId) ?? null);
/** An entry as this person sees it; whose its card is tells the app whether they may answer. */
const itemFor = (who, item) => ({ ...item, ...cardPeople.of(item.sessionId), read: people.isRead(who, item) });
/** What the inbox shows: every entry, or this person's. */
const seesItem = (who) => (who ? (x) => inboxVisible(x) && concerns(who, x) : inboxVisible);
// The board tools (chats, Ace) do not see items' own chats (ADR 0046) nor who signed in where; the user does.
const toolSees = (x) => inboxVisible(x) && !x.itemChat && x.kind !== 'signin';
const unreadFor = (who) => (who ? inbox.list({ limit: Infinity, visible: seesItem(who) }).filter((x) => !people.isRead(who, x)).length : inbox.unread(inboxVisible));
const inboxView = (who) => ({ open: openItems(who), unread: unreadFor(who), agentSources: agentSources.infos(), ...(boxes && who ? { boxes: boxes.inbox(who) } : {}) });

function openItems(who = null) {
  if (who) return openItems().filter((x) => concerns(who, x)).map((x) => ({ ...x, ...cardPeople.of(x.sessionId) }));
  const out = [];
  for (const [sid, lv] of live) {
    if (!lv.prompts?.size) continue;
    const helper = helperView(sid);
    const title = helper ? helper.title : sessionTitle(sid);
    if (!title) continue;
    for (const pr of lv.prompts.values()) {
      out.push({ ...(helper ? { helper: { recipient: helper.recipient, question: helper.question } } : {}), key: `req:${pr.prompt_id}`, source: 'hermes', kind: pr.kind, sessionId: sid, title, at: (pr.at || Date.now()) / 1000, prompt: promptView(pr), ...(quick.has(sid) ? { quick: true } : {}), ...itemChatFields(sid) });
    }
  }
  out.push(...agentSources.openItems());
  return out.sort((a, b) => b.at - a.at);
}
const badgeCount = (who = null) => openItems(who).length + unreadFor(who) + (boxes && who ? boxes.count(who) : 0);
let inboxTimer = null;
function pushInbox() {
  clearTimeout(inboxTimer);
  inboxTimer = setTimeout(() => broadcast('inbox', people ? null : inboxView(null)), 150);
}
inbox.on('item', (item, { publish = true } = {}) => {
  broadcast('inbox-item', item);
  pushInbox();
  if (publish) publishInboxItem(item);
});

const pushGate = new PushGate(cfg.dataDir, {
  settings: () => settings.systemBot, push, postsToday: () => systemBot.postsToday(),
  canReceive: (event, holder) => {
    if (!people) return true;
    const recipient = people.active(holder);
    return recipient && concerns(recipient, event.about);
  },
  badge: (holder) => badgeCount(people ? people.active(holder) : null),
  summary: (count) => t('pgHeldTitle', { n: count }),
});
const pushError = (error) => console.warn('push', error.message);
setInterval(() => pushGate.tick().catch(pushError), 60_000).unref();

function notify({ about = { right: 'box.manage' }, ...event }, meta) {
  // Keep only the fields People.concerns needs to check access again at release.
  const { kind, sessionId, people: recipients, plugin, right } = about;
  pushGate.offer({ ...event, about: { kind, sessionId, people: recipients, plugin, right } }, meta).catch(pushError);
}

/** The push flags of a request that opens or writes to a session (quiet, pushType, urgent); null when none. */
function pushMarkOf(body = {}) {
  const m = { quiet: typeof body.quiet === 'boolean' ? body.quiet : null, type: typeof body.pushType === 'string' ? body.pushType : null, urgent: typeof body.urgent === 'boolean' ? body.urgent : null };
  return m.quiet == null && m.type == null && m.urgent == null ? null : m;
}

// ---------- connected boxes (ADR 0055, src/boxes/) ----------
/** agentbox on this machine: with our secret, and without X-Agentbox-Via it is no request of a person. */
const callBox = (route, body) => fetch(`${cfg.boxUrl}/api/internal/${route}`, {
  method: body ? 'POST' : 'GET', headers: { 'X-Agentbox-Proxy-Secret': cfg.proxySecret, 'Content-Type': 'application/json' },
  ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000),
});
boxes = cfg.boxes ? new Boxes({
  dir: cfg.dataDir, people, sees, notify, aceName: () => settings.systemBot.name,
  titleOf: (id) => cardById(id)?.title ?? null,
  send: async (message) => (await callBox('boxes/send', message)).status,
  changed: ({ question, card }) => { broadcast('boxes', { question }); pushInbox(); if (card) pushCard(card); },
}) : null;
/** The connections as agentbox knows them; it also sends every change. */
async function readBoxes() {
  try {
    const answer = await callBox('boxes');
    if (!answer.ok) throw new Error(`agentbox answered ${answer.status}`);
    boxes.news({ connections: (await answer.json()).connections });
  } catch { setTimeout(readBoxes, 5000).unref(); }
}

// Automations (cron runs, webhook runs, POST /api/notify): one push per entry, under the switch of its
// kind (failures: automationErrors; notify: notify; reports: automations). Title = group, body = the
// entry's one-line title. A tap opens the run's chat when there is one, else the entry in the inbox.
function notifyAutomation(item, { repeat = false, script = false } = {}) {
  if (!item) return;
  const failed = item.status === 'error';
  const title = truncate(item.title || item.text || '', 120);
  const body = failed ? t('nAutomationFailed', { title }) : title;
  const ev = {
    category: failed ? 'automationErrors' : item.source === 'notify' ? 'notify' : 'automations',
    source: item.source, title: item.group || item.source,
    body: repeat && item.repeat > 1 ? t('nAutomationRepeat', { title: body, n: item.repeat }) : body,
    tag: `auto:${item.source}:${item.group || ''}`,
    url: item.sessionId ? `#/board/${encodeURIComponent(item.sessionId)}` : `#/inbox/item/${encodeURIComponent(item.id)}`,
    ttl: 86400, about: item,
  };
  // A script's message (POST /api/notify) goes through the push budget; cron and webhook runs as before.
  if (script) notify(ev, { limited: !failed, type: item.type, urgent: !!item.urgent, group: item.group, stateKey: item.stateKey });
  else notify(ev);
}

// Snooze over (ADR 0026): the card is back on the board (a Chat-tab entry back in the feed, ADR 0027),
// marked, and at its time an inbox entry and a push say so (under "done"); a feed entry's open its thread in
// the Chat tab. Back through new activity: that activity has its own entry already.
snoozes.on('wake', ({ id, until, reason }) => {
  pushCard(id, true);
  if (reason !== 'time') return;
  const card = cardById(id);
  if (!card) return;
  cardPeople.note(id, byAutomation(), 'woken');
  const about = inbox.add({ id: `snooze:${id}:${until}`, kind: 'snooze', source: 'hermes', sessionId: id, title: card.title, text: t(card.quick ? 'snoozeOverChat' : 'snoozeOver') });
  notify({ category: 'done', source: 'hermes', title: card.title, body: t('nSnoozeOver'), tag: `snooze:${id}`, url: `#/${card.quick ? 'chat' : 'board'}/${encodeURIComponent(id)}`, ttl: 86400, about: about || { kind: 'snooze', sessionId: id } });
});

// The board's archive changed (archived, restored, back through new activity; ADR 0028): its count for the filter.
archives.on('change', () => broadcast('board-archive', { count: archives.count(board) }));

// Cron and webhook runs that reported something (read-only on Hermes' files, src/automations.mjs).
const automations = cfg.automations.enabled
  ? new Automations({ hermesHome: HERMES_HOME, dataDir: cfg.dataDir, store, inbox, backfillHours: cfg.automations.backfillHours, ignore: cfg.automations.ignore, onItem: notifyAutomation, log: (s) => console.warn(s) })
  : null;
if (automations) {
  const scan = () => { const n = automations.scan(); if (n) pushInbox(); };
  setTimeout(scan, 2000);
  setInterval(scan, cfg.automations.intervalS * 1000);
}

// Plugins (src/plugins/, ADR 0015): bundled first-party plugins, switched on in Settings → Plugins.
// ---------- extension points for the host parts of bundled plugins (ADR 0033) ----------
// A host part (server/plugins/<id>/host/) runs with the backend's rights; only bundled plugins have one, and
// each extension point needs its host.* capability, which the user granted when switching the plugin on.
const routeAliases = new Map(); // key -> { owner, method, re, to(match) }: older paths a plugin keeps answering
function hostApi(id, ctx) {
  const need = (cap) => { if (!ctx.granted(cap)) throw new Error(`${id}: ${cap} is not granted`); };
  return Object.freeze({
    ...ctx,
    env: (key, flag) => cfg.setting(key, flag),
    hermesHome: HERMES_HOME,
    hermesBin: cfg.library.hermesBin,
    onBox: install === 'agentbox',
    dataDir: path.join(cfg.dataDir, 'plugins', id),
    lang: getLang,
    store: Object.freeze({ toolRefs: (since, refs, limit) => store.toolRefs(since, refs, limit), toolResult: (sid, callId) => store.toolResult(sid, callId) }),
    rootOf,
    knownSession,
    sessionTitle,
    isQuick: (sid) => !!sid && quick.has(sid),
    board: Object.freeze({
      createWorkspaceDraft: (choice) => {
        const source = agentSources.get(id);
        if (!source) throw new Error('Workspace source unavailable');
        createWorkspaceDraft(source, choice);
      },
      workspaces: () => Object.fromEntries(Object.entries(board.data.workspaces).filter(([, workspace]) => workspace.provider === id)),
      attached: () => board.data.attached, detached: (sid) => board.data.detached[sid] || null }),
    cards: Object.freeze({ changed: (ids) => { for (const sid of new Set(ids || [])) pushCard(sid); } }),
    sourcesChanged: () => { broadcast('agents', { sources: agentSources.infos() }); pushInbox(); },
    limitsChanged,
    // Inbox entries of a source: source 'agent' with its provider; hidden again while the plugin is off.
    inbox: Object.freeze({
      get: (key) => inbox.get(key),
      has: (key) => inbox.has(key),
      add: (item) => inbox.add({ ...item, source: 'agent', provider: id, providerLabel: agentSources.get(id)?.label || id }),
      update: (key, patch) => inbox.update(key, patch),
      resolve: (key, how) => inbox.resolve(key, how),
      changed: () => pushInbox(),
    }),
    notify: (ev) => notify({ about: { kind: 'agent' }, ...ev, source: 'agent', provider: id }),
    agents: Object.freeze({
      register: (src) => {
        need('host.agents');
        if (src?.id !== id) throw new Error(`${id}: an agent source must have the plugin's id`);
        return agentSources.register(src, { limits: ctx.granted('host.limits') });
      },
    }),
    library: Object.freeze({
      register: ({ providers }) => {
        need('host.library');
        libraryProviderSets.set(id, providers);
        library?.scan?.(`plugin ${id}`);
        return () => { libraryProviderSets.delete(id); library?.scan?.(`plugin ${id} off`); };
      },
      // The coding agents' own config dirs (Claude Code, Codex; the providers other plugins add) as library targets,
      // for a host part that sets up an MCP server of its own there on the owner's opt-in (ADR 0058).
      targets: () => {
        need('host.library');
        return discoverTargets({ hermesHome: HERMES_HOME, providers: libraryProviders(), env: cfg.library.env }).filter((t) => t.kind !== 'hermes');
      },
    }),
    routes: Object.freeze({
      // An older path answered like a generic one (`to` returns the generic path) while the plugin is on.
      alias: (method, re, to) => {
        need('host.agents');
        const key = `${id}:${method}:${re}`;
        routeAliases.set(key, { owner: id, method, re, to });
        return () => routeAliases.delete(key);
      },
    }),
    hermes: Object.freeze({ reloadMcp: () => { need('host.hermes'); mcpReloadDue = true; reloadMcp(); } }),
  });
}
// A source came or went: every chat it touched shows it (or no longer), as do the inbox, push and the library.
agentSources.on('change', ({ sessions }) => {
  for (const sid of sessions) pushCard(sid);
  broadcast('agents', { sources: agentSources.infos() });
  pushInbox();
});

plugins = await createPluginHost({
  cfg, broadcast, inbox, notify, gateway, hostApi,
  // A box comes with its coding agents connected (docs/features.md, Paseo).
  autoEnable: install === 'agentbox' ? ['paseo'] : [],
  createDraft: ({ title, text }) => createDraft({ title: title || '', text, by: asker.getStore() ? byOf(asker.getStore()) : null }).id,
  findChat: (id) => chatOf(id),
  // Items' own chats (ADR 0046): a hidden session in this backend's profile (Hermes' hidden flag keeps it out of the
  // board, the Chat tab, search and the archive, all of which list sessions with hidden = 0), and a message into it
  // through the normal send path (approvals, files, voice, the outbox, steering mid-turn as in every chat).
  itemChat: {
    create: async ({ title }) => {
      const { id } = await gateway.createSession({ hidden: true, ...chatModel({}) });
      if (title) await nameSession(id, title);
      if (asker.getStore()) cardPeople.created(id, byOf(asker.getStore()));
      return id;
    },
    send: async (id, { display: typed, context, images = [], audio = null, files = [] }) => {
      const display = asker.getStore() ? ownWords(typed) : typed;
      const bad = checkFiles(files);
      if (bad) throw Object.assign(new Error(bad.message), { status: bad.status });
      let sent;
      try {
        sent = await sendPrompt(id, { text: wrapContext(display, context), images, audio, files, who: asker.getStore() });
      } catch (err) {
        pushCard(id, true);
        throw Object.assign(new Error(err.message), { status: 502 });
      }
      pushCard(id, true);
      return { session: cardById(id), ...threadMessagesPage(id), voice: sent.voice };
    },
  },
});

function recordRequest(sid, pr) {
  if (!pr?.prompt_id || inbox.has(`req:${pr.prompt_id}`)) return;
  const helper = helperView(sid);
  // An item's chat (ADR 0046): answered here or in the item's detail, which a tap opens; the push names only the plugin.
  const ic = helper ? null : itemChatOf(sid);
  const title = helper?.title || sessionTitle(sid) || t('newSession');
  const v = promptView(pr);
  const item = inbox.add({
    id: `req:${pr.prompt_id}`, kind: pr.kind, source: 'hermes', sessionId: helper ? null : sid, title, // a helper's session cannot be opened
    ...(helper ? { helper: { recipient: helper.recipient, question: truncate(helper.question, 300) } } : {}),
    ...(ic ? { itemChat: true, plugin: ic.plugin, pluginItem: ic.item } : {}),
    text: truncate(pr.kind === 'approval' ? [v.description, v.command].filter(Boolean).join(' · ') : v.question, 400),
    ...(quick.has(sid) ? { quick: true } : {}),
  });
  pushInbox();
  if (!item) return;
  notify({
    about: item, category: 'approval', source: 'hermes', title: ic ? ic.pluginName : title, body: pr.kind === 'approval' ? t('nApproval') : t('nClarify'),
    tag: `req:${pr.prompt_id}`, // A helper's session cannot be opened: its request is answered in the inbox.
    url: helper ? '#/inbox' : ic ? itemChatUrl(ic) : `#/inbox/${encodeURIComponent(sid)}`, ttl: Math.max(60, Number(pr.timeout_s) || 300),
    ...(!helper && pr.kind === 'approval' && v.choices.includes('deny') ? {
      actions: [{ action: 'allow', title: t('nAllow') }, { action: 'deny', title: t('nDeny') }],
      confirm: { promptId: pr.prompt_id, allow: v.choices.find((c) => c !== 'deny') || 'once' },
    } : {}),
  });
}
// Answered in Slack/the desktop app, cancelled, or timed out. Our own answers are recorded first by
// /respond; the short delay lets that win when the settled event overtakes the HTTP response.
function settledElsewhere(promptId, how = 'elsewhere') {
  if (!promptId) return;
  setTimeout(() => { inbox.resolve(`req:${promptId}`, { by: how }); pushInbox(); }, 1500);
}

// T5: a Hermes chat counts as done only when Hermes' turn is over and none of the agents it
// started or steers is still running or waiting for a permission (same rule as the board's columns).
const busyState = new Map(); // sessionId -> boolean
const columnSeen = new Map(); // sessionId -> the column last seen (column events)
function observeCard(card) {
  if (card.system || card.draft) return;
  if (!card.itemChat) botWithdrawCheck(card);
  // A board card that changed column: an event for the system bot (src/events.mjs). Not an item's chat (ADR 0046).
  if (!card.quick && !card.itemChat) {
    const prevCol = columnSeen.get(card.id);
    columnSeen.set(card.id, card.column);
    if (prevCol && prevCol !== card.column) publishColumn(card, prevCol);
  }
  const busy = card.running || card.pending.length > 0 || agentsBusy(card.agents) || !!card.limit || !!card.asks;
  const was = busyState.get(card.id);
  busyState.set(card.id, busy);
  if (!was || busy) return;
  const row = store.getSession(card.id);
  const lv = live.get(card.id);
  // A turn that failed before its first step (no AI connected) stores nothing and reports no error: only its
  // message stays in the outbox.
  reconcileOutbox(card.id);
  const unanswered = outbox.forSession(card.id).find((e) => e.error === 'failed' && (e.afterMsgId ?? 0) >= (row?.last_msg_id ?? 0));
  const error = lv?.error && Date.now() - lv.error.at < 120000 ? lv.error.text : unanswered ? unanswered.reason?.text || t('unanswered') : '';
  const failed = !!error;
  // An item's chat (ADR 0046): the entry opens the item; the push names only the plugin (no sender, no subject).
  const ic = card.itemChat ? itemChatOf(card.id) : null;
  const item = inbox.add({
    id: `${failed ? 'error' : 'done'}:${card.id}:${row?.last_msg_id ?? Date.now()}`,
    kind: failed ? 'error' : 'done', source: 'hermes', sessionId: card.id, title: card.title,
    text: truncate(error || card.activity.replace(/^💬\s*/, ''), 300),
    ...(card.quick ? { quick: true } : {}),
    ...(ic ? { itemChat: true, plugin: ic.plugin, pluginItem: ic.item } : {}),
  });
  if (item) {
    const mark = pushGate.session(card.id);
    notify({ about: item, category: failed ? 'error' : 'done', source: ic ? 'plugin' : 'hermes', title: ic ? ic.pluginName : card.title, body: failed ? t('nError') : t('nDone'), tag: `chat:${card.id}`, url: ic ? itemChatUrl(ic) : `#/${card.quick ? 'chat' : 'board'}/${encodeURIComponent(card.id)}`, ttl: 86400 }, { ...mark, limited: !!mark && !failed });
  }
}

// ---------- the system bot (src/system-bot.mjs, ADR 0032) ----------
// Shown under the name from Settings (default "Ace"); internally `system-bot`. Its runs are sessions in its own
// Hermes profile (<profile>-ace): own SOUL, memory and skills, the same tools as the served profile (cloned
// config), the board tools pointed at this board with the bot's own token. When that profile cannot be made, it
// runs in the served profile (fallback, shown in Settings).
const BOT_RUN_TIMEOUT = 10 * 60e3;
let botProfileBusy = null;
/** The bot's profile name once it exists (created through the gateway on first use), null in fallback. */
// The bot's profile, made Ace's own (ADR 0034, 0035), once per process and after the profile is created:
//   1. a profile from 0.11.0 (or a clone whose reset did not finish) is reset once: the user's memory and skills
//      out (backup-0.11.1/), see resetFromClone;
//      0.11.2: what a 0.11.1 migration left in USER.md goes too (resetLeftoverUser);
//   2. its MCP servers reduced to the read-only grants (every other server off; never one switched on);
//   3. the learning switches, approvals and the toolsets that are off (ensureBotConfig).
let botConfigDone = false;
function prepareBotProfile({ fresh = false } = {}) {
  if ((botConfigDone && !fresh) || !fs.existsSync(botProfile.home)) return;
  const tag = `system-bot: ${botProfile.name}:`;
  try {
    if (fresh || needsReset(botProfile.home)) {
      const r = resetFromClone(botProfile.home, HERMES_HOME, { fresh });
      console.log(`${tag} ${fresh ? 'new profile made Ace\'s own' : 'migrated to 0.11.1 (backup in backup-0.11.1/, config.yaml.pre-0.11.1)'}: memory ${r.memoryRemoved} removed / ${r.memoryKept} kept, USER.md ${r.userRemoved} removed, skills ${r.skillsMoved.length} ${fresh ? 'removed' : 'moved'} / ${r.skillsKept.length} kept (${r.skillsKept.join(', ') || '-'}), ${r.usageDropped} usage records dropped${r.ledger ? ', curator ledger moved' : ''}`);
    }
    const leftover = resetLeftoverUser(botProfile.home);
    if (leftover != null) console.log(`${tag} USER.md: ${leftover ? `${leftover} entries left from the clone removed (backup in backup-0.11.1/)` : 'nothing left from the clone'} (0.11.2)`);
    for (const c of reduceBotMcp(botProfile.home, HERMES_HOME)) console.log(`${tag} mcp_servers.${c.server}: ${c.change}`);
    const changed = ensureBotConfig(botProfile.home);
    if (changed.length) console.log(`${tag} set ${changed.join(', ')} in config.yaml`);
    assertBuiltins();
    botConfigDone = true;
  } catch (err) { console.warn(`${tag} could not prepare the profile: ${err.message}`); }
}
prepareBotProfile();

// The built-in rules (ADR 0037) in Ace's profile: the managed block of SOUL.md and the bundled ace-basics skill,
// put back on every start and before every run when they were edited, switched off or removed.
function assertBuiltins() {
  if (!fs.existsSync(botProfile.home)) return;
  const tag = `system-bot: ${botProfile.name}:`;
  try {
    if (ensureAceBasics(botProfile.home)) console.log(`${tag} built-in skill ace-basics restored`);
    if (ensureBotSoul(botProfile.home, settings.systemBot.name)) console.log(`${tag} built-in rules in SOUL.md restored`);
  } catch (err) { console.warn(`${tag} built-in rules: ${err.message}`); }
}

// A profile directory the gateway does not serve (moved or made outside Hermes, a gateway that missed the
// change) refuses every run with profile_mismatch: ask the gateway to rescan profiles/, at most once a minute.
let servedCheckedAt = 0;
async function ensureBotServed() {
  if (!gateway.connected || Date.now() - servedCheckedAt < 60e3) return;
  servedCheckedAt = Date.now();
  try {
    if (await gateway.serves(botProfile.home)) return;
    await gateway.rescanProfiles();
    const ok = await gateway.serves(botProfile.home);
    console.log(`system-bot: ${botProfile.name} was not served by the gateway; asked it to rescan profiles: ${ok ? 'served now' : 'still not served, restart the gateway (hermes gateway restart)'}`);
  } catch (err) { console.warn(`system-bot: could not check whether the gateway serves ${botProfile.name}: ${err.message}`); }
}

/** Grants a new profile its recommended data sources; tools of a server may become known only later. */
function startWithRecommended() {
  try {
    const names = grantRecommendedOnce({ botHome: botProfile.home, servedHome: HERMES_HOME, probed: botProbed });
    if (!names.length) return;
    console.log(`system-bot: recommended data sources granted to the new profile: ${names.join(', ')}`);
    mcpReloadDue = true;
    reloadMcp();
  } catch (err) { console.warn(`system-bot: recommended data sources: ${err.message}`); }
}

async function ensureBotProfile() {
  if (fs.existsSync(botProfile.home)) {
    if (botProfile.mode !== 'profile') { Object.assign(botProfile, { mode: 'profile', error: null }); ensureMcp(); }
    prepareBotProfile();
    startWithRecommended();
    await ensureBotServed();
    return botProfile.name;
  }
  if (botProfile.mode === 'fallback' && Date.now() - botProfile.failedAt < 3600e3) return null;
  if (!gateway.connected) throw new Error('Agentbox gateway not connected');
  botProfileBusy ||= (async () => {
    const name = settings.systemBot.name;
    const base = { name: botProfile.name, no_alias: true, description: `${name}, the system bot of the Agentbox board of profile ${PROFILE}`, soul: botSoul(name, PROFILE) };
    try {
      try {
        // The served profile's config (model, credentials); what is the user's is reset right after (ADR 0035).
        await gateway.call('profiles.create', { ...base, clone_from: PROFILE, clone_config: true }, 180000);
      } catch (err) {
        if (fs.existsSync(botProfile.home)) throw err;
        console.warn(`system-bot: profile ${botProfile.name} as a clone of ${PROFILE} failed (${err.message}); creating a fresh one`);
        await gateway.call('profiles.create', base, 180000);
      }
      Object.assign(botProfile, { mode: 'profile', error: null });
      console.log(`system-bot: created profile ${botProfile.name}`);
      systemBot?.resume('profile');
      prepareBotProfile({ fresh: true });
      writeBotState(botProfile.home, { ...readBotState(botProfile.home), startWithRecommended: true });
      startWithRecommended();
      // The model the user picked for Ace before the profile existed goes into it.
      if (settings.models.systemBot) try { writeBotModel(botProfile.home, settings.models.systemBot, HERMES_HOME); } catch (err) { console.warn(`system-bot: model: ${err.message}`); }
      ensureMcp();
    } catch (err) {
      Object.assign(botProfile, { mode: 'fallback', error: err.message, failedAt: Date.now() });
      console.warn(`system-bot: no profile of its own (${err.message}); its runs use profile ${PROFILE}`);
    } finally { botProfileBusy = null; }
  })();
  await botProfileBusy;
  return botProfile.mode === 'profile' ? botProfile.name : null;
}

/** One run: a hidden session in the bot's profile, the prompt, the final reply text (null on timeout or error). */
async function botRun({ prompt, title, model, provider }) {
  if (!gateway.connected) throw new Error('Agentbox gateway not connected');
  const profile = await ensureBotProfile();
  assertBuiltins();
  // In its own profile the model is the profile's (Settings write it there); the per-run pick is the fallback's.
  const { id } = await gateway.createSession({ title, hidden: true, ...(profile ? { profile } : { model, provider }) });
  systemBot.addSession(id);
  const reply = new Promise((resolve) => {
    const timer = setTimeout(() => { botWaiters.delete(id); resolve(null); }, BOT_RUN_TIMEOUT);
    timer.unref?.();
    botWaiters.set(id, { text: '', resolve: (v) => { clearTimeout(timer); botWaiters.delete(id); resolve(v); } });
  });
  try { await gateway.submit(id, { text: prompt }); } catch (err) { botWaiters.get(id)?.resolve(null); throw err; }
  return { text: await reply, sessionId: id };
}

/**
 * One question to the model, e.g. the judge of a rule Ace wants to keep (0.12.1): a hidden session in his profile
 * WITHOUT tools (`toolsets: []`), the reply text (null on timeout or error).
 */
async function botJudge(prompt, what = 'rule check') {
  if (!gateway.connected) return null;
  const profile = await ensureBotProfile();
  const { id } = await gateway.createSession({ title: `${settings.systemBot.name} · ${what}`, hidden: true, toolsets: [], ...(profile ? { profile } : {}) });
  systemBot.addSession(id);
  const reply = botReply(id);
  try { await gateway.submit(id, { text: prompt }); } catch (err) { botWaiters.get(id)?.resolve(null); throw err; }
  return reply;
}

/** Waits for the final reply of the bot's session `id` (null on timeout or error). */
function botReply(id, ms = BOT_RUN_TIMEOUT) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { botWaiters.delete(id); resolve(null); }, ms);
    timer.unref?.();
    botWaiters.set(id, { text: '', resolve: (v) => { clearTimeout(timer); botWaiters.delete(id); resolve(v); } });
  });
}

/**
 * One turn of a conversation with the bot (a reply to its post, ADR 0034): the session in its profile, created
 * with the first turn and kept for the next ones. A session the gateway lost (restart) is started again with
 * the conversation so far as context.
 */
async function botTalk({ sessionId, prompt, transcript, about, title, model, provider, helper = false }) {
  if (!gateway.connected) throw new Error('Agentbox gateway not connected');
  if (sessionId) {
    const reply = botReply(sessionId);
    try {
      await gateway.submit(sessionId, { text: prompt });
      return { text: await reply, sessionId };
    } catch (err) {
      botWaiters.get(sessionId)?.resolve(null);
      console.warn(`system-bot: conversation ${sessionId} is gone (${err.message}); starting it again`);
    }
  }
  const profile = await ensureBotProfile();
  const { id } = await gateway.createSession({ title, hidden: true, ...(profile ? { profile } : { model, provider }) });
  systemBot.addSession(id);
  const name = settings.systemBot.name;
  const history = sessionId ? (helper ? transcript : transcript.slice(0, -1)).map((m) => `${m.role === 'bot' ? name : 'User'}: ${m.text}`).join('\n\n') : '';
  const text = sessionId
    ? buildConversationPrompt({ name, autonomy: settings.systemBot.autonomy, post: about.post, context: { ...about.context, conversationSoFar: clip(history, 6000) }, rules: systemBot.data.rules, text: helper ? prompt : transcript.at(-1)?.text, helper, sources: botSources(), helpers: helperRecipients(), boxes: liveBoxes(), projects: botProjects() })
    : prompt;
  const reply = botReply(id);
  try { await gateway.submit(id, { text }); } catch (err) { botWaiters.get(id)?.resolve(null); throw err; }
  return { text: await reply, sessionId: id };
}

/**
 * Hermes' own learning for one of the bot's sessions: `/refine <focus>` through the gateway (slash.exec), which
 * forks its background review of memory and skills in the bot's profile. The gateway refuses while the
 * session's turn still winds down: tried again a few times.
 */
async function botReview({ sessionId, focus }) {
  for (let i = 0; i < 4; i++) {
    const r = await gateway.call('slash.exec', { session_id: sessionId, command: `/refine ${focus}` }, 60000);
    const out = String(r?.output || '');
    if (!/is running|wait for the turn/i.test(out)) return out;
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
  return 'review not started: the session stayed busy';
}

// Gateway events of the bot's sessions: the reply text, and requests nobody can answer there. Approvals are
// declined (a guardrail: commands that need one are the user's call); a clarify question gets "decide yourself".
function botGatewayEvent(id, ev) {
  const w = botWaiters.get(id);
  const p = ev.payload || {};
  const generation = ev.execution_generation ?? p.execution_generation;
  if (ev.type === 'message.delta' && w && p.text) w.text += p.text;
  else if (ev.type === 'message.complete' && w) w.resolve(p.error ? null : (typeof p.text === 'string' && p.text.trim() ? p.text : w.text));
  else if (ev.type === 'approval.request' && p.prompt_id) {
    systemBot?.note({ key: 'guardrail', outcome: 'declined', reason: `approval declined: ${clip(p.description || p.command || '', 160)}` });
    gateway.respondApproval(id, { generation, promptId: p.prompt_id, choice: 'deny' }).catch((err) => console.warn(`system-bot: decline approval: ${err.message}`));
  } else if (ev.type === 'clarify.request' && p.prompt_id) {
    gateway.respondClarify(id, { generation, promptId: p.prompt_id, answer: 'Nobody can answer here. Decide yourself within your guardrails, or ask the user in your final JSON (involve "ask").' }).catch(() => {});
  }
}

/** A request of a helper: only "once" or "deny" (nothing here may be allowed for later), its clock stands still. */
function consultPrompt(id, pr) {
  const lv = getLive(id);
  const generation = pr.execution_generation ?? lv.generation;
  const decline = () => gateway.respondApproval(id, { generation, promptId: pr.prompt_id, choice: 'deny' }).catch((err) => console.warn(`system-bot: decline approval: ${err.message}`));
  if (pr.kind === 'clarify') {
    lv.prompts.delete(pr.prompt_id);
    consults.asked(id, pr.question);
    gateway.respondClarify(id, { generation, promptId: pr.prompt_id, answer: 'Nobody can answer here. Go on with what you know and put the open question into your answer.' }).catch(() => {});
    return;
  }
  const choices = (pr.choices || []).filter((c) => c === 'once' || c === 'deny');
  if (!choices.includes('once') || !consults.request(id, pr.prompt_id, [pr.description, pr.command].filter(Boolean).join(' · '))) { lv.prompts.delete(pr.prompt_id); decline(); return; }
  const mine = { ...pr, choices };
  lv.prompts.set(pr.prompt_id, mine);
  recordRequest(id, mine);
}

/** Gateway events of a helper's session: its reply, its requests. Ace never answers one; the user does (inbox). */
function consultGatewayEvent(id, ev) {
  const lv = getLive(id);
  const p = ev.payload || {};
  if (ev.execution_generation != null) lv.generation = ev.execution_generation;
  const settle = (promptId, how) => {
    const pr = lv.prompts.get(promptId);
    if (!pr) return; // answered here already
    lv.prompts.delete(promptId);
    if (pr.answered) { consults.settled(id, promptId, pr.answered); return; } // being answered here right now
    // Hermes says only that it is settled: after its time limit nobody answered, before it somebody did elsewhere.
    // Without a known limit it counts as unanswered, so that it is never lost.
    const deadline = pr.deadline_at ? Number(pr.deadline_at) * 1000 : pr.timeout_s ? pr.at + Number(pr.timeout_s) * 1000 : 0;
    const expired = how === 'expired' || Date.now() >= deadline - 1000;
    consults.settled(id, promptId, expired ? 'expired' : 'elsewhere');
    settledElsewhere(promptId, expired ? 'expired' : 'elsewhere');
    pushInbox();
  };
  switch (ev.type) {
    case 'message.delta': if (p.text) consults.delta(id, p.text); break;
    case 'message.complete':
      for (const k of [...lv.prompts.keys()]) settle(k, 'expired');
      consults.complete(id, { text: p.text, error: p.error });
      break;
    case 'approval.request':
    case 'clarify.request':
      if (p.prompt_id) consultPrompt(id, { kind: ev.type.split('.')[0], ...p, at: Date.now() });
      break;
    case 'approval.settled': case 'clarify.settled': settle(p.prompt_id); break;
    case 'approval.cancelled': for (const k of [...lv.prompts.keys()]) settle(k, 'expired'); break; // nobody answered it
    default:
  }
}

/** Whom Ace can ask: every profile of this Hermes home but Ace himself and other boards' system bots. */
function helperRecipients() {
  const root = hermesRoot(HERMES_HOME);
  return listProfiles(root, { served: PROFILE, ace: botProfile.name })
    .filter((p) => p.name !== botProfile.name && !fs.existsSync(path.join(profileHome(root, p.name) || root, BOT_STATE_FILE)));
}

const consultHome = (name) => {
  const home = name === PROFILE ? HERMES_HOME : profileHome(hermesRoot(HERMES_HOME), name);
  if (!home) throw new Error(`no profile ${name}`);
  return home;
};
const consultIo = {
  served: PROFILE,
  recipients: helperRecipients,
  home: consultHome,
  project: (input) => toolProject(input, true),
  connected: () => gateway.connected,
  ready: async (profile, home) => {
    if (!gateway.connected) throw new Error('Agentbox gateway not connected');
    if (!(await gateway.serves(home))) throw new Error('the gateway does not serve this profile');
    const busy = consults.open().some((c) => c.profile === profile && c.sessionId);
    if (await ensureConsultPlugin({ home, busy, run: (args) => hermesAdmin.run(adminProfile(profile), args), reload: (h) => gateway.reloadPlugins(h) })) console.log(`system-bot: ${profile}: plugin agentbox-consult put in place`);
  },
  // The first session of a profile after a gateway start connects its MCP servers: longer than a plain call.
  create: async ({ title, profile, toolsets, cwd }) => (await gateway.createSession({ title, hidden: true, toolsets, ...(profile === PROFILE ? {} : { profile }), ...(cwd ? { cwd } : {}), timeoutMs: 120000 })).id,
  // The plugin's own method: a gateway without the plugin (or with it off) does not know it, which refuses the consult.
  arm: async (id, policy) => {
    for (let i = 0; ; i++) {
      try { return await gateway.call('plugin.agentbox-consult.arm', { session_id: id, policy }); } catch (err) {
        if (i >= 2) throw err;
        await gateway.reloadPlugins(consultHome(consults.profileOf(id))).catch(() => {});
        await new Promise((r) => setTimeout(r, 500 * (i + 1)));
      }
    }
  },
  submit: (id, text) => gateway.submit(id, { text }),
  resume: (id) => gateway.resume(id),
  stop: async (id, ended) => {
    // The policy first: from here on no tool runs in that session, whatever the interrupt does.
    try { await gateway.call('plugin.agentbox-consult.close', { session_id: id }); } finally {
      try { if (!ended) await gateway.interrupt(id, live.get(id)?.generation); } finally {
        gateway.subscribed.delete(id);
        live.delete(id);
      }
    }
  },
  lapsed: helperLapsed,
  // Ace did not post about it: a push, in place of the one that asked.
  unseen: (c) => {
    const x = lapsedItems(c.id).find((i) => !i.read && !people?.readByAnybody(i.id) && !i.helper.expired.asked);
    if (x) notify({ about: x, category: 'approval', source: 'hermes', title: x.title, body: t('nLapsed'), tag: x.id, url: `#/inbox/item/${encodeURIComponent(x.id)}`, ttl: 86400 });
  },
  again: (id, ok) => patchLapsed(id, { asked: ok }, { read: ok }),
  dropRequests: (id, how) => {
    const lv = live.get(id);
    if (!lv?.prompts.size) return;
    for (const k of lv.prompts.keys()) settledElsewhere(k, how);
    lv.prompts.clear();
    pushInbox();
  },
};

// ---------- Ace and connected boxes (ADR 0055, src/boxes/ace.mjs) ----------
const boxesProfile = botProfileName(PROFILE, 'boxes');
const boxHelp = boxHelpers({
  gateway,
  root: hermesRoot(HERMES_HOME),
  served: { name: PROFILE, home: HERMES_HOME },
  solo: { name: boxesProfile, home: path.join(hermesRoot(HERMES_HOME), 'profiles', boxesProfile) },
  consult: consultIo,
  adopt: (id, profile) => consults.adopt(id, profile),
  name: () => settings.systemBot.name,
  ask: async (id, text, ms) => {
    const reply = botReply(id, ms);
    try { await gateway.submit(id, { text }); } catch (err) { botWaiters.get(id)?.resolve(null); throw err; }
    return reply;
  },
});
gateway.on('status', (up) => { if (up && boxes) boxHelp.tidy().catch((err) => console.warn(`boxes: ${err.message}`)); });
const liveBoxes = () => (boxes?.list() || []).filter((b) => b.state === 'active');
const personsOf = (ids) => ids.map((id) => people.active(id));
const aceDeps = {
  name: () => settings.systemBot.name,
  autonomy: () => settings.systemBot.autonomy,
  get alone() { return cfg.boxesSelf && settings.systemBot.enabled; },
  host: os.hostname(),
  log: (line) => console.warn(line),
  ready: async () => settings.systemBot.enabled && gateway.whenConnected(180e3),
  connected: () => gateway.connected,
  solo: boxHelp.solo,
  // Switched off he looks at nothing: the question goes to its person without a suggestion.
  reader: async (prompt) => (settings.systemBot.enabled ? boxHelp.reader(prompt) : null),
  asking: askingPeople,
  may: (ids) => personsOf(ids).every((who) => who && can(who, 'cards.write')),
  readsAll: (ids) => personsOf(ids).every((who) => who && can(who, 'cards.all')),
  acted: (runs) => systemBot.data.actions.some((a) => runs.includes(a.runId)),
  /** A card that can go on, and that all of `ids` see. */
  card: (id, ids = []) => {
    const card = isBotPost(id) || String(id).startsWith('draft:') ? null : cardById(id);
    if (!card || card.archivedAt || board.data.overrides[card.id]?.column === 'done') return null;
    return personsOf(ids).every((who) => who && sees(who, card.id)) ? { id: card.id, title: card.title } : null;
  },
  runningChats: () => [...live].filter(([id, lv]) => lv.running && !systemBot.isOwn(id)).map(([id]) => id),
  // The last thing written there: a message of the user, or a note of ours, another box or Ace.
  turnOf: (id) => {
    const last = threadMessages(id).findLast((m) => m.role === 'user' || m.role === 'event');
    const byAce = botSent.get(id) && last?.ts * 1000 >= botSent.get(id);
    return { people: [...(turns.get(id) || [cardPeople.lastWriter(id)])].filter(Boolean), byUser: last?.role === 'user' && !byAce };
  },
  wakeCard: async (id, text, ids) => {
    const lv = getLive(id);
    const busy = sessionRunning(id);
    await gateway.submit(id, { text });
    cardPeople.sentFor(id, ids);
    turns.set(id, new Set([...(busy ? turns.get(id) || [cardPeople.lastWriter(id)] : []), ...ids]));
    if (!busy) Object.assign(lv, { running: true, activity: t('started') });
    lv.at = Date.now();
    pushCard(id);
  },
  wakeBot: (q) => systemBot.wake({ id: `box-${q.id}-${q.state}`, type: 'box.answer', kind: 'consult', source: 'box', key: `consult:box:${q.id}`, consultId: `box:${q.id}`, cardId: null, title: clip(q.text, 120), text: q.state, actor: null, at: Date.now() }),
};

/** What a run sees: the card (column, override, agents, the last messages) and a signature of its state. */
async function botContext(key, evs) {
  const cardId = evs.map((e) => e.cardId).find(Boolean);
  const context = { profile: PROFILE, now: new Date().toISOString() };
  const consultId = evs.map((e) => e.consultId).find(Boolean);
  if (consultId) context.consult = systemBot.consultsOf().context(consultId);
  let sig;
  let title;
  if (cardId && !isBotPost(cardId)) {
    const card = cardById(cardId);
    if (card) {
      const ov = board.data.overrides[cardId];
      title = card.title;
      context.card = {
        id: cardId, title: card.title, project: projects.get(card.project)?.name || 'Default', column: card.column, autoColumn: card.autoColumn, chatTab: !!card.quick,
        override: ov ? { column: ov.column, by: ov.by || 'user' } : null, running: card.running, activity: card.activity,
        firstPrompt: card.initialPrompt, updatedAt: new Date(card.updatedAt * 1000).toISOString(), openRequests: card.pending.length,
        limited: !!card.limit, archived: !!card.archivedAt, snoozedUntil: card.snoozedUntil ? new Date(card.snoozedUntil * 1000).toISOString() : null,
        agents: card.agents.map((a) => ({ title: a.title, state: a.state, status: a.status, ...(a.providerLabel ? { provider: a.providerLabel } : {}) })),
      };
      // The newest messages, the user's own marked (the built-in freshness rule: read them before posting).
      const msgs = threadMessages(cardId).filter((m) => ['user', 'assistant', 'event'].includes(m.role));
      context.thread = msgs.slice(-12).map((m) => ({ role: m.role, text: clip(m.text, 800), at: m.ts ? new Date(m.ts * 1000).toISOString() : null }));
      const lastUser = msgs.filter((m) => m.role === 'user').at(-1);
      if (lastUser) context.userSaidLast = { text: clip(lastUser.text, 800), at: lastUser.ts ? new Date(lastUser.ts * 1000).toISOString() : null };
      const row = store.getSession(cardId);
      // The card's state plus what the events say (not their ids): the same notice about an unchanged card
      // again is no reason to ask the model again.
      sig = [card.column, row?.last_msg_id ?? 0, card.agents.map((a) => a.state).join(','), card.pending.length, [...new Set(evs.map((e) => `${e.type}:${e.title || ''}:${e.text || ''}`))].sort().join(',')].join('|');
    }
  }
  const mine = systemBot.data.actions.filter((a) => cardId && a.cardId === cardId).slice(0, 5);
  if (mine.length) context.yourEarlierActions = mine.map((a) => ({ kind: a.kind, column: a.column, at: new Date(a.at).toISOString(), undone: !!a.undone }));
  return { sig, context, cardId, title };
}

/**
 * Why a post about a card is no longer needed since `since` (ms), or null (the built-in freshness rule, ADR 0037):
 * the user wrote in the card, the agent goes on, the card is done or archived.
 */
function botResolved(cardId, since, { keepDone = false } = {}) {
  if (!cardId || isBotPost(cardId) || String(cardId).startsWith('draft:')) return null;
  const card = cardById(cardId);
  if (!card) return null;
  if (card.archivedAt) return 'the card was archived';
  // keepDone: Ace moved the card to Done in the run of this post and asks about an optional step (built-in rule
  // "optional-done"): Done is where the card belongs, not what resolves the question.
  if (card.column === 'done' && !keepDone) return 'the card is done';
  const lastUser = threadMessages(cardId).filter((m) => m.role === 'user').at(-1);
  if (lastUser?.ts && lastUser.ts * 1000 > since) return 'the user wrote in the card';
  if (card.running) return 'the agent goes on';
  return null;
}

/** On every card change: Ace's open posts about it are withdrawn once it is resolved (ADR 0037). */
function botWithdrawCheck(card) {
  if (!systemBot?.hasOpen(card.id)) return;
  systemBot.withdrawResolved(card.id, (p) => botResolved(card.id, p.at, { keepDone: !!p.closedDone })).catch((err) => console.warn(`system-bot: withdraw: ${err.message}`));
}

/** Archives one of Ace's posts because it was resolved (state 'withdrawn', with why); undone by restoring it. */
function botWithdrawPost(postId, reason) {
  const q = quick.get(postId);
  if (!q || q.author !== BOT_ACTOR || archives.get(postId) || (q.bot?.state && q.bot.state !== 'later')) return false;
  quick.update(postId, { bot: { ...(q.bot || {}), state: 'withdrawn', withdrawn: { at: Date.now(), reason } } });
  snoozes.clear(postId);
  archives.archive(postId, { msgId: 0 });
  broadcast('quick', botPostItem(postId));
  // The post told of an approval that ran out: without it the inbox entry has to.
  for (const x of inbox.items.filter((i) => i.helper?.expired?.postId === postId && !i.helper.expired.asked)) patchLapsed(x.helper.expired.consultId, { postId: null }, { read: false });
  return true;
}

/** Undoes one recorded action of the bot from what it stored before. */
async function botUndo(a) {
  if (a.kind === 'hermes') {
    if (!a.before?.undo) return false;
    const r = String(a.before.undo.op || '').startsWith('ab') ? await agentboxAdmin().undo(a.before.undo) : await hermesAdmin.undo(a.before.undo);
    console.log(`system-bot: undone ${a.title} (${r.kind})`);
    return true;
  }
  const id = a.cardId;
  if (!id) return false;
  const b = a.before || {};
  const row = isBotPost(id) ? null : store.getSession(id);
  switch (a.kind) {
    case 'move':
      if (!row) return false;
      if (b.override) board.data.overrides[id] = b.override; else delete board.data.overrides[id];
      board.save();
      break;
    case 'archive': archives.unarchive(id); break;
    case 'unarchive': archives.archive(id, { msgId: row?.last_msg_id ?? 0 }); break;
    case 'snooze':
    case 'unsnooze':
      if (b.snooze && b.snooze.until * 1000 > Date.now()) snoozes.snooze(id, b.snooze.until, { msgId: b.snooze.msgId ?? 0 });
      else snoozes.clear(id);
      break;
    default: return false;
  }
  pushCard(id, true);
  return true;
}

/** A post in the Chat tab: a feed entry of its own (no session until the user replies), and a push. */
function botPost({ name, involve, urgent = false, message, details, cardId, cardTitle, proposal, choices = [], actions, push, runId, reason, heldAt = null, chatContext = null, suggestion = null }) {
  const id = `${BOT_POST}${crypto.randomUUID()}`;
  // A run after an approval ran out: the post itself says what was not executed, and the inbox entry is read then.
  const lapsed = runId ? consults?.list.find((c) => c.runs.includes(runId) && c.requests.some((r) => r.state === 'expired')) : null;
  if (lapsed) {
    details = [details, ...lapsed.requests.filter((r) => r.state === 'expired').map((r) => { const { tool, args } = requestOf(r.text); return t('helperLapsed', { call: [tool, args].filter(Boolean).join(' ') }); })].filter(Boolean).join('\n\n');
    patchLapsed(lapsed.id, { postId: id }, { read: true });
  }
  // The full text, never cut (0.12.0); the feed shows it collapsed with "Mehr anzeigen".
  // heldAt: a proposal the daily budget held back since then (0.12.1), shown now.
  quick.add(id, { text: message, author: BOT_ACTOR, bot: { name, involve, cardId, cardTitle, proposal, choices, ...(details ? { details } : {}), ...(heldAt ? { heldAt } : {}), ...(chatContext != null ? { chatContext } : {}), ...(suggestion ? { suggestion } : {}), actions, runId, reason, state: null } });
  broadcast('quick', botPostItem(id));
  if (push) notify({ about: { kind: 'post', sessionId: id, ...(suggestion ? { right: 'apps.manage' } : {}) }, category: 'systemBot', source: 'hermes', urgent: involve === 'ask', title: name, body: truncate(message, 160), tag: `sysbot:${id}`, url: `#/chat/${encodeURIComponent(id)}`, ttl: 86400 }, { urgent, limited: involve === 'propose', paid: BUDGET_KINDS.includes(involve) && !suggestion });
  console.log(`system-bot: ${name} ${involve}: "${truncate(message, 100)}"${push ? '' : ' (quiet)'}`);
  return id;
}

function publishFeedback(data) {
  const text = [data.reaction, data.message && `on "${truncate(data.message, 120)}"`, data.reply && `reply: ${truncate(data.reply, 200)}`].filter(Boolean).join(' ');
  events.publish({ type: 'feedback', kind: 'feedback', source: 'user', cardId: data.cardId || null, title: data.title || null, text, actor: 'user', data });
}

function publishColumn(card, prev) {
  const ov = board.data.overrides[card.id];
  // Who moved it: the override's author when it was just set, else the board itself (auto).
  const by = ov && ov.column === card.column && Date.now() - ov.at < 15000 ? ov.by || 'user' : null;
  events.publish({ type: 'column', source: 'board', cardId: card.id, title: card.title, text: `${prev} → ${card.column}`, actor: by, data: { from: prev, to: card.column, by: by || 'auto' } });
  // A hand move after a move of the bot: feedback, once per bot move.
  if (by && by !== BOT_ACTOR && systemBot) {
    const last = systemBot.data.actions.find((a) => a.cardId === card.id && a.kind === 'move');
    if (last && !last.undone && !last.feedback && last.column !== card.column && Date.now() - last.at < 7 * 86400e3) {
      last.feedback = 'manual-move';
      systemBot.save();
      publishFeedback({ reaction: 'manual-move', cardId: card.id, title: card.title, from: last.column, to: card.column });
    }
  }
}

// Inbox entries are where most sources already report (turns, agents, cron, webhooks, notify, plugins, snoozes).
const INBOX_TYPES = { done: 'turn.done', error: 'turn.error', approval: 'turn.ask', clarify: 'turn.ask', permission: 'agent.permission', 'agent-done': 'agent.done', 'agent-error': 'agent.error', 'agent-limit': 'agent.limit', snooze: 'inbox', automation: 'inbox' };
const publishedInbox = new Set();
const botSent = new Map(); // cardId -> when the bot last wrote into it (its turn's end is the bot's own doing)
function publishInboxItem(item) {
  if (!item?.id || item.resolution || publishedInbox.has(item.id)) return;
  publishedInbox.add(item.id);
  if (publishedInbox.size > 3000) publishedInbox.delete(publishedInbox.values().next().value);
  if (item.group === 'Agentbox' || item.kind === 'signin') return; // the backend's own notes, and what is for one person alone
  const sid = item.sessionId || null;
  if (item.helper || item.itemChat || (sid && (systemBot?.isOwn(sid) || isBotPost(sid) || itemChatOf(sid)))) return; // an item's chat: no events for Ace (ADR 0046)
  const type = INBOX_TYPES[item.kind] || 'inbox';
  // Chat-tab turns: the user is in that conversation already.
  if (item.quick && type.startsWith('turn.')) return;
  const own = sid && type.startsWith('turn.') && Date.now() - (botSent.get(sid) || 0) < 30 * 60e3;
  events.publish({
    type, source: item.source || 'hermes', group: item.group || item.kind, cardId: sid, title: item.title || item.agentTitle, text: item.text,
    actor: own ? BOT_ACTOR : null,
    data: { kind: item.kind, ...(item.providerLabel ? { provider: item.providerLabel } : {}), ...(item.status ? { status: item.status } : {}), ...(item.agentTitle ? { agent: item.agentTitle } : {}), ...(item.level ? { level: item.level } : {}) },
  });
}

// Cards waiting for the user for a long time without activity: one event per card and state.
const idleSent = new Map();
function idleSweep() {
  const c = settings.systemBot;
  if (!c.enabled || !c.events.idle || !systemBot) return;
  const now = Date.now() / 1000;
  try {
    for (const row of store.listSessions({ limit: 300, systemSources: [...SYSTEM_SOURCES], excludeIds: [...quick.ids(), ...systemBot.ownIds()] })) {
      if (archives.get(row.id) || snoozes.get(row.id) || isEmptyShell(row)) continue;
      const card = toCard(row);
      if (card.system || card.column !== 'waiting' || card.running || card.pending.length || card.limit || now - card.updatedAt < c.idleHours * 3600) continue;
      if (idleSent.get(row.id) === (row.last_msg_id ?? 0)) continue;
      idleSent.set(row.id, row.last_msg_id ?? 0);
      events.publish({ type: 'idle', source: 'board', cardId: row.id, title: card.title, text: `waiting for ${Math.round((now - card.updatedAt) / 3600)} h without activity` });
    }
  } catch (err) { console.warn(`system-bot: idle sweep: ${err.message}`); }
}
setInterval(idleSweep, 10 * 60e3).unref();

// ---------- what the assistant costs this month (src/spend.mjs, Settings → Usage) ----------
const spend = new SpendMeter(cfg.dataDir, {
  profiles: () => profileHomes(hermesRoot(HERMES_HOME)),
  onLimit: ({ usd, limit }) => {
    const amount = `$${usd.toFixed(2)}`;
    notifyAutomation(inbox.add({ ...parseNotify({ title: t('spendTitle', { amount }), group: 'Agentbox', level: 'warn', text: t('spendText', { limit: `$${limit}` }) }), right: 'usage.view' }));
  },
});
setInterval(() => spend.look(), 10 * 60e3).unref();
const prices = new Prices(cfg.dataDir);
if (cfg.prices) {
  prices.refresh();
  setInterval(() => prices.refresh(), 3600e3).unref();
}
setTimeout(idleSweep, 60e3).unref();

systemBot = new SystemBot(cfg.dataDir, {
  scriptCount: () => pushGate.scriptCount(),
  settings: () => settings.data,
  context: botContext,
  run: botRun,
  undo: botUndo,
  post: botPost,
  isPosted: (id) => quick.has(id) && !archives.get(id),
  talk: botTalk,
  review: botReview,
  sources: () => botSources(),
  fresh: ({ cardId, since, keepDone }) => botResolved(cardId, since, { keepDone }),
  judgeRule: (prompt) => botJudge(prompt),
  consults: () => (boxes ? wakesOf(() => consults, boxes.ace) : consults),
  helpers: () => helperRecipients(),
  boxes: () => liveBoxes(),
  projects: () => botProjects(),
  withdraw: (postId, reason) => botWithdrawPost(postId, reason),
  // Runs paused after gateway refusals in a row: one inbox entry per streak (the note is in Settings → Ace).
  paused: (pz) => {
    const name = settings.systemBot.name;
    const code = `${pz.code}${pz.detail ? `: ${pz.detail}` : ''}`;
    inbox.add({ ...parseNotify({ title: t('botPausedTitle', { name }), group: 'Agentbox', level: 'warn', text: t('botPausedText', { name, n: pz.count, code, min: Math.round((pz.until - pz.at) / 60e3) }) }), right: 'ace.manage' });
    pushInbox();
  },
  // A conversation changed: its feed entry, and the open thread refetches.
  changed: (postId) => { if (quick.has(postId)) { broadcast('quick', botPostItem(postId)); broadcast('reload', { id: postId, final: !systemBot?.convo(postId)?.running }); } },
});
if (install === 'agentbox') {
  const day = cfg.suggestDayS * 1000;
  suggestions = new AceSuggestions(cfg.dataDir, {
    day,
    settings: () => settings.systemBot,
    switchOff: () => settings.update({ systemBot: { suggest: false } }),
    read: boxReader(),
    tasks: (since) => store.listSessions({ limit: 200, sinceTs: since / 1000, systemSources: [...SYSTEM_SOURCES], excludeIds: systemBot.ownIds() })
      .filter((row) => row.first_prompt && !itemChatOf(row.id))
      .map((row) => ({ id: row.id, title: sessionTitle(row.id) || '', text: cleanPrompt(row.first_prompt), project: projects.get(projects.forPath(row.cwd))?.name || null })),
    ask: (prompt) => botJudge(prompt, 'daily look'),
    post: ({ message, suggestion, push }) => botPost({ name: settings.systemBot.name, involve: 'propose', message, suggestion, push, actions: [], cardId: null, cardTitle: null, proposal: null, runId: null, reason: null }),
    isOpen: (id) => quick.has(id) && !archives.get(id),
    done: (id) => { if (quick.has(id)) closeSuggestion(id, 'yes'); },
  });
  const look = () => suggestions.tick();
  setInterval(look, Math.min(10 * 60e3, day / 5)).unref();
  setTimeout(look, Math.min(60e3, day / 5)).unref();
}
consults = new Consults(systemBot, consultIo);
consults.restore();
if (boxes) boxes.ace = createAce(boxes.forAce(), aceDeps);
let consultsStarted = false;
gateway.on('status', (up) => {
  if (!up) return;
  const started = !consultsStarted;
  consultsStarted = true;
  consults.recoverAll({ started }).catch((err) => console.warn(`system-bot: consults: ${err.message}`));
});
setInterval(() => consults.sweep(), 15000).unref();
events.on('event', (e) => systemBot.offer(e));
// The bot's sessions live in its own Hermes profile: every gateway call about one names that profile (see
// HermesGateway#call), also for sessions from before a restart (a conversation goes on in its session).
// A helper's session lives in its recipient's profile (none to name when that is the served one).
gateway.profileOf = (id) => (consults.owns(id) ? (consults.profileOf(id) === PROFILE ? null : consults.profileOf(id)) : botProfile.mode === 'profile' && systemBot.isOwn(id) ? botProfile.name : null);
function systemBotSettingsChanged(now, before) {
  // A change of the settings may be what fixes refused runs: a paused bot tries again.
  systemBot?.resume('settings');
  systemBot?.schedule();
  // A higher push budget or a switched-off hold lets held pushes out now.
  pushGate.tick().catch(pushError);
  // A higher budget lets held-back posts out now (0.12.1).
  if (now.systemBot.budgetPerDay !== before.systemBot.budgetPerDay) systemBot?.flushPending().catch((err) => console.warn(`system-bot: held posts: ${err.message}`));
  if (now.systemBot.enabled && !before.systemBot.enabled) ensureBotProfile().catch(() => {});
  if (now.systemBot.suggest && !before.systemBot.suggest) suggestions?.restart();
}
gateway.on('status', (up) => { if (up && settings.systemBot.enabled) ensureBotProfile().catch(() => {}); });

/** A write of the bot through its token: recorded with what undoes it, once it went through. */
function trackBotAction(req, res, p) {
  const body = req.jsonBody || {};
  const act = actionOf(req.method, p, body);
  if (!act) return;
  const before = {};
  if (act.cardId) {
    const ov = board.data.overrides[act.cardId];
    const sn = snoozes.get(act.cardId);
    Object.assign(before, { override: ov ? { ...ov } : null, snooze: sn ? { ...sn } : null, archived: !!archives.get(act.cardId) });
  }
  const title = act.cardId ? sessionTitle(act.cardId) || cardById(act.cardId)?.title || act.cardId : clip(body.title || body.text || '', 80);
  res.on('finish', () => {
    if (res.statusCode >= 300) return;
    systemBot.recordAction({ kind: act.kind, cardId: act.cardId, title, column: act.column, before, undoable: act.undoable, detail: act.kind === 'send' || act.kind === 'chat' || act.kind === 'create' || act.kind === 'draft' ? clip(body.text || '', 160) : '' });
    if (act.kind === 'send' && act.cardId) botSent.set(act.cardId, Date.now());
  });
}

/**
 * What botAllowed needs to know about the bot's request: whether the user asked for it (a conversation turn
 * with the user), and whether a message into a card relays the user's own instruction (the card waits for an
 * answer and its thread holds the user's own words).
 */
function botAllowCtx(p) {
  // A turn woken by a helper's answer has no word of the user in it (ADR 0043).
  const userAsked = !!systemBot?.running?.convo && !systemBot.running.consult;
  let relay = false;
  const m = p.match(/^\/api\/sessions\/([^/]+)\/messages$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const card = !isBotPost(id) && !quick.has(id) ? cardById(id) : null;
    // The agent spoke last (it waits for an answer) and the user's own words are in the thread.
    const msgs = card && !card.running ? threadMessages(id).filter((x) => x.role === 'user' || x.role === 'assistant') : [];
    relay = msgs.at(-1)?.role === 'assistant' && msgs.some((x) => x.role === 'user' && !(botSent.get(id) && x.ts * 1000 >= botSent.get(id)));
  }
  return { userAsked, relay };
}

/**
 * The built-in rule "relay" (0.12.1) on a message of the bot into a card: it must not claim an approval the user
 * never gave (the user's own words: the card thread, the conversation with Ace); sent only because it relays the
 * user's instruction (autonomy normal, no conversation), it must quote the user's words. Null when fine.
 */
function botRelayRefusal(method, p, body, ctx) {
  const m = method === 'POST' && p.match(/^\/api\/sessions\/([^/]+)\/messages$/);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  const said = threadMessages(id).filter((x) => x.role === 'user' && x.text && !(botSent.get(id) && x.ts * 1000 >= botSent.get(id))).map((x) => String(x.text));
  const convo = systemBot?.running?.convo ? systemBot.convo(systemBot.running.convo) : null;
  for (const x of convo?.messages || []) if (x.role === 'user') said.push(x.text);
  const why = relayCheck(body?.text, said, { quote: !!ctx.relay && !ctx.userAsked && settings.systemBot.autonomy !== 'full' });
  return why ? `not sent: ${why}` : null;
}

/** The Hermes administration routes of the bot's token (src/hermes-admin.mjs); writes go into its action log. */
async function hermesAdminRoute(req, p, url) {
  const body = req.method === 'POST' ? (req.jsonBody || {}) : {};
  const profile = (req.method === 'GET' ? url.searchParams.get('profile') : body.profile) === 'own' ? 'own' : 'served';
  let m;
  if (p === '/api/admin/hermes/cron') return { profile, jobs: hermesAdmin.jobs(profile) };
  if (p === '/api/admin/hermes/config' && req.method === 'GET') return { profile, key: url.searchParams.get('key'), value: await hermesAdmin.configGet(url.searchParams.get('key'), profile) };
  let r;
  if ((m = p.match(/^\/api\/admin\/hermes\/cron\/([\w-]+)$/))) r = await hermesAdmin.cron(String(body.op || ''), m[1], body, profile);
  else if (p === '/api/admin/hermes/config') r = await hermesAdmin.config(String(body.op || 'set'), String(body.key || ''), body.value, profile);
  else if ((m = p.match(/^\/api\/admin\/hermes\/plugins\/([^/]+)$/))) r = await hermesAdmin.plugin(decodeURIComponent(m[1]), body.enabled !== false, profile);
  else if ((m = p.match(/^\/api\/admin\/hermes\/mcp\/([^/]+)$/))) { r = await hermesAdmin.mcpServer(decodeURIComponent(m[1]), body.enabled !== false); mcpReloadDue = true; }
  else throw Object.assign(new Error('not found'), { status: 404 });
  const a = recordAdmin(r, BOT_ACTOR);
  return { ok: true, change: r.kind, target: r.target, before: r.before ?? null, after: r.after ?? null, undoable: !!r.undo, actionId: a.id };
}

/** Ace's administration of Agentbox itself (0.12.1, src/agentbox-admin.mjs); writes go into his action log. */
async function agentboxAdminRoute(req, p, url) {
  const ab = agentboxAdmin();
  const body = req.method === 'POST' ? (req.jsonBody || {}) : {};
  let m;
  let r;
  if (p === '/api/admin/agentbox/settings' && req.method === 'GET') return url.searchParams.get('key') ? { key: url.searchParams.get('key'), value: ab.settingGet(url.searchParams.get('key')) } : ab.settingsView();
  if (p === '/api/admin/agentbox/plugins' && req.method === 'GET') return await ab.pluginsList();
  if (p === '/api/admin/agentbox/skills' && req.method === 'GET') return { skills: ab.skillsList() };
  if ((m = p.match(/^\/api\/admin\/agentbox\/skills\/([^/]+)$/)) && req.method === 'GET') return ab.skillRead(decodeURIComponent(m[1]));
  if (p === '/api/admin/agentbox/settings') r = ab.settingSet(String(body.key || ''), body.value ?? null);
  else if ((m = p.match(/^\/api\/admin\/agentbox\/plugins\/([^/]+)$/))) r = await ab.plugin(decodeURIComponent(m[1]), { enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined, settings: body.settings ?? null });
  else if ((m = p.match(/^\/api\/admin\/agentbox\/skills\/([^/]+)$/))) r = ab.skill(decodeURIComponent(m[1]), String(body.op || ''), { files: body.files });
  else throw Object.assign(new Error('not found'), { status: 404 });
  const a = recordAdmin(r, BOT_ACTOR);
  return { ok: true, change: r.kind, target: r.target, before: r.before ?? null, after: r.after ?? null, undoable: !!r.undo, actionId: a.id };
}

/** Yes on a proposal: the user does it (the override is theirs, not the bot's). */
function applyProposal(cardId, proposal, { actor, by }) {
  const row = store.getSession(cardId);
  if (!row) return false;
  if (proposal.action === 'move') {
    if (quick.has(cardId)) return false;
    board.data.overrides[cardId] = { column: proposal.column, msgId: row.last_msg_id ?? 0, userMsgId: row.last_user_id ?? 0, at: Date.now(), by: actor };
    board.save();
  } else if (proposal.action === 'archive') {
    snoozes.clear(cardId);
    archives.archive(cardId, { msgId: row.last_msg_id ?? 0 });
  } else if (proposal.action === 'snooze') {
    archives.unarchive(cardId);
    snoozes.snooze(cardId, Date.now() / 1000 + proposal.minutes * 60, { msgId: row.last_msg_id ?? 0 });
  } else return false;
  cardPeople.note(cardId, by, { move: 'column', archive: 'archived', snooze: 'snoozed' }[proposal.action], proposal.action === 'move' ? proposal.column : null);
  pushCard(cardId, true);
  return true;
}

/** Whether a person may press this button of a post: by what it does. Throws when not. */
function mayPress(who, id, choice, arg) {
  if (!who || !quick.has(id)) return;
  const b = quick.get(id).bot || {};
  if (b.suggestion) return need(who, 'apps.manage');
  if (!RULES.answer(who, placeOf(id))) throw missingRight();
  if (choice === 'undo' && (b.actions || []).some((a) => systemBot.action(a)?.kind === 'hermes')) need(who, 'ace.manage');
  if (choice !== 'yes' && choice !== 'act') return;
  const list = postChoices(b);
  const act = choice === 'yes' ? list[0] : list.find((x) => x.id === arg);
  if (!act) return;
  if (act.cardId && !sees(who, act.cardId)) throw missingRight();
  if (['move', 'archive', 'snooze'].includes(act.do) && !mayChange(who, act.cardId)) throw missingRight();
  if (['send', 'start'].includes(act.do)) need(who, 'cards.write');
  if (['create', 'consult'].includes(act.do)) need(who, 'cards.create');
  if (act.do.startsWith('cron_')) need(who, 'automations.manage');
}

const POST_CHOICES = ['undo', 'yes', 'no', 'later', 'act', 'restore', 'up', 'down', 'unrate'];

/** A card's board state before a change (what undo restores). */
function cardBefore(cardId) {
  const ov = board.data.overrides[cardId];
  const sn = snoozes.get(cardId);
  return { override: ov ? { ...ov } : null, snooze: sn ? { ...sn } : null, archived: !!archives.get(cardId) };
}

/**
 * One action button of a post, done for the user (ADR 0037): the user asked for it by tapping it, so it runs
 * whatever the autonomy level; recorded in Ace's action log (by the user's tap) with undo where there is one.
 * Returns a short text of what happened.
 */
async function executePostAction(postId, act, me) {
  const { actor, who, by } = me;
  const rec = (o) => { const r = systemBot.recordAction({ ...o, detail: o.detail || '' }); r.postId = postId; r.by = actor; systemBot.save(); return r; };
  const title = act.cardId ? sessionTitle(act.cardId) || cardById(act.cardId)?.title || act.cardId : '';
  switch (act.do) {
    case 'move': case 'archive': case 'snooze': {
      const before = cardBefore(act.cardId);
      if (!applyProposal(act.cardId, { action: act.do, column: act.column, minutes: act.minutes }, me)) throw Object.assign(new Error('the card could not be changed'), { status: 409 });
      rec({ kind: act.do, cardId: act.cardId, title, column: act.column, before, undoable: true });
      return act.label;
    }
    case 'start': {
      if (String(act.cardId).startsWith('draft:')) {
        const id = await startDraft(act.cardId, { who });
        rec({ kind: 'start', cardId: id, title, undoable: false });
      } else {
        await sendPrompt(act.cardId, { text: 'Go on.', who });
        botSent.set(act.cardId, Date.now());
        rec({ kind: 'send', cardId: act.cardId, title, undoable: false, detail: 'Go on.' });
      }
      return act.label;
    }
    case 'send': {
      if (!store.getSession(act.cardId)) throw Object.assign(new Error('the card is gone'), { status: 404 });
      await sendPrompt(act.cardId, { text: act.text, who });
      botSent.set(act.cardId, Date.now());
      rec({ kind: 'send', cardId: act.cardId, title, undoable: false, detail: act.text });
      return act.label;
    }
    case 'create': {
      const id = await startSession({ title: act.title || '', text: act.prompt, project: projectFor(who, toolProject(act.project, true).id), who, by });
      rec({ kind: 'create', cardId: id, title: act.title || clip(act.prompt, 80), undoable: false, detail: act.prompt });
      return act.label;
    }
    case 'consult': {
      const c = consults.ask({ question: act.question, profile: act.profile, context: act.context, cardId: act.cardId, project: act.project }, { runId: `button:${postId}:${act.id}`, byUser: true, postId, cardId: act.cardId || null, origin: { yourPost: clip(quick.get(postId)?.text || '', 400), theUserPressed: act.label } });
      console.log(`system-bot: consult ${c.id} to ${c.profile} (${actor})`);
      return act.label;
    }
    default: {
      if (!act.do.startsWith('cron_')) throw Object.assign(new Error('unknown action'), { status: 400 });
      const op = act.do.slice(5);
      const r = await hermesAdmin.cron(op, act.job, { deliver: act.deliver, schedule: act.schedule });
      recordAdmin(r, actor, postId);
      return act.label;
    }
  }
}

/** A change of Hermes (ADR 0037) in Ace's action log: before/after, with its undo. */
function recordAdmin(r, actor, postId = null) {
  const a = systemBot.recordAction({ kind: 'hermes', cardId: null, title: `${r.kind} · ${r.target}`, before: { op: r.kind, target: r.target, was: r.before ?? null, now: r.after ?? null, undo: r.undo || null }, undoable: !!r.undo, detail: adminDetail(r) });
  if (postId) a.postId = postId;
  a.by = actor;
  systemBot.save();
  console.log(`system-bot: hermes ${r.kind} ${r.target} (${actor})`);
  return a;
}
const adminDetail = (r) => clip(`${JSON.stringify(r.before ?? null)} → ${JSON.stringify(r.after ?? null)}`, 200);

/**
 * A button of a post: one of its actions (`act` with the action's id), later (asked again in 3 h), no (dropped,
 * and similar events are muted), undo of the run's actions, restore of a withdrawn post; `yes` is the pre-0.12
 * proposal. Feedback to the bot.
 */
async function botPostChoice(id, choice, me, arg = null) {
  const q = quick.get(id);
  if (!q || q.author !== BOT_ACTOR) return { status: 404, error: 'not a post of the system bot' };
  const b = q.bot || {};
  if (b.suggestion) return answerSuggestion(id, choice);
  let state = b.state || null;
  let done = b.done || null;
  let reaction = choice;
  // A 👍/👎 rating (chat post or the Heute view): feedback only, on top of yes/no/later/act. It never touches
  // `state`/`done`, so the post stays open and every other button keeps working.
  if (choice === 'up' || choice === 'down') {
    if (!systemBot.react(id, choice)) return { status: 409, error: 'reaction not recorded' };
    quick.update(id, { bot: { ...b, reaction: choice } });
    publishFeedback({ reaction: choice === 'up' ? '👍' : '👎', cardId: b.cardId, title: b.cardTitle, message: q.text, ...(b.proposal ? { proposal: b.proposal } : {}) });
    const item = botPostItem(id);
    broadcast('quick', item);
    return { status: 200, item };
  }
  // The undo of a rating: back to no reaction at all.
  if (choice === 'unrate') {
    if (!systemBot.unreact(id)) return { status: 409, error: 'no rating to take back' };
    quick.update(id, { bot: { ...b, reaction: null } });
    const item = botPostItem(id);
    broadcast('quick', item);
    return { status: 200, item };
  }
  const script = systemBot.scriptResult(id);
  if (script?.answer) return { status: 409, error: 'already answered' };
  if (script && !['act', 'no', 'later'].includes(choice)) return { status: 409, error: 'choose an answer' };
  if (choice === 'restore') {
    if (b.state !== 'withdrawn') return { status: 409, error: 'not withdrawn' };
    archives.unarchive(id);
    systemBot.reopenPost(id);
    const { withdrawn: _w, ...rest } = b;
    quick.update(id, { bot: { ...rest, state: null } });
    const item = botPostItem(id);
    broadcast('quick', item);
    return { status: 200, item };
  }
  if (choice === 'undo') {
    if (b.state === 'undone') return { status: 409, error: 'already undone' };
    let n = 0;
    for (const aid of b.actions || []) if (await systemBot.undoAction(aid, { by: 'user' })) n++;
    if (!n && !(b.actions || []).some((aid) => systemBot.action(aid)?.undone)) return { status: 409, error: 'nothing to undo' };
    state = 'undone';
  } else if (script && choice === 'act') {
    const button = b.choices.find(button => button.id === arg);
    if (!button) return { status: 409, error: 'no such answer' };
    done = { id: button.id, label: button.label, at: Date.now() };
    state = 'yes';
    reaction = `answered: ${button.label}`;
  } else if (choice === 'yes' || choice === 'act') {
    const list = postChoices(b);
    const act = choice === 'yes' ? list[0] : list.find((x) => x.id === arg);
    if (!act) return { status: 409, error: 'no such action' };
    if (b.state && b.state !== 'later') return { status: 409, error: 'already answered' };
    // Answered now: what the action changes on the card must not withdraw the post.
    systemBot.closePost(id, 'answering');
    try {
      done = { id: act.id, label: await executePostAction(id, act, me), at: Date.now() };
    } catch (err) { return { status: err.status || 502, error: err.message }; }
    state = 'yes';
    reaction = `did: ${act.label}`;
  } else if (choice === 'no') {
    state = 'no';
    // "No = drop it and learn from it": similar events are muted (a user rule, editable in Settings).
    systemBot.mute(id, 'no');
  } else if (choice === 'later') {
    archives.unarchive(id);
    snoozes.snooze(id, Date.now() / 1000 + LATER_MINUTES * 60, { msgId: 0 });
    state = 'later';
  }
  if (state && state !== 'later') systemBot.closePost(id, state);
  if (state) systemBot.recordAnswer(id, state, script ? done?.label : null);
  quick.update(id, { bot: { ...b, state, ...(done ? { done } : {}) } });
  // Answered by a button and nothing left to ask: the post goes to the archive (the toast's Undo or a reply brings it back).
  if (['yes', 'no', 'undone'].includes(state) && !botPostWaits(id)) {
    snoozes.clear(id);
    archives.archive(id, { msgId: 0 });
  }
  publishFeedback({ reaction, cardId: b.cardId, title: b.cardTitle, message: q.text, ...(b.proposal ? { proposal: b.proposal } : {}) });
  const card = cardById(id);
  const item = card ? quickItem(card) : null;
  if (item) broadcast('quick', item);
  return { status: 200, item };
}

/** The owner's answer to a suggestion (ADR 0050). Nothing is installed here: 'yes' says that the app has done it. */
async function answerSuggestion(id, choice) {
  const { state } = quick.get(id).bot;
  if (state && state !== 'later') return { status: 409, error: 'already answered' };
  try { await suggestions?.answer(id, choice); } catch (err) { return { status: err.status || 502, error: err.message }; }
  return { status: 200, item: closeSuggestion(id, choice) };
}

function closeSuggestion(id, state) {
  quick.update(id, { bot: { ...quick.get(id).bot, state } });
  if (state === 'later') {
    archives.unarchive(id);
    snoozes.snooze(id, (Date.now() + suggestions.laterMs) / 1000, { msgId: 0 });
  } else {
    snoozes.clear(id);
    archives.archive(id, { msgId: 0 });
  }
  const item = botPostItem(id);
  broadcast('quick', item);
  return item;
}

/**
 * A question from a script (POST /api/system-bot/posts): { message, details?, context?, urgent?, key?, choices? } becomes one post of the
 * bot that asks the user. `context` is not shown; it goes to the chat the user's reply opens.
 */
async function scriptAskPost(body) {
  const fields = { message: 4000, details: 8000, context: 4000 };
  for (const [name, max] of Object.entries(fields)) {
    const v = body?.[name];
    if (v != null && (typeof v !== 'string' || v.length > max)) return { status: 400, body: { error: `${name}: a string of at most ${max} characters` } };
  }
  const message = String(body?.message || '').trim();
  if (!message) return { status: 400, body: { error: 'message is required' } };
  let key;
  let choices;
  if ('key' in body || 'choices' in body) {
    key = typeof body.key === 'string' && body.key.trim();
    if (!key || key.length > 200) return { status: 400, body: { error: 'key must be 1–200 characters' } };
    if (!Array.isArray(body.choices) || !body.choices.length || body.choices.length > 3) {
      return { status: 400, body: { error: 'provide one to three choices' } };
    }
    choices = body.choices.map(label => typeof label === 'string' && label.trim());
    if (choices.some(label => !label || label.length > 60) || new Set(choices).size !== choices.length) {
      return { status: 400, body: { error: 'choices must be distinct labels of 1–60 characters' } };
    }
  }
  const { status, ...result } = await systemBot.postScriptAsk({ message, key, choices, details: body.details || null, chatContext: body.context || '', urgent: body.urgent === true });
  return { status, body: result };
}

/** Whether a post still waits for the user besides its buttons: Ace is answering, or his last answer asks something. */
function botPostWaits(id) {
  const c = systemBot.convo(id);
  const last = c?.messages?.at(-1);
  return !!c?.running || (last?.role === 'bot' && /\?\s*$/.test(last.text));
}

/** A reply to a post: a regular Chat-tab session with the bot's message as context replaces the entry. */
/**
 * A reply to a post of the bot: a conversation with the bot in its own profile (ADR 0034). Answers at once with
 * the user's message in the thread; the bot's answer follows over SSE. `body.handoff`: continue as a normal
 * Chat-tab chat with Hermes instead (handoffBotPost).
 */
async function replyToBotPost(id, body, who) {
  // A script's question is always answered in a normal chat: the script's context goes there.
  if (body.handoff || quick.get(id).bot?.chatContext != null) return handoffBotPost(id, body, who);
  const text = String(body.text || '').trim();
  if (!text) throw Object.assign(new Error('text required (images and files go to a normal chat: handoff)'), { status: 400 });
  if (systemBot.convo(id)?.running) throw Object.assign(new Error(`${settings.systemBot.name} is still answering`), { status: 409 });
  const q = quick.get(id);
  const b = q.bot || {};
  const about = { post: botPostContext(id), cardId: b.cardId || null, context: {}, author: namesWriter(who) ? who.name : body.author, limits: noteOf(who), by: who?.id };
  if (b.cardId && !isBotPost(b.cardId)) {
    try { about.context = (await botContext(`card:${b.cardId}`, [{ cardId: b.cardId }])).context; } catch { /* the card is gone */ }
  }
  snoozes.clear(id);
  archives.unarchive(id);
  // An own answer closes the post (it is no longer withdrawn by itself); "you do not need to tell me this" mutes
  // similar events like "no" does (ADR 0037).
  systemBot.closePost(id, 'replied');
  if (NO_REPORT.test(text)) systemBot.mute(id, clip(text, 120));
  const done = systemBot.converse(id, text, about).catch((err) => console.warn(`system-bot: conversation ${id}: ${err.message}`));
  // The user's message is in before converse awaits anything (it is synchronous up to there).
  void done;
  return { session: botPostItem(id), messages: botThreadMessages(id), hasMore: false };
}

/** What the bot needs to know about its own post when the user answers it. */
function botPostContext(id) {
  const q = quick.get(id);
  const b = q.bot || {};
  const entry = systemBot.data.log.find((e) => e.postId === id);
  return {
    message: q.text, involve: b.involve || 'report', writtenAt: new Date(q.createdAt * 1000).toISOString(),
    ...(b.cardId ? { card: { id: b.cardId, title: b.cardTitle || sessionTitle(b.cardId) || null } } : {}),
    proposal: b.proposal || null, answer: b.state || null,
    ...(b.suggestion ? { suggestion: { ...b.suggestion, note: 'You suggested this app or skill. Answer questions about it, but never set it up yourself: only the button on your post does.' } } : {}),
    actions: (b.actions || []).map((a) => systemBot.action(a)).filter(Boolean).map((a) => ({ kind: a.kind, column: a.column, title: a.title, undone: !!a.undone })),
    ...(entry ? { events: entry.types, yourReason: entry.reason, confidence: entry.confidence } : b.reason ? { yourReason: b.reason } : {}),
  };
}

/** The thread of a post: the post, then the conversation (the user's replies and the bot's answers). */
function botThreadMessages(id) {
  const q = quick.get(id);
  const name = settings.systemBot.name;
  const out = [botThreadMessage(q)];
  for (const m of systemBot.convo(id)?.messages || []) {
    const ts = m.at / 1000;
    if (m.role === 'user') out.push({ key: `sysbot-msg:${m.id}`, role: 'user', text: m.text, ts, ...(m.by ? { by: m.by } : {}), ...(m.author ? { meta: [{ kind: 'author', text: m.author }] } : {}) });
    else {
      const actions = (m.actions || []).map((a) => systemBot.action(a)).filter(Boolean)
        .map(({ id: aid, kind, column, title, undoable, undone }) => ({ id: aid, kind, ...(column ? { column } : {}), title, undoable, undone: !!undone }));
      out.push({ key: `sysbot-msg:${m.id}`, role: 'event', text: m.text, ts, event: { source: BOT_ACTOR, title: name, ...(actions.length ? { actions } : {}) } });
    }
  }
  return out;
}

/** "Continue as a normal chat": a Chat-tab session with Hermes in the served profile, the post as context. */
async function handoffBotPost(id, body, who) {
  const q = quick.get(id);
  const b = q.bot || {};
  const name = settings.systemBot.name;
  const script = systemBot.scriptResult(id);
  const options = script ? b.choices.map(({ label }, index) => `${index + 1}. ${label}`) : [];
  const ctx = [BOT_REPLY_OPEN(name), q.text, ...options, ...(b.cardId ? [`(About the board card "${b.cardTitle || sessionTitle(b.cardId) || ''}", id ${b.cardId}.)`] : []), ...(b.chatContext ? [b.chatContext] : []), BOT_REPLY_CLOSE].join('\n');
  const { id: sid } = await gateway.createSession(chatModel({}));
  if (script) systemBot.closePost(id, 'replied');
  const bot = script ? { ...b, choices: [], state: 'replied' } : b;
  quick.add(sid, { createdAt: q.createdAt, text: q.text, author: BOT_ACTOR, bot: { ...bot, from: id } });
  if (who) cardPeople.created(sid, byOf(who));
  snoozes.clear(id);
  quick.remove(id);
  broadcast('removed', { id });
  const convo = (systemBot.convo(id)?.messages || []).map((m) => `${m.role === 'bot' ? name : 'User'}: ${m.text}`).join('\n\n');
  const { handoff: _h, ...msg } = body;
  try { await sendPrompt(sid, { ...msg, text: `${ctx}${convo ? `\n\n${clip(convo, 4000)}` : ''}\n\n${body.text || ''}`, who }); } catch (err) { console.warn(`system-bot: reply ${sid}: ${err.message}`); }
  publishFeedback({ reaction: 'reply', cardId: b.cardId, title: b.cardTitle, message: q.text, reply: clip(body.text || '', 300) });
  const card = cardById(sid);
  return { session: card ? quickItem(card) : null, ...threadMessagesPage(sid) };
}

/** The bot's message as the first item of its thread (an entry without session, or one a reply continued). */
function botThreadMessage(q) {
  // The whole post, with its details (never cut, 0.12.0).
  return { key: 'system-bot', role: 'event', text: q.bot?.details ? `${q.text}\n\n${q.bot.details}` : q.text, ts: q.createdAt, event: { source: BOT_ACTOR, title: settings.systemBot.name } };
}

/**
 * The data sources granted to the bot read-only (for its prompts); none without a profile of its own. Before every
 * run it picks up OAuth logins made since the grant (Ace uses your login, shareLogins).
 */
function botSources() {
  if (!fs.existsSync(botProfile.home)) return [];
  try { for (const c of shareLogins(botProfile.home, HERMES_HOME)) console.log(`system-bot: mcp_servers.${c.server}: ${c.change}`); } catch (err) { console.warn(`system-bot: sharing MCP logins failed: ${err.message}`); }
  try { return grantedSources(botProfile.home); } catch { return []; }
}

/** Settings → Ace: status, log, actions, rules, the profile and what its Hermes memory holds. */
function botStatusView(who) {
  const own = fs.existsSync(botProfile.home);
  const entries = own ? memoryEntries(botProfile.home) : [];
  const { skills, inherited } = own ? listBotSkills(botProfile.home) : { skills: [], inherited: 0 };
  const state = own ? readBotState(botProfile.home) : {};
  const mig = state.migration;
  return {
    ...systemBot.status(),
    consults: consults.view(),
    projectMissing: !!botProjects().missing,
    ...(suggestions ? { suggestions: suggestions.status() } : {}),
    ...(who && !can(who, 'ace.manage') ? {} : { pushGate: pushGate.status(who?.id) }),
    profile: { name: botProfile.name, mode: !settings.systemBot.enabled ? 'off' : botProfile.mode === 'off' ? 'pending' : botProfile.mode, error: botProfile.error },
    memory: entries.length ? entries.map((e) => e.text).join('\n§\n').slice(0, 8000) : null,
    memoryEntries: entries,
    skills, inheritedSkills: inherited,
    // The one-line note after the 0.11.1 migration (not after a fresh profile), until dismissed.
    migration: mig && !mig.fresh && !state.migrationNoteDismissed ? { version: mig.version, at: mig.at, memoryRemoved: mig.memoryRemoved + (mig.userRemoved || 0), skillsMoved: mig.skillsMoved.length, backup: mig.backup } : null,
  };
}
/** The settings as the app sees them: Ace's model is the one in his profile once it exists (ADR 0035). */
function settingsData() {
  const own = fs.existsSync(botProfile.home) ? readBotModel(botProfile.home) : null;
  return own ? { ...settings.data, models: { ...settings.data.models, systemBot: { model: own.model, provider: own.provider || '' } } } : settings.data;
}
const settingsView = (who) => ({ settings: settingsData(), systemBot: botStatusView(who) });

// Tool lists from a connection test (Settings → Ace → Datenquellen → "Tools laden"), per served-profile server.
const botProbed = {};
/** The served profile's library target (for the connection test of one of its MCP servers). */
const servedTarget = () => library?.targets?.find((t) => t.kind === 'hermes' && (() => { try { return fs.realpathSync(t.root) === fs.realpathSync(HERMES_HOME); } catch { return false; } })()) || null;

// ---------- http ----------
// CORS for the desktop app (its pages come from tauri://localhost) and AGENTBOX_UI_CORS_ORIGINS. Only the
// Bearer token works across origins: no credentials (the device cookie is SameSite=Strict anyway).
const CORS_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', ...cfg.corsOrigins]);
function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin || !CORS_ORIGINS.has(origin)) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, accept');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}
function send(res, status, body, headers = {}) {
  // Errors of the agent gateway and CLI are passed on to the app: they name the product as the user knows it.
  if (status >= 400 && typeof body?.error === 'string') body = { ...body, error: productText(body.error) };
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
const sameSecret = (given, secret) => {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(secret);
  return !!secret && a.length === b.length && crypto.timingSafeEqual(a, b);
};
const tokenOk = (given) => sameSecret(given, TOKEN);
const bearer = (req) => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : ''; };
// A request is local only when it reached us directly on loopback with a loopback Host header.
// Tunnels (cloudflared, tailscaled), reverse proxies and the iroh gateway also connect from loopback, but
// carry their public Host / forwarding headers.
function isLocal(req) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  const fwd = req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || req.headers['tailscale-user-login'] || req.headers['x-forwarded-host'] || req.headers['forwarded'] || req.headers['x-iroh-remote-id'] || req.headers['x-agentbox-user'] || req.headers['x-agentbox-via'];
  return !fwd && ['127.0.0.1', 'localhost', '[::1]'].includes(host);
}
function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
// Bearer/query token (scripts, legacy) or the HttpOnly device cookie issued by /api/login or pairing.
// iroh: the gateway sets X-Iroh-Remote-Id from the QUIC handshake (clients cannot forge it through
// the gateway). It is trusted only on loopback connections, i.e. coming from our own gateway child.
const irohId = (req) => (cfg.remote === 'iroh' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
  ? String(req.headers['x-iroh-remote-id'] || '') : '');
// Proxy mode (AGENTBOX_UI_AUTH=proxy): a reverse proxy in front of us (agentbox's Caddy) authenticated the
// user. A request counts only with the shared secret (compared in constant time) and a non-empty user
// header; nothing else (token, device cookie, iroh id) is accepted then.
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest();
const PROXY_SECRET_HASH = cfg.auth === 'proxy' ? sha256(cfg.proxySecret) : null;
function proxyUser(req) {
  const given = req.headers['x-agentbox-proxy-secret'];
  const user = String(req.headers['x-agentbox-user'] || '').trim();
  if (typeof given !== 'string' || !given || !user) return null;
  return crypto.timingSafeEqual(sha256(given), PROXY_SECRET_HASH) ? user.slice(0, 120) : null;
}
/** agentbox itself, on this machine and not on behalf of anybody (/api/internal). */
const fromBox = (req) => {
  const given = req.headers['x-agentbox-proxy-secret'];
  return !!people && isLocal(req) && typeof given === 'string' && crypto.timingSafeEqual(sha256(given), PROXY_SECRET_HASH);
};
/** The colleague who asks, when it is not the owner: the proxy sends the name URL encoded. */
function proxyMember(req) {
  try { return decodeURIComponent(String(req.headers['x-agentbox-member'] || '')).trim().slice(0, 60) || null; } catch { return null; }
}
function authorized(req, url) {
  // The MCP server (`agentbox-ui mcp`) on this machine, in every auth mode; mcpAllowed() limits what it may call.
  if (isLocal(req) && sameSecret(bearer(req), MCP_TOKEN)) return { via: 'mcp' };
  // The system bot's board tools (ADR 0032): its own token, its actions recorded; botAllowed() limits it.
  if (isLocal(req) && sameSecret(bearer(req), BOT_TOKEN)) return { via: BOT_ACTOR };
  if (cfg.auth === 'proxy') {
    const user = proxyUser(req);
    if (!user) return null;
    // X-Agentbox-Via: how the request reached the proxy (browser session, a paired device over iroh, …).
    const via = String(req.headers['x-agentbox-via'] || '').trim().slice(0, 40);
    if (!people) return { via: 'proxy', user, proxyVia: via || null, member: proxyMember(req) };
    // On a box with people nobody gets in without being somebody.
    const who = decodeActor(req.headers[ACTOR_HEADER]);
    return who && { via: 'proxy', user, proxyVia: via || null, who };
  }
  const rid = irohId(req);
  if (rid) {
    // Over iroh only the paired device identity counts, never a cookie or token.
    const d = devices.verifyIroh(rid);
    return d ? { via: 'iroh', device: d } : null;
  }
  const h = req.headers.authorization || '';
  if (tokenOk(h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('token'))) return { via: 'token' };
  const dev = devices.verify(cookies(req).hk_device);
  if (dev) return { via: 'device', device: dev };
  return null;
}
/**
 * Sliding expiry: renews the device record of an authenticated request when it is close to expiring and, for a cookie
 * device, re-sends its cookie (same value) with a Max-Age that reaches at least to the record's new expiry. The
 * header is added when the response head goes out (writeHead, also the implicit one of streams and piped files),
 * unless the route set its own Set-Cookie (logout, self-removal) or the device is gone by then (removed in this
 * request).
 */
function renewDevice(req, res, auth) {
  if (!auth.device || !devices.renew(auth.device.id)) return;
  console.log(`devices: access of ${auth.device.id} extended by use`);
  broadcast('devices', devices.list());
  if (auth.via !== 'device') return; // iroh devices have no cookie, the record is all
  const value = cookies(req).hk_device;
  const id = auth.device.id;
  const writeHead = res.writeHead;
  res.writeHead = function (status, ...rest) {
    res.writeHead = writeHead;
    const dev = devices.get(id);
    const headers = rest.find((x) => x && typeof x === 'object' && !Array.isArray(x));
    const own = res.hasHeader('set-cookie') || (headers && Object.keys(headers).some((k) => k.toLowerCase() === 'set-cookie'));
    if (dev && !own && dev.expiresAt > Date.now()) {
      res.setHeader('Set-Cookie', deviceCookie(req, value, Math.ceil((dev.expiresAt - Date.now()) / 1000)));
    }
    return writeHead.call(this, status, ...rest);
  };
}
function deviceCookie(req, value, maxAgeS) {
  const secure = !isLocal(req) ? '; Secure' : '';
  return `hk_device=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${secure}`;
}
// Brute-force brake for login/pairing: 10 failures per client per 10 minutes.
const failures = new Limiter(10, 600000);
// Headers of a proxy or tunnel count only from a private address, and of X-Forwarded-For only what the proxy itself
// added: a client could send another address with every guess.
const clientKey = (req) => clientIp(String(req.socket.remoteAddress || ''), { get: (name) => req.headers[name === 'x-real-ip' ? 'cf-connecting-ip' : name] }, true);
const limited = (req) => failures.retryAfter(clientKey(req)) > 0;
const fail = (req) => failures.hit(clientKey(req));
// Pairing codes (ADR 0048): at most 10 per device (or remote board-token caller) per 10 minutes, besides the cap on
// open codes. Requests on the host itself are not limited.
const PAIR_MINTS_PER_WINDOW = 10;
const pairMints = new Map();
function mintLimited(key) {
  const now = Date.now();
  const list = (pairMints.get(key) || []).filter((at) => now - at < 600000);
  pairMints.set(key, list);
  if (list.length >= PAIR_MINTS_PER_WINDOW) return true;
  list.push(now);
  return false;
}
// Who may manage devices (ADR 0048) and who may open access beyond our login (ADR 0054): src/devices.mjs.
// A cookie-authenticated change must come from our own page: a request with a foreign Origin is refused even
// though the cookie is SameSite=Strict. iroh requests carry their identity in the QUIC handshake and the board
// token travels in a header, so neither can be forged by another site.
function foreignOrigin(req, auth) {
  if (auth.via !== 'device') return false;
  const origin = req.headers.origin;
  if (!origin) return false;
  if (CORS_ORIGINS.has(origin)) return false;
  try { return new URL(origin).host !== String(req.headers.host || ''); } catch { return true; }
}
// Up to MAX_FILES files of MAX_FILE_BYTES each as base64, plus images: room for a full message.
const MAX_BODY = 200 * 1024 * 1024;
async function readJson(req) {
  if (req.jsonBody !== undefined) return req.jsonBody; // read once already (the MCP token's body check)
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(c);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
const STATIC = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.map': 'application/json', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.icc': 'application/vnd.iccprofile' };
const SECURITY_HEADERS = { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.webm': 'audio/webm', '.mp4': 'audio/mp4', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };

// index.html with <base href> and the page config, and the JS bundles with the real base path
// (src/page.mjs), re-rendered when the build changes.
const builtCache = new Map();
function builtFile(rel) {
  const file = path.join(WEB_DIST, rel);
  const st = fs.statSync(file);
  const hit = builtCache.get(rel);
  if (hit?.mtimeMs === st.mtimeMs) return hit.body;
  const text = fs.readFileSync(file, 'utf8');
  const body = rel === 'index.html' ? renderIndex(text, cfg) : withBasePath(text, cfg.basePath);
  builtCache.set(rel, { mtimeMs: st.mtimeMs, body });
  return body;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let p = url.pathname;
  // Behind a proxy that strips AGENTBOX_UI_BASE_PATH (Caddy handle_path) requests arrive without it;
  // direct requests (or a proxy that keeps the prefix) carry it, so it is stripped here as well.
  if (cfg.basePath) {
    if (p === cfg.basePath) {
      res.writeHead(308, { Location: `${cfg.basePath}/${url.search}` });
      return res.end();
    }
    if (p.startsWith(`${cfg.basePath}/`)) p = p.slice(cfg.basePath.length);
  }
  // Older paths of a plugin that is on (ADR 0033), answered as the generic route they became.
  for (const a of routeAliases.values()) {
    const mm = a.method === req.method && p.match(a.re);
    if (mm) { p = a.to(mm); req.aliasOf = a.owner; break; }
  }
  let m0;
  try {
    if (!p.startsWith('/api/')) {
      if (!cfg.ui) return send(res, 404, { error: 'headless: UI disabled (AGENTBOX_UI_SERVE_UI=off)' });
      // The web build (app/dist-web); unknown paths fall back to index.html (client-side routes like /pair).
      let file = path.join(WEB_DIST, decodeURIComponent(p));
      if (!file.startsWith(WEB_DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        // A missing file of the build (an old bundle chunk after an update) is a 404, never index.html:
        // the service worker must not cache a page under a script's name.
        if (/^\/(_expo|assets|vendor)\//.test(p) || /\.(m?js|css|wasm|png|svg|woff2|json|webmanifest|map)$/.test(p)) return send(res, 404, { error: 'not found' });
        file = path.join(WEB_DIST, 'index.html');
      }
      if (!fs.existsSync(file)) return send(res, 503, { error: 'frontend not built – run npm run build' });
      const rel = path.relative(WEB_DIST, file).split(path.sep).join('/');
      // Content-hashed file names (bundles, Expo assets): cached for good; everything else revalidates.
      const immutable = rel.startsWith('_expo/static/') || rel.startsWith('assets/');
      const headers = { 'Content-Type': STATIC[path.extname(file)] || 'application/octet-stream', 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache', ...SECURITY_HEADERS };
      res.writeHead(200, headers);
      return needsBasePath(rel) ? res.end(builtFile(rel)) : fs.createReadStream(file).pipe(res);
    }

    if (cors(req, res) && req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    // Connected boxes (ADR 0055): switched off, it is as if there were none.
    if (!cfg.boxes && /^\/api\/(internal\/)?boxes(\/|$)/.test(p)) return send(res, 404, { error: 'not found' });

    // ---- proxy mode: sign-in and pairing belong to the proxy; health answers on direct loopback ----
    if (cfg.auth === 'proxy') {
      if (p === '/api/health' && isLocal(req)) return send(res, 200, { ok: true, gateway: gateway.connected, ...(cfg.boxes && { boxes: true }) });
      if (p === '/api/login' || p === '/api/pair/redeem') return send(res, 403, { error: 'Sign-in and pairing are handled by the proxy (AGENTBOX_UI_AUTH=proxy)' });
    }

    // ---- unauthenticated: login with the board token, or redeem a pairing code ----
    if (p === '/api/login' && req.method === 'POST') {
      if (limited(req)) return send(res, 429, { error: 'Zu viele Versuche, bitte 10 Minuten warten.' });
      const { token, name } = await readJson(req);
      if (!tokenOk(token)) { fail(req); return send(res, 401, { error: 'Token falsch' }); }
      const dev = devices.issue({ name: name || 'Browser', via: 'token', remote: !isLocal(req) });
      return send(res, 200, { ok: true }, { 'Set-Cookie': deviceCookie(req, dev.cookie, dev.maxAgeS) });
    }
    if (p === '/api/pair/redeem' && req.method === 'POST') {
      if (limited(req)) return send(res, 429, { error: 'Zu viele Versuche, bitte 10 Minuten warten.' });
      const { code, name } = await readJson(req);
      const rid = irohId(req);
      const dev = devices.redeem(code, { name: name || 'Device', remote: !isLocal(req), irohId: rid || null });
      if (!dev) { fail(req); syncIrohAccess(); return send(res, 401, { error: 'Pairing code invalid or expired' }); }
      // The same iroh identity paired again: its older record is gone, and with it that record's codes,
      // push subscriptions and open requests.
      for (const old of dev.replaced) { cancelCodesOf([old]); afterRemove(old); }
      syncIrohAccess();
      const added = devices.get(dev.id);
      broadcast('devices', devices.list());
      // The view that showed the code switches to "paired" (it knows the code's id, never the code).
      broadcast('pairing', { id: dev.pairingId, status: 'paired', device: added });
      announceDevice(added, dev.by);
      console.log(`devices: "${added.name}" paired (${added.via}) by ${dev.by || 'host'}`);
      return send(res, 200, { ok: true, id: dev.id, name: dev.name }, { 'Set-Cookie': deviceCookie(req, dev.cookie, dev.maxAgeS) });
    }

    // ---- notify: a message from a script or another Hermes profile, into the inbox ----
    // The board token works, and so does AGENTBOX_UI_NOTIFY_TOKEN, which can also report availability.
    // Proxy mode: scripts on the same machine call us directly on loopback with the notify token (there is
    // no board token); through the proxy only its own authentication counts.
    if (p === '/api/notify' && req.method === 'POST') {
      const notifyOk = sameSecret(bearer(req), cfg.notifyToken) && (cfg.auth !== 'proxy' || isLocal(req));
      const who = notifyOk ? null : authorized(req, url);
      // The MCP and system-bot tokens cannot notify (ADR 0031, 0032: the board tools only).
      const by = notifyOk ? 'notify-token' : who && who.via !== 'mcp' && who.via !== BOT_ACTOR ? cfg.auth : null;
      if (!by) return send(res, 401, { error: 'unauthorized' });
      need(who?.who, 'automations.manage');
      const entry = parseNotify(await readNotifyBody(req));
      if (who?.who) {
        if (entry.sessionId && !sees(who.who, entry.sessionId)) return send(res, 404, { error: 'not found' });
        entry.group = who.who.name; // a person writes in their own name, not in that of a script
      }
      const item = inbox.add(entry);
      notifyAutomation(item, { script: true });
      console.log(`notify: "${item.group}" (${item.level}) via ${by}`);
      return send(res, 201, { ok: true, id: item.id });
    }

    // ---- agentbox on this machine: whose rights changed, and who is behind what Ace does right now (ADR 0053) ----
    if (p.startsWith('/api/internal/')) {
      if (!fromBox(req)) return send(res, 404, { error: 'not found' });
      if (p === '/api/internal/asking' && req.method === 'GET') return send(res, 200, { people: askingPeople() });
      // Somebody signed in on a new device: only they hear about it. Not /api/notify, whose token Ace can read.
      if (p === '/api/internal/signin' && req.method === 'POST') {
        const item = inbox.add({ ...parseSignin(await readJson(req)), text: t('nSignin') });
        if (item) notify({ about: item, category: 'signin', source: 'agentbox', urgent: true, title: item.text, body: item.title, tag: item.id, url: `#/inbox/item/${encodeURIComponent(item.id)}`, ttl: 86400 });
        res.writeHead(204);
        return res.end();
      }
      if (p === '/api/internal/boxes' && req.method === 'POST') return send(res, 200, boxes.news(await readJson(req)));
      if (p !== '/api/internal/members' || req.method !== 'POST') return send(res, 404, { error: 'not found' });
      const { people: changed } = await readJson(req);
      if (!Array.isArray(changed) || !changed.every((x) => typeof x?.id === 'string')) return send(res, 400, { error: 'people: a list of { id, gone }' });
      for (const x of changed) {
        people.changed(x);
        if (x.gone) push?.removeHolder(x.id);
      }
      boxes?.peopleChanged();
      sse.end(changed);
      res.writeHead(204);
      return res.end();
    }

    // ---- availability: when the user is unlikely to look at a push (busy blocks of a calendar, away) ----
    // Times only, from a script on this machine (the notify token) or the board token; src/push-gate.mjs.
    if (p === '/api/availability' && req.method === 'POST') {
      const notifyOk = sameSecret(bearer(req), cfg.notifyToken) && (cfg.auth !== 'proxy' || isLocal(req));
      const who = notifyOk ? null : authorized(req, url);
      if (!notifyOk && !(who && who.via !== 'mcp' && who.via !== BOT_ACTOR)) return send(res, 401, { error: 'unauthorized' });
      need(who?.who, 'automations.manage');
      const body = await readNotifyBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'body must be a JSON object' });
      if (body.busy != null && !Array.isArray(body.busy)) return send(res, 400, { error: 'busy must be a list of { from, to }' });
      if (body.away != null && typeof body.away !== 'boolean') return send(res, 400, { error: 'away must be true or false' });
      const availability = pushGate.setAvailability(body);
      pushGate.tick().catch(pushError);
      return send(res, 200, { ok: true, availability });
    }

    // ---- a plugin's OAuth redirect (ADR 0024): the provider sends the browser here without our cookie; only a
    // valid, one-time state of that plugin is accepted (src/plugins/oauth.mjs) ----
    if ((m0 = p.match(/^\/api\/plugins\/([a-z][a-z0-9-]{0,39})\/oauth\/callback$/)) && req.method === 'GET') return plugins.oauthCallback(req, res, { url, id: m0[1] });

    const auth = authorized(req, url);
    if (!auth) return send(res, 401, { error: 'unauthorized' });
    if (auth.device) deviceConns.track(auth.device.id, req, res);
    renewDevice(req, res, auth);
    // Who did something, for logs and inbox entries: the paired device, the proxy's user, "token" or "mcp".
    const who = auth.who || null;
    const actor = who?.name || auth.device?.name || auth.member || auth.user || auth.via;
    const by = byOf(who);
    if (who) {
      people.seen(who);
      const answer = verdict(who, routeOf(req.method, p), placeOfKind);
      if (answer === 'hidden') return send(res, 404, { error: 'not found' });
      if (answer === 'missing') throw missingRight();
    }
    /** What a person writes: a command only from somebody who may manage Ace, and never one of our own notes. */
    const readMessage = async () => {
      const body = await readJson(req);
      if (!who) return body;
      if (isCommand(body.text)) need(who, 'ace.manage');
      return { ...body, text: ownWords(body.text), title: ownWords(body.title) };
    };
    // The MCP token (ADR 0031): the board tools' routes only, text-only bodies.
    if (auth.via === 'mcp') {
      if (!mcpAllowed(req.method, p)) return send(res, 403, { error: 'not available to the MCP token' });
      if (req.method !== 'GET') {
        req.jsonBody = await readJson(req);
        const why = mcpBodyError(req.jsonBody);
        if (why) return send(res, 400, { error: why });
        console.log(`mcp: ${req.method} ${p}`);
      }
    }
    // The system bot's token: the board tools' routes as far as its autonomy goes; only while it is on.
    if (auth.via === BOT_ACTOR) {
      if (!settings.systemBot.enabled) return send(res, 403, { error: `${settings.systemBot.name} (the system bot) is switched off` });
      if (req.method !== 'GET') {
        req.jsonBody = await readJson(req);
        const why = mcpBodyError(req.jsonBody);
        if (why) return send(res, 400, { error: why });
      }
      const allowCtx = botAllowCtx(p);
      const no = botAllowed(req.method, p, settings.systemBot.autonomy, req.jsonBody, allowCtx) || botRelayRefusal(req.method, p, req.jsonBody, allowCtx);
      if (no) {
        systemBot.note({ key: 'tools', outcome: 'refused', reason: `${req.method} ${p}: ${no}` });
        return send(res, 403, { error: no });
      }
      if (req.method !== 'GET') { console.log(`system-bot: ${req.method} ${p}`); trackBotAction(req, res, p); }
    }
    // The tools' tokens (chats and the system bot) never count as a person at the board.
    const toolToken = auth.via === 'mcp' || auth.via === BOT_ACTOR;
    // Who is asking, for the MCP server's tool list: the bot gets its Hermes administration tools too.
    if (p === '/api/mcp/info' && req.method === 'GET') return send(res, 200, { bot: auth.via === BOT_ACTOR, profile: PROFILE, boxes: cfg.boxes });
    // ---- Ace asks a hidden helper (ADR 0043): his token only; autonomy was checked above, limits are in ask() ----
    if (p === '/api/consults') {
      if (auth.via !== BOT_ACTOR) return send(res, 403, { error: 'only the system bot asks helpers' });
      if (req.method === 'GET') return send(res, 200, consults.overview());
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      const { question, profile, context, cardId, project } = req.jsonBody || {};
      try {
        const c = consults.ask({ question, profile, context, cardId, project }, systemBot.running);
        return send(res, 200, { id: c.id, profile: c.profile, project: c.project.name });
      } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }
    // ---- Ace's local Hermes administration (ADR 0037): his token only, logged with before/after and undo ----
    if (p.startsWith('/api/admin/hermes/')) {
      if (auth.via !== BOT_ACTOR) return send(res, 403, { error: 'only the system bot administers the agent through this route' });
      try { return send(res, 200, await hermesAdminRoute(req, p, url)); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }
    if (p.startsWith('/api/admin/agentbox/')) {
      if (auth.via !== BOT_ACTOR) return send(res, 403, { error: 'only the system bot administers Agentbox through this route' });
      try { return send(res, 200, await agentboxAdminRoute(req, p, url)); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }

    // ---- plugins: catalog, settings, views and actions (src/plugins/host.mjs) ----
    // An item's own chat (ADR 0046) is written to by people in the item's detail, never by the board tools.
    if (toolToken && /^\/api\/plugins\/[^/]+\/items\/[^/]+\/chat$/.test(p)) return send(res, 403, { error: 'an item\'s chat is written to from its item, by people' });
    if (p === '/api/plugins' && who && !allows(who, { any: ['plugins.use', 'apps.manage'] })) return send(res, 200, { plugins: [], viewVersion: 1, enabled: false });
    if (p === '/api/plugins' || p.startsWith('/api/plugins/')) return asker.run(who, () => plugins.http(req, res, { url, path: p, actor, owner: ownsAccess(auth, foreignOrigin(req, auth)), send }));

    // ---- connected boxes (ADR 0055) ----
    if (p === '/api/boxes' || p.startsWith('/api/boxes/')) {
      const run = toolToken ? { bot: auth.via === BOT_ACTOR, running: auth.via === BOT_ACTOR ? systemBot.running : null } : null;
      return await handleBoxes(boxes, { req, res, p, url, who, run, send, readJson });
    }

    // ---- what a person wants to hear about: their own cards, or all of them (ADR 0053) ----
    if (p === '/api/people/prefs') {
      if (!who) return send(res, 404, { error: 'not found' });
      if (req.method === 'POST') {
        const { notify: value } = await readJson(req);
        if (!['mine', 'all'].includes(value)) return send(res, 400, { error: 'notify must be mine or all' });
        people.setNotify(who, value);
        pushInbox();
      }
      return send(res, 200, { notify: people.notifyOf(who) });
    }

    if (p === '/api/logout' && req.method === 'POST') {
      if (auth.device) removeDevice(auth.device.id, { except: res, by: actor });
      return send(res, 200, { ok: true }, { 'Set-Cookie': deviceCookie(req, '', 0) });
    }
    if (p === '/api/remote' && req.method === 'GET') {
      return send(res, 200, { remote: remoteView(), devices: cfg.auth === 'proxy' ? [] : devices.list(), local: isLocal(req), current: auth.device?.id || null, pairing: pairingView(req, auth) });
    }
    if (cfg.auth === 'proxy' && (p === '/api/pair' || p.startsWith('/api/pair/') || p === '/api/devices' || p.startsWith('/api/devices/'))) {
      return send(res, 403, { error: `Devices are paired by the proxy${cfg.pairingUrl ? ` (${cfg.pairingUrl})` : ''}` });
    }
    // ---- device management (ADR 0048): pair, cancel a code, rename, remove ----
    if (p === '/api/pair' || p.startsWith('/api/pair/') || p === '/api/devices' || p.startsWith('/api/devices/')) {
      if (!managesDevices(auth)) return send(res, 403, { error: 'devices are managed by the user, not by this token' });
      if (req.method !== 'GET' && foreignOrigin(req, auth)) return send(res, 403, { error: 'cross-origin request refused' });
    }
    if (p === '/api/devices' && req.method === 'GET') return send(res, 200, { devices: devices.list(), current: auth.device?.id || null, pairing: pairingView(req, auth) });
    if (p === '/api/pair' && req.method === 'POST') {
      // AGENTBOX_UI_PAIRING=host: codes only from the host itself (the rule before ADR 0048).
      if (!pairingView(req, auth).allowed) return send(res, 403, { error: 'Pairing is only possible on the host machine (AGENTBOX_UI_PAIRING=host)', code: 'host-only' });
      const by = auth.device?.name || null;
      const byDevice = auth.device?.id || null;
      // The host itself (CLI, local browser) is not rate limited; the cap on open codes holds for everyone.
      const host = !auth.device && isLocal(req);
      if (!host && mintLimited(auth.device?.id || 'token')) return send(res, 429, { error: 'Too many pairing codes, please wait a few minutes.', code: 'rate-limited' });
      let link, code, expiresAt, id;
      try {
        if (cfg.remote === 'iroh') {
          const st = remote.state;
          if (!st.endpointId) return send(res, 409, { error: 'iroh gateway is not online yet', code: 'offline' });
          // The UI is a static PWA (any host, e.g. GitHub Pages); it learns where to connect from the fragment,
          // which never reaches a server.
          const ui = cfg.uiUrl || `http://127.0.0.1:${PORT}${cfg.basePath}`;
          ({ id, code, expiresAt } = devices.pairingCode({ by, byDevice }));
          const frag = new URLSearchParams({ iroh: st.endpointId, ...(st.relayUrl ? { relay: st.relayUrl } : {}), pair: code });
          link = `${ui}/#${frag}`;
          syncIrohAccess();
          setTimeout(syncIrohAccess, 10 * 60 * 1000 + 1000);
        } else {
          const base = remote.state.url;
          if (!base) return send(res, 409, { error: 'Remote access is not online', code: cfg.remote === 'off' ? 'remote-off' : 'offline' });
          ({ id, code, expiresAt } = devices.pairingCode({ by, byDevice }));
          link = `${base}/pair#${code}`;
        }
      } catch (err) { return send(res, err.status || 500, { error: err.message, ...(err.status === 429 ? { code: 'too-many-codes' } : {}) }); }
      // Dark modules on a white field with a 4-module quiet zone: scannable on a dark screen too.
      const svg = await QRCode.toString(link, { type: 'svg', margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
      const qr = QRCode.create(link, { errorCorrectionLevel: 'M' }).modules;
      // The code and link are never logged; only that one was made, and by whom.
      console.log(`devices: pairing code ${id} opened by ${by || 'host'}`);
      return send(res, 200, { id, link, svg, expiresAt, qr: { size: qr.size, bits: Buffer.from(qr.data).toString('base64') } });
    }
    if ((m0 = p.match(/^\/api\/pair\/([0-9a-f]{16})$/))) {
      // A code's state (the view polls it when it has no event stream) and cancelling it.
      if (req.method === 'GET') return send(res, 200, { open: devices.codeOpen(m0[1]) });
      if (req.method !== 'DELETE') return send(res, 405, { error: 'method not allowed' });
      const was = devices.cancelCode(m0[1]);
      if (was) {
        syncIrohAccess();
        broadcast('pairing', { id: m0[1], status: 'cancelled' });
        console.log(`devices: pairing code ${m0[1]} cancelled by ${actor}`);
      }
      return send(res, 200, { ok: true, cancelled: was });
    }
    if (p === '/api/devices/remove-others' && req.method === 'POST') {
      const keep = auth.device?.id || null;
      const gone = devices.revokeOthers(keep);
      // Every open code minted by a device other than the kept one (the board token as caller: every code a
      // device minted; the host's own codes stay).
      const codes = devices.cancelCodesWhere((d) => d !== keep);
      for (const id of codes) broadcast('pairing', { id, status: 'cancelled' });
      for (const id of gone) afterRemove(id, res);
      if (gone.length || codes.length) { syncIrohAccess(); broadcast('devices', devices.list()); console.log(`devices: ${gone.length} other device(s) removed by ${actor}`); }
      return send(res, 200, { ok: true, removed: gone, devices: devices.list() });
    }
    if ((m0 = p.match(/^\/api\/devices\/([^/]+)$/))) {
      const id = decodeURIComponent(m0[1]);
      if (req.method === 'PATCH' || req.method === 'PUT') {
        const body = await readJson(req);
        try {
          const d = devices.rename(id, body?.name);
          broadcast('devices', devices.list());
          return send(res, 200, { ok: true, device: d, devices: devices.list() });
        } catch (err) { return send(res, err.status || 500, { error: err.message }); }
      }
      if (req.method === 'DELETE') {
        if (!devices.get(id)) return send(res, 404, { error: 'device not found' });
        removeDevice(id, { except: res, by: actor });
        const self = id === auth.device?.id;
        return send(res, 200, { ok: true, self, devices: devices.list() }, self ? { 'Set-Cookie': deviceCookie(req, '', 0) } : {});
      }
    }

    // ---- inbox ----
    if (p === '/api/inbox' && req.method === 'GET') {
      const before = Number(url.searchParams.get('before')) || Infinity;
      const seen = toolToken ? toolSees : seesItem(who);
      if (who) return send(res, 200, { ...inboxView(who), items: inbox.list({ before, limit: 300, visible: seen }).map((x) => itemFor(who, x)) });
      return send(res, 200, { open: toolToken ? openItems().filter((x) => !x.itemChat) : openItems(), items: inbox.list({ before, limit: 300, visible: seen }), unread: inbox.unread(seen), agentSources: agentSources.infos() });
    }
    // Hermes Kanban task counts (Heute view): the one place Kanban state surfaces in the UI, read-only.
    if (p.startsWith('/api/kanban/') && who?.projects) return send(res, 200, { stats: null, routines: [], active: null }); // of every project
    if (p === '/api/kanban/stats' && req.method === 'GET') return send(res, 200, { stats: await hermesAdmin.kanbanStats('served').catch(() => null) });
    // Heute "routines" row: active cron jobs, generic over any job, read-only.
    if (p === '/api/kanban/routines' && req.method === 'GET') return send(res, 200, { routines: hermesAdmin.routines('served') });
    // Heute's own running/blocked Kanban tasks by title, not just counts, read-only. cfg.kanban.activeTenant
    // restricts to that tenant's cards (default '' = every task, same as before this setting existed).
    if (p === '/api/kanban/active' && req.method === 'GET') return send(res, 200, { active: await hermesAdmin.kanbanActive('served', cfg.kanban.activeTenant || null).catch(() => null) });
    if (p === '/api/inbox/read' && req.method === 'POST') {
      const { ids } = await readJson(req);
      if (who) {
        const mine = inbox.list({ limit: Infinity, visible: (x) => seesItem(who)(x) && (ids === 'all' || (Array.isArray(ids) && ids.includes(x.id))) });
        const read = people.markRead(who, mine);
        broadcast('inbox-read', { person: who.id, ids: ids === 'all' ? 'all' : read });
        pushInbox();
        return send(res, 200, { ok: true, unread: unreadFor(who) });
      }
      const changed = inbox.markRead(ids === 'all' ? 'all' : Array.isArray(ids) ? ids.map(String) : []);
      broadcast('inbox-read', { ids: ids === 'all' ? 'all' : changed });
      pushInbox();
      return send(res, 200, { ok: true, unread: inbox.unread(inboxVisible) });
    }
    // An approval of a helper that ran out: the question once more, which asks for a new approval (ADR 0043).
    if ((m0 = p.match(/^\/api\/inbox\/([^/]+)\/ask-again$/)) && req.method === 'POST') {
      if (toolToken) return send(res, 403, { error: 'only the user asks again' });
      const x = inbox.get(decodeURIComponent(m0[1]));
      if (!x?.helper?.expired) return send(res, 404, { error: 'not found' });
      if (!settings.systemBot.enabled) return send(res, 409, { error: `${settings.systemBot.name} (the system bot) is switched off` });
      try {
        const c = consults.askAgain(x.helper.expired.consultId);
        console.log(`system-bot: consult ${c.id} asks ${c.again} again (${actor})`);
        return send(res, 200, { ok: true, id: c.id });
      } catch (err) { return send(res, err.status || 500, { error: err.code === 'open' ? t('askAgainOpen') : t('askAgainNot', { error: err.message }) }); }
    }
    // Clears stale history entries (not open requests, which are always derived live and never stored
    // here) from the inbox list itself, not just its read/unread state.
    if (p === '/api/inbox/dismiss' && req.method === 'POST') {
      const { ids } = await readJson(req);
      // An approval of a helper that ran out is the user's to clear away, not an agent's (nor Ace's).
      const mayGo = toolToken ? (x) => toolSees(x) && !(x.helper?.expired && !x.helper.expired.asked)
        : (x) => seesItem(who)(x) && (!who || x.people?.includes(who.id) || (can(who, 'cards.own') && (!x.sessionId || mayChange(who, x.sessionId))));
      const removed = inbox.dismiss(ids === 'all' ? 'all' : Array.isArray(ids) ? ids.map(String) : [], mayGo);
      if (who && !removed.length && Array.isArray(ids) && ids.some((id) => inbox.has(id))) throw missingRight();
      broadcast('inbox-dismiss', { ids: removed });
      pushInbox();
      return send(res, 200, { ok: true, removed, unread: unreadFor(who) });
    }
    // The assistant's own learning loop: one entry per post of Ace's own, its 👍/👎 (or none) and
    // whether the ignored-post nudge (`SystemBot#checkIgnored`) was ever offered for it.
    if (p === '/api/feedback' && req.method === 'GET') {
      return send(res, 200, { reactions: systemBot.feedback() });
    }
    // A permission of an agent of a source (its plugin answers it).
    if ((m0 = p.match(/^\/api\/agents\/([^/]+)\/permissions\/([^/]+)$/)) && req.method === 'POST') {
      const [, agentId, rid] = m0.map(decodeURIComponent);
      const { decision, message } = await readJson(req);
      if (!['allow', 'deny'].includes(decision)) return send(res, 400, { error: 'decision must be allow or deny' });
      const src = agentSources.owner(agentId);
      if (!src?.respondPermission) return send(res, 404, { error: 'not found' });
      const result = await src.respondPermission(agentId, rid, decision, decision === 'deny' ? String((who ? ownWords(message) : message) || '').slice(0, 500) || undefined : undefined, actor);
      const asked = inbox.get(`perm:${rid}`);
      if (who && asked?.resolution) inbox.update(asked.id, { resolution: { ...asked.resolution, person: who.id } });
      if (asked?.sessionId) cardPeople.note(asked.sessionId, by, decision === 'allow' ? 'approved' : 'denied', decision === 'allow' ? 'once' : null);
      return send(res, 200, { ok: true, result });
    }

    // ---- library (skills, MCP servers) ----
    if (await handleLibrary(library, { req, res, p, url, send, readJson, actor })) return;

    // ---- web push ----
    if (p.startsWith('/api/push')) {
      if (!push) return send(res, 404, { error: 'push disabled (AGENTBOX_UI_PUSH=off)' });
      const deviceKey = who ? ['person', who.id, who.device].filter(Boolean).join(':') : auth.device?.id || (auth.user ? `proxy:${auth.user}` : auth.via);
      const deviceName = auth.device?.name || who?.name || auth.user || 'Browser';
      if (p === '/api/push' && req.method === 'GET') return send(res, 200, { publicKey: push.publicKey, subscriptions: push.forDevice(deviceKey), agentSources: agentSources.infos() });
      const body = await readJson(req);
      if (p === '/api/push/subscribe' && req.method === 'POST') return send(res, 200, push.subscribe(deviceKey, deviceName, body.subscription, body.settings));
      // Native app (app/): FCM device token instead of a Web Push subscription.
      if (p === '/api/push/native' && req.method === 'POST') {
        try { return send(res, 200, push.subscribeNative(deviceKey, deviceName, body, body.settings)); } catch (err) { return send(res, err.status || 400, { error: err.message }); }
      }
      if (p === '/api/push/settings' && req.method === 'POST') {
        const settings = push.updateSettings(deviceKey, body.endpoint, body.settings || {});
        return settings ? send(res, 200, { settings }) : send(res, 404, { error: 'subscription not found' });
      }
      if (p === '/api/push/unsubscribe' && req.method === 'POST') { push.unsubscribe(deviceKey, body.endpoint); return send(res, 200, { ok: true }); }
      if (p === '/api/push/test' && req.method === 'POST') {
        if (!push.forDevice(deviceKey).some((x) => x.endpoint === body.endpoint)) return send(res, 404, { error: 'subscription not found' });
        const sent = await push.notify({ category: 'done', source: 'hermes', title: 'Agentbox', body: t('nTestBody'), tag: 'test', url: '#/inbox', badge: badgeCount(who), ttl: 120 }, { only: body.endpoint });
        return send(res, sent ? 200 : 502, sent ? { ok: true } : { error: 'push service refused the message' });
      }
      if (p === '/api/push/presence' && req.method === 'POST') { push.setPresence(deviceKey, body.visible); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: 'not found' });
    }

    if (p === '/api/events') {
      sse.attach(req, res, [
        ['gateway', { connected: gateway.connected }],
        ['remote', remoteView()],
        ['inbox', who ? inboxView(who) : { open: openItems(), unread: inbox.unread() }],
      ], who?.id ?? null);
      return;
    }
    if (p === '/api/health') return send(res, 200, { ok: true, gateway: gateway.connected, origin: gateway.origin, bootId: sse.bootId, build: sse.build(), ...(cfg.boxes && { boxes: true }) });

    let m;
    if ((m = p.match(/^\/api\/media\/([^/]+)\/([^/]+)$/))) {
      const file = board.mediaPath(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
      if (!file || !fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': MEDIA[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }

    if (p === '/api/file' || p === '/api/hermes-file') {
      // Images referenced by local path in transcripts and MEDIA attachments; see src/local-files.mjs.
      const img = seesPath(who, url.searchParams.get('path')) && resolveImage(url.searchParams.get('path'));
      if (!img) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': img.type, 'Content-Length': img.size, 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'; sandbox", ...SECURITY_HEADERS });
      return fs.createReadStream(img.file).pipe(res);
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/file(\/text)?$/)) && (req.method === 'GET' || req.method === 'HEAD')) {
      // A file the chat mentions: preview (inline types only), text (JSON) or download. Everything else 404.
      const id = decodeURIComponent(m[1]);
      const key = url.searchParams.get('path') || '';
      const refs = sessionRefs(id);
      const f = refs?.has(key) ? files.resolve(key, { explicit: refs.get(key) }) : null;
      if (!f) return send(res, 404, { error: 'not found' });
      const { maxPreviewBytes, maxDownloadBytes } = files.limits;
      if (m[2]) {
        if (!files.previewable(f) || inlineType(f.file)) return send(res, 415, { error: 'no text preview for this file' });
        return send(res, 200, files.readText(f));
      }
      const safe = { 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
      if (url.searchParams.get('download') === '1') {
        if (f.size > maxDownloadBytes) return send(res, 413, { error: `larger than ${cfg.files.maxDownloadMb} MB (AGENTBOX_UI_FILE_DOWNLOAD_MB)` });
        return sendFile(req, res, { file: f.file, type: 'application/octet-stream', size: f.size, mtimeMs: f.mtimeMs }, { ...safe, 'Content-Disposition': attachmentHeader(f.name), 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Frame-Options': 'DENY' });
      }
      // Inline: images (no SVG), audio, video, PDF. HTML, SVG and the rest are never rendered from here.
      const type = inlineType(f.file);
      if (!type || !files.previewable(f)) return send(res, 415, { error: 'not previewable' });
      if (f.size > (type.startsWith('video/') ? maxDownloadBytes : maxPreviewBytes)) return send(res, 413, { error: 'too large for a preview' });
      const csp = /^(audio|video)\//.test(type) ? "default-src 'none'; media-src 'self'" : type === 'application/pdf' ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox";
      return sendFile(req, res, { file: f.file, type, size: f.size, mtimeMs: f.mtimeMs }, { ...safe, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'Content-Security-Policy': csp });
    }

    if (p === '/api/artifacts' && req.method === 'GET') return send(res, 200, artifactPage(url.searchParams, who));
    if (p === '/api/search' && req.method === 'GET') {
      const q = (url.searchParams.get('q') || '').slice(0, 200);
      const { title, content } = store.search(q, { includeArchived: url.searchParams.get('archived') === '1', limit: who?.projects ? 300 : 30 });
      const card = (id) => {
        const row = systemBot.isOwn(id) || !sees(who, id) ? null : store.getSession(id);
        return row && !isEmptyShell(row) ? { ...toCard(row), archived: !!row.archived, messageCount: row.message_count || 0 } : null;
      };
      const byTitle = title.map((id) => { const c = card(id); return c && { session: c }; }).filter(Boolean);
      const titled = new Set(title);
      const byContent = content.map((h) => {
        const c = card(h.id);
        const role = h.role === 'user' && previewOf(h.head, { kind: h.kind }).event ? 'event' : h.role;
        return c && { session: c, hit: { msgId: h.msg_id, role, ts: h.ts, snippet: h.snip, hits: h.hits }, alsoTitle: titled.has(h.id) };
      }).filter(Boolean);
      return send(res, 200, { q, title: byTitle.slice(0, 30), content: byContent.slice(0, 30) });
    }
    if (p === '/api/sessions' && req.method === 'GET') {
      // Snoozed and returned cards come with the first page too: the board's filter counts them (ADR 0026).
      const pinnedIds = [...new Set([...Object.keys(board.data.created), ...Object.keys(board.data.overrides), ...snoozes.ids(board).filter((id) => !id.startsWith('draft:'))])];
      const drafts = Object.values(board.data.drafts).map(draftCard);
      let page;
      // Chat-tab sessions are never board cards (ADR 0022), archived cards come with GET /api/board/archive
      // (ADR 0028): both left out in SQL, before the LIMIT. `archivedCount` for the board's filter.
      const excludeIds = [...quick.ids(), ...archives.ids(board), ...systemBot.ownIds()];
      // ?project=<id> (ADR 0038): one project's cards; without it every card (clients from before projects).
      const project = url.searchParams.get('project');
      const place = project ? { project, folders: projects.filter(project) } : who?.projects ? { folders: projects.filterAll(who.projects) } : {};
      if (who?.projects) place.visible = (c) => seesProject(who, c.project);
      try { page = sessionPage(url.searchParams, { store, systemSources: SYSTEM_SOURCES, pinnedIds, excludeIds, drafts, toCard, isEmptyShell, ...place }); }
      catch (err) { if (err.status === 400) return send(res, 400, { error: err.message }); throw err; }
      return send(res, 200, { ...page, archivedCount: archives.count(board, only(who)), gateway: gateway.connected });
    }

    // ---- Chat tab: the feed of one-message sessions (ADR 0022) ----
    if (p === '/api/quick' && req.method === 'GET') {
      const raw = Number(url.searchParams.get('limit'));
      const limit = raw > 0 ? Math.min(Math.floor(raw), 200) : 50;
      const before = url.searchParams.get('before');
      if (before && !parseFeedCursor(before)) return send(res, 400, { error: 'invalid cursor' });
      return send(res, 200, { ...quickFeed({ limit, before, visible: only(who) }), profile: profileView(), gateway: gateway.connected });
    }
    // Archive a feed entry (ADR 0026): PUT archives, DELETE restores. The Hermes session stays as it is.
    // Archiving ends a snooze and drops the "back" mark (ADR 0027).
    if ((m = p.match(/^\/api\/quick\/([^/]+)\/archive$/)) && (req.method === 'PUT' || req.method === 'DELETE')) {
      const id = decodeURIComponent(m[1]);
      const row = quick.has(id) && (isBotPost(id) ? { id, last_msg_id: 0 } : store.getSession(id));
      if (!row) return send(res, 404, { error: 'not found' });
      if (req.method === 'PUT') { snoozes.clear(id); archives.archive(id, { msgId: row.last_msg_id ?? 0 }); }
      else archives.unarchive(id);
      cardPeople.note(id, by, req.method === 'PUT' ? 'archived' : 'restored');
      const item = isBotPost(id) ? botPostItem(id) : quickItem(toCard(row));
      broadcast('quick', item);
      return send(res, 200, { item });
    }
    // ---- Archive board cards (ADR 0028): one card, many at once (Done's "Archive all"), the archive's list ----
    // The Hermes session stays as it is. Archiving ends a snooze; new activity brings a card back (toCard).
    // Chat-tab entries archive through /api/quick/:id/archive; here they are taken too (like /snooze).
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/archive$/)) && (req.method === 'PUT' || req.method === 'DELETE')) {
      const id = decodeURIComponent(m[1]);
      if (id.startsWith('draft:')) return send(res, 400, { error: 'drafts are deleted, not archived' });
      const row = store.getSession(id);
      if (!row || isEmptyShell(row)) return send(res, 404, { error: 'not found' });
      if (req.method === 'PUT') { snoozes.clear(id); archives.archive(id, { msgId: row.last_msg_id ?? 0 }); }
      else archives.unarchive(id);
      cardPeople.note(id, by, req.method === 'PUT' ? 'archived' : 'restored');
      const card = toCard(row);
      emitCard(card);
      return send(res, 200, { session: card, ...(card.quick ? { item: quickItem(card) } : {}) });
    }
    if ((p === '/api/board/archive' || p === '/api/board/restore') && req.method === 'POST') {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids) || ids.length > 1000 || ids.some((x) => typeof x !== 'string')) return send(res, 400, { error: 'ids: a list of session ids' });
      // Board cards only: drafts are deleted, Chat-tab entries have their own archive; unknown ids are skipped.
      const all = [...new Set(ids)].filter((id) => !id.startsWith('draft:') && !quick.has(id)).map((id) => store.getSession(id)).filter((r) => r && !isEmptyShell(r));
      const rows = all.filter((r) => mayChange(who, r.id));
      if (all.length && !rows.length) throw missingRight();
      let done;
      if (p === '/api/board/archive') {
        for (const r of rows) snoozes.clear(r.id);
        archives.archiveMany(rows.map((r) => ({ id: r.id, msgId: r.last_msg_id ?? 0 })));
        done = rows.map((r) => r.id);
      } else done = archives.unarchiveMany(rows.map((r) => r.id));
      for (const id of done) cardPeople.note(id, by, p === '/api/board/archive' ? 'archived' : 'restored');
      const byId = new Map(rows.map((r) => [r.id, r]));
      const sessions = done.map((id) => toCard(byId.get(id)));
      for (const card of sessions) emitCard(card);
      return send(res, 200, { ids: done, sessions, archivedCount: archives.count(board, only(who)) });
    }
    // The archive, the latest archived first (the board's filter "Archived" shows it). A card that new activity
    // brought back while it is read comes without archivedAt: the app puts it back on the board.
    if (p === '/api/board/archive' && req.method === 'GET') {
      const raw = Number(url.searchParams.get('limit'));
      const limit = raw > 0 ? Math.min(Math.floor(raw), 500) : 100;
      const before = url.searchParams.get('before');
      if (before && !parseArchiveCursor(before)) return send(res, 400, { error: 'invalid cursor' });
      const page = archives.page(board, { limit, before, visible: only(who) });
      const rows = new Map(store.sessionsByIds(page.ids).map((r) => [r.id, r]));
      const sessions = page.ids.map((id) => rows.get(id)).filter((r) => r && !isEmptyShell(r)).map(toCard);
      return send(res, 200, { sessions, nextCursor: page.nextCursor, archivedCount: archives.count(board, only(who)) });
    }
    // Live dictation where the device has no speech recognizer (or it is switched off, e.g. macOS Dictation): the
    // composer sends the recording so far every few seconds and shows the text; nothing is stored or sent to a chat.
    if (p === '/api/transcribe' && req.method === 'POST') {
      const body = await readJson(req);
      if (!body.data || !/^audio\//.test(String(body.type || ''))) return send(res, 400, { error: 'audio expected' });
      try {
        const r = await gateway.transcribe({ data: body.data, type: body.type });
        if (r.ok === false) return send(res, 502, { error: clip(String(r.error || r.detail || 'transcription failed'), 300) });
        return send(res, 200, { text: String(r.transcript || '').trim() });
      } catch (err) { return send(res, 502, { error: clip(err.message, 300) }); }
    }
    if (p === '/api/quick' && req.method === 'POST') {
      const body = await readMessage();
      if (!String(body.text || '').trim() && !body.images?.length && !body.audio && !body.files?.length) return send(res, 400, { error: 'empty message' });
      const bad = checkFiles(body.files);
      if (bad) return send(res, bad.status, { error: bad.message });
      const id = await startQuick({ ...body, author: auth.member, who, by, project: toolProject(who ? projectFor(who, body.project) : toolToken || typeof body.project === 'string' ? body.project : null, auth.via === BOT_ACTOR).id });
      const card = cardById(id);
      if (!card) return send(res, 502, { error: 'Agentbox did not create the session' });
      const item = quickItem(card);
      broadcast('quick', item);
      return send(res, 200, { item });
    }

    // ---- Settings → Usage: what the assistant used; people only ----
    if (p === '/api/usage' && req.method === 'GET') {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
      return send(res, 200, { ...readUsage(profileHomes(hermesRoot(HERMES_HOME)), { main: PROFILE, days, prices }), ace: botProfile.name, month: spend.look() });
    }
    if (p === '/api/usage/limits' && req.method === 'GET') {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      try { return send(res, 200, await subscriptionLimits.view({ names: !who || can(who, 'ai.manage') })); } catch (err) { return send(res, 500, { error: clip(err.message, 200) }); }
    }
    if (p === '/api/usage' && req.method === 'PUT') {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      try { return send(res, 200, { month: spend.setLimit((await readJson(req)).limit) }); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }

    // ---- Settings → Automations: what Ace does on a schedule; people only (Ace has his own logged route) ----
    if (p === '/api/automations' || p.startsWith('/api/automations/')) {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      try {
        if (req.method === 'POST') await hermesAdmin.automation(String((await readJson(req)).op || ''), p.slice('/api/automations/'.length));
        else if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
        return send(res, 200, { automations: hermesAdmin.automations() });
      } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }

    // ---- Settings → Memory: what the assistant remembers; people only ----
    if (p === '/api/memory') {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      try {
        if (req.method === 'POST') changeMemory(HERMES_HOME, await readJson(req));
        else if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
        return send(res, 200, readMemory(HERMES_HOME));
      } catch (err) { return send(res, err.status || 500, { error: err.message }); }
    }

    // ---- Settings → Ace: the default chat model and the system bot (ADR 0032); people only ----
    if (p === '/api/settings' || p.startsWith('/api/system-bot')) {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      if (p === '/api/settings' && req.method === 'GET') return send(res, 200, settingsView(who));
      if (p === '/api/settings' && req.method === 'PUT') {
        const patch = await readJson(req);
        for (const key of Object.keys(patch || {})) need(who, key === 'models' ? 'ai.manage' : 'ace.manage');
        // Ace's model lives in his profile (ADR 0035): written there; settings keep it for the fallback mode.
        if (patch?.models && typeof patch.models === 'object' && 'systemBot' in patch.models && fs.existsSync(botProfile.home)) {
          try {
            const m = writeBotModel(botProfile.home, patch.models.systemBot || null, HERMES_HOME);
            console.log(`system-bot: model of ${botProfile.name} set to ${m ? `${m.model}${m.provider ? ` (${m.provider})` : ''}` : 'none'} (${actor})`);
          } catch (err) { return send(res, 500, { error: `could not write the model into ${botProfile.name}: ${err.message}` }); }
        }
        // Ace's default project: one that exists (ADR 0043).
        if (patch?.systemBot && typeof patch.systemBot === 'object' && 'project' in patch.systemBot) {
          try { patch.systemBot.project = projects.resolve(patch.systemBot.project).id; } catch (err) { return send(res, err.status || 400, { error: err.message }); }
        }
        settings.update(patch);
        console.log(`settings changed by ${actor} (system bot ${settings.systemBot.enabled ? 'on' : 'off'}, ${settings.systemBot.autonomy})`);
        return send(res, 200, settingsView(who));
      }
      if (p === '/api/system-bot' && req.method === 'GET') return send(res, 200, botStatusView(who));
      // ---- Datenquellen: the served profile's MCP servers, off or read-only in Ace's profile (ADR 0035) ----
      if (p === '/api/system-bot/sources' && req.method === 'GET') {
        if (fs.existsSync(botProfile.home)) startWithRecommended();
        return send(res, 200, { profile: botProfile.name, own: fs.existsSync(botProfile.home), sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)\/tools$/)) && req.method === 'POST') {
        const name = decodeURIComponent(m[1]);
        const t = servedTarget();
        const model = t && library?.serversOf(t)[name];
        if (!model) return send(res, 404, { error: `${name} is not an MCP server of profile ${PROFILE}` });
        const r = await listToolsForGrant(t, model, { hermesBin: cfg.library.hermesBin });
        if (!r.ok) return send(res, 502, { error: r.error || 'the server did not list its tools' });
        botProbed[name] = { tools: r.tools, at: new Date().toISOString() };
        console.log(`system-bot: listed ${r.tools.length} tools of ${name} for a data source grant (${r.via}, ${actor})`);
        return send(res, 200, { sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)$/)) && req.method === 'PUT') {
        if (!fs.existsSync(botProfile.home)) return send(res, 409, { error: `${settings.systemBot.name} has no profile of his own yet` });
        const name = decodeURIComponent(m[1]);
        const b = await readJson(req);
        let r;
        try { r = setDataSource({ botHome: botProfile.home, servedHome: HERMES_HOME, name, level: b?.level, tools: b?.tools, known: botProbed[name] || null }); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
        console.log(`system-bot: data source ${name} for ${botProfile.name}: ${r.level === 'read' ? `read-only, ${r.tools.length} tools (${r.tools.join(', ')})` : 'off'} (${actor})`);
        systemBot.resume('profile');
        mcpReloadDue = true;
        reloadMcp();
        return send(res, 200, { sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      // Per-tool overrides and the server's "read-only configured" switch (ADR 0037).
      if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)\/overrides$/)) && req.method === 'PUT') {
        if (!fs.existsSync(botProfile.home)) return send(res, 409, { error: `${settings.systemBot.name} has no profile of his own yet` });
        const name = decodeURIComponent(m[1]);
        const b = await readJson(req);
        let r;
        try { r = setSourceOverrides({ botHome: botProfile.home, servedHome: HERMES_HOME, name, allow: b?.allow, deny: b?.deny, readOnlyServer: !!b?.readOnlyServer, known: botProbed[name] || null }); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
        console.log(`system-bot: data source ${name} overrides: allow ${r.overrides.allow.length}, deny ${r.overrides.deny.length}, read-only server ${r.overrides.readOnlyServer ? 'on' : 'off'}${r.regranted ? ` (granted again: ${r.level === 'read' ? `${r.tools.length} tools` : 'off'})` : ''} (${actor})`);
        if (r.regranted) { systemBot.resume('profile'); mcpReloadDue = true; reloadMcp(); }
        return send(res, 200, { sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      // Hermes' trust tier of one source, the user's choice (ADR 0035 addendum): full, untrusted or null (automatic = full).
      // Behind the people-only block above: Ace's tokens get 403, his Hermes administration cannot write mcp_servers.
      if ((m = p.match(/^\/api\/system-bot\/sources\/([^/]+)\/trust$/)) && req.method === 'PUT') {
        if (!fs.existsSync(botProfile.home)) return send(res, 409, { error: `${settings.systemBot.name} has no profile of his own yet` });
        const name = decodeURIComponent(m[1]);
        const b = await readJson(req);
        if (!b || typeof b !== 'object' || !('trust' in b)) return send(res, 400, { error: 'trust: full, untrusted or null' });
        let r;
        try { r = setSourceTrust({ botHome: botProfile.home, servedHome: HERMES_HOME, name, trust: b.trust }); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
        console.log(`system-bot: data source ${name} trust ${r.choice || 'automatic'}${r.applied ? ` (now ${r.trust} in ${botProfile.name})` : ' (not granted: kept for the grant)'} (${actor})`);
        if (r.applied) { systemBot.resume('profile'); mcpReloadDue = true; reloadMcp(); }
        return send(res, 200, { sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      // "Empfohlen": every known server's read tools at once (GET counts, POST grants).
      if (p === '/api/system-bot/sources-recommended' && (req.method === 'GET' || req.method === 'POST')) {
        if (!fs.existsSync(botProfile.home)) return send(res, 409, { error: `${settings.systemBot.name} has no profile of his own yet` });
        const apply = req.method === 'POST';
        let r;
        try { r = recommendedSources({ botHome: botProfile.home, servedHome: HERMES_HOME, probed: botProbed, apply }); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
        if (apply) { console.log(`system-bot: recommended data sources granted: ${r.servers.length} servers, ${r.read} read tools (${actor})`); systemBot.resume('profile'); mcpReloadDue = true; reloadMcp(); }
        return send(res, 200, { summary: r, sources: listDataSources({ servedHome: HERMES_HOME, botHome: botProfile.home, probed: botProbed }) });
      }
      if (p === '/api/system-bot/migration-note' && req.method === 'DELETE') {
        if (fs.existsSync(botProfile.home)) writeBotState(botProfile.home, { ...readBotState(botProfile.home), migrationNoteDismissed: true });
        return send(res, 200, botStatusView(who));
      }
      if (p === '/api/system-bot/rules' && req.method === 'PUT') {
        const { rules } = await readJson(req);
        if (!Array.isArray(rules)) return send(res, 400, { error: 'rules: a list' });
        systemBot.setRules(rules);
        return send(res, 200, botStatusView(who));
      }
      // One rule removed with one click (0.12.1), e.g. a rule Ace learned that does not fit.
      if ((m = p.match(/^\/api\/system-bot\/rules\/([0-9a-f-]{36})$/)) && req.method === 'DELETE') {
        if (!systemBot.removeRule(m[1])) return send(res, 404, { error: 'not found' });
        console.log(`system-bot: rule removed (${actor})`);
        return send(res, 200, botStatusView(who));
      }
      if ((m = p.match(/^\/api\/system-bot\/posts\/([^/]+)$/)) && req.method === 'GET') {
        const result = systemBot.scriptResult(decodeURIComponent(m[1]));
        return result ? send(res, 200, result) : send(res, 404, { error: 'not found' });
      }
      if (p === '/api/system-bot/posts' && req.method === 'POST') {
        const r = await scriptAskPost(await readJson(req));
        if (r.status === 201) console.log(`system-bot: question from a script (${actor})`);
        return send(res, r.status, r.body);
      }
      if ((m = p.match(/^\/api\/system-bot\/pushes\/([0-9a-f-]{36})$/)) && req.method === 'POST') {
        const sent = await pushGate.tick(m[1], true, who?.id);
        if (sent === null) return send(res, 404, { error: 'not found' });
        if (!sent) return send(res, 409, { error: 'No eligible device accepted the push' });
        return send(res, 200, botStatusView(who));
      }
      // Posts the daily budget held back (0.12.1): show one now (POST), or drop it (DELETE).
      if ((m = p.match(/^\/api\/system-bot\/pending\/([0-9a-f-]{36})$/)) && (req.method === 'POST' || req.method === 'DELETE')) {
        if (!systemBot.data.pending.some((x) => x.id === m[1])) return send(res, 404, { error: 'not found' });
        if (req.method === 'DELETE') systemBot.dropPending(m[1]);
        else await systemBot.flushPending({ only: m[1], force: true });
        return send(res, 200, botStatusView(who));
      }
      // Its Hermes skills and memory (ADR 0034): read, switch off, remove. Only its own profile.
      if ((m = p.match(/^\/api\/system-bot\/skills\/([^/]+)$/))) {
        if (!fs.existsSync(botProfile.home)) return send(res, 404, { error: 'the bot has no profile of its own' });
        const name = decodeURIComponent(m[1]);
        if (req.method === 'GET') { const sk = readBotSkill(botProfile.home, name); return sk ? send(res, 200, sk) : send(res, 404, { error: 'not found' }); }
        if (req.method === 'PUT') {
          const { enabled } = await readJson(req);
          if (typeof enabled !== 'boolean') return send(res, 400, { error: 'enabled: true or false' });
          let ok;
          try { ok = setBotSkillEnabled(botProfile.home, name, enabled); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
          if (!ok) return send(res, 404, { error: 'not found' });
          console.log(`system-bot: skill ${name} ${enabled ? 'on' : 'off'} (${actor})`);
          return send(res, 200, botStatusView(who));
        }
        if (req.method === 'DELETE') {
          let ok;
          try { ok = archiveBotSkill(botProfile.home, name); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
          if (!ok) return send(res, 404, { error: 'not found' });
          console.log(`system-bot: skill ${name} archived (${actor})`);
          return send(res, 200, botStatusView(who));
        }
      }
      if ((m = p.match(/^\/api\/system-bot\/memory\/([0-9a-f]{12})$/)) && req.method === 'DELETE') {
        if (!fs.existsSync(botProfile.home) || !removeMemoryEntry(botProfile.home, m[1])) return send(res, 404, { error: 'not found' });
        console.log(`system-bot: memory entry removed (${actor})`);
        return send(res, 200, botStatusView(who));
      }
      if ((m = p.match(/^\/api\/system-bot\/actions\/([0-9a-f-]{36})\/undo$/)) && req.method === 'POST') {
        const a = systemBot.action(m[1]);
        if (!a) return send(res, 404, { error: 'not found' });
        if (!(await systemBot.undoAction(a.id, { by: actor }))) return send(res, 409, { error: a.undone ? 'already undone' : 'this action cannot be undone' });
        publishFeedback({ reaction: 'undo', cardId: a.cardId, title: a.title, action: a.kind, column: a.column });
        if (a.postId && quick.has(a.postId)) { const c = cardById(a.postId); if (c) broadcast('quick', quickItem(c)); broadcast('reload', { id: a.postId, final: true }); }
        return send(res, 200, botStatusView(who));
      }
      if ((m = p.match(/^\/api\/system-bot\/posts\/([^/]+)\/([a-z-]+)(?:\/([\w-]{1,20}))?$/)) && req.method === 'POST') {
        if (!POST_CHOICES.includes(m[2])) return send(res, 400, { error: `choice: one of ${POST_CHOICES.join(', ')}` });
        const id = decodeURIComponent(m[1]);
        mayPress(who, id, m[2], m[3]);
        const r = await botPostChoice(id, m[2], { actor, who, by }, m[3] || null);
        return r.status === 200 ? send(res, 200, { item: r.item }) : send(res, r.status, { error: r.error });
      }
      return send(res, 404, { error: 'not found' });
    }

    // The "new chat" model picker: Hermes' model.options for this backend's profile (models.mjs).
    // ---- Projects and labels (ADR 0038) ----
    if (p === '/api/projects' && req.method === 'GET') {
      // The tools see ids and names only (no folders, labels or profiles).
      if (toolToken) return send(res, 200, { projects: botProjects().list, ...(auth.via === BOT_ACTOR ? { default: settings.systemBot.project } : {}) });
      return send(res, 200, placesView(who));
    }
    // Making, joining and splitting projects is for people who see them all.
    if (/^\/api\/projects(\/[^/]+\/(join|split))?$/.test(p)) needAll(who);
    if (p === '/api/projects' && req.method === 'POST') {
      const body = await readJson(req);
      const project = await projects.create({ name: body.name, folder: body.folder });
      broadcastPlaces();
      return send(res, 200, { project, ...placesView() });
    }
    if ((m = p.match(/^\/api\/projects\/([^/]+)$/)) && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const id = decodeURIComponent(m[1]);
      if (who && !seesProject(who, id)) return send(res, 404, { error: 'unknown project' });
      if (req.method === 'PATCH') await projects.rename(id, (await readJson(req)).name);
      else await projects.archive(id);
      broadcastPlaces();
      if (req.method === 'DELETE') broadcast('reload', { board: true });
      return send(res, 200, placesView(who));
    }
    // Several repositories in one project (ADR 0051): another becomes part of it, or one of its folders leaves it.
    if ((m = p.match(/^\/api\/projects\/([^/]+)\/(join|split)$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const body = await readJson(req);
      let project;
      if (m[2] === 'join') {
        project = await projects.join(id, String(body.project || ''));
        movePlaces(body.project, id);
      } else project = await projects.split(id, String(body.folder || ''));
      labelsChanged();
      broadcast('reload', { board: true });
      return send(res, 200, { project, ...placesView() });
    }
    if (p === '/api/labels' && req.method === 'POST') {
      const body = await readJson(req);
      if ((body.project !== DEFAULT_PROJECT && !projects.get(body.project)) || (who && !seesProject(who, body.project))) return send(res, 404, { error: 'unknown project' });
      const label = labels.create(body);
      labelsChanged();
      return send(res, 200, { label, ...placesView(who) });
    }
    if ((m = p.match(/^\/api\/labels\/([0-9a-f-]{36})$/)) && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const id = decodeURIComponent(m[1]);
      if (who && labels.get(id) && !seesProject(who, labels.get(id).project)) return send(res, 404, { error: 'unknown label' });
      const cards = req.method === 'PATCH' ? (labels.update(id, await readJson(req)), Object.keys(board.data.cardLabels).filter((c) => board.data.cardLabels[c] === id)) : labels.remove(id);
      labelsChanged();
      for (const c of cards) pushCard(c, true);
      return send(res, 200, placesView(who));
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/label$/)) && req.method === 'PUT') {
      const id = decodeURIComponent(m[1]);
      const card = cardById(id);
      if (!card) return send(res, 404, { error: 'not found' });
      const body = await readJson(req);
      labels.setCard(id, typeof body.label === 'string' && body.label ? body.label : null, card.project);
      cardPeople.note(id, by, 'label', labels.get(body.label)?.name || null);
      pushCard(id, true);
      return send(res, 200, { session: cardById(id) });
    }

    // ---- Settings → Agents (ADR 0040): Hermes profiles and their default model; people only ----
    if (p === '/api/hermes/profiles' || p.startsWith('/api/hermes/profiles/')) {
      if (toolToken) return send(res, 403, { error: 'not available to the tools' });
      if (p === '/api/hermes/profiles' && req.method === 'GET') return send(res, 200, agentProfilesView());
      if (p === '/api/hermes/profiles' && req.method === 'POST') return profileWrite(res, async () => {
        const body = await readJson(req);
        const r = await hermesAdmin.profileCreate(body?.name, { description: body?.description, model: body?.model ? String(body.model).trim() : null, provider: body?.provider ? String(body.provider).trim() : null });
        console.log(`agents: profile ${r.after.name} created${r.after.model ? ` with ${r.after.model}` : ''} (${actor})${r.modelError ? `; model not set: ${r.modelError}` : ''}`);
        return r;
      });
      if (p === '/api/hermes/profiles/backups' && req.method === 'GET') return send(res, 200, { backups: hermesAdmin.profileBackups() });
      m = p.match(/^\/api\/hermes\/profiles\/([^/]+)(?:\/(models|model|contents|soul|restore))?$/);
      const name = m ? decodeURIComponent(m[1]) : '';
      if (m?.[2] === 'restore' && req.method === 'POST') return profileWrite(res, async () => {
        const body = await readJson(req);
        const r = await hermesAdmin.profileRestore(name, String(body?.backup || ''));
        // The labels the delete unlinked point at the profile again.
        for (const id of unlinkedLabels.get(name) || []) { try { if (labels.get(id) && !labels.get(id).profile) labels.update(id, { profile: name }); } catch { /* label changed */ } }
        if (unlinkedLabels.delete(name)) labelsChanged();
        console.log(`agents: profile ${name} restored from ${body.backup} (${actor})`);
        return r;
      });
      if (!m || !PROFILE_NAME.test(name) || !profileHome(hermesRoot(HERMES_HOME), name)) return send(res, 404, { error: 'no such profile' });
      if (!m[2] && req.method === 'PATCH') return profileWrite(res, async () => {
        const body = await readJson(req);
        if (typeof body?.name === 'string' && body.name !== name) {
          const r = await hermesAdmin.profileRename(name, body.name.trim());
          profileModelOptions.delete(name);
          // Bot labels follow the new name (Hermes migrates its own state; the labels are this backend's).
          let moved = 0;
          for (const l of labels.list()) if (l.profile === name) { labels.update(l.id, { profile: r.after.name }); moved++; }
          if (moved) labelsChanged();
          console.log(`agents: profile ${name} renamed to ${r.after.name}${moved ? `, ${moved} label(s) follow` : ''} (${actor})`);
          return r;
        }
        if (body?.description !== undefined) {
          const r = await hermesAdmin.profileDescribe(name, body.description);
          console.log(`agents: description of ${name} changed (${actor})`);
          return r;
        }
        throw Object.assign(new Error('name or description'), { status: 400 });
      });
      if (!m[2] && req.method === 'DELETE') return profileWrite(res, async () => {
        const r = await hermesAdmin.profileDelete(name);
        profileModelOptions.delete(name);
        const ids = labels.list().filter((l) => l.profile === name).map((l) => l.id);
        for (const id of ids) labels.update(id, { profile: null });
        if (ids.length) { unlinkedLabels.set(name, ids); labelsChanged(); }
        console.log(`agents: profile ${name} deleted, backup ${r.backup}${ids.length ? `, ${ids.length} label(s) unlinked` : ''} (${actor})`);
        return { ...r, labels: ids.length };
      });
      if (m[2] === 'contents' && req.method === 'GET') {
        return send(res, 200, { name, ...profileContents(profileHome(hermesRoot(HERMES_HOME), name)), labels: labels.list().filter((l) => l.profile === name).map((l) => l.name) });
      }
      if (m[2] === 'soul' && req.method === 'GET') {
        try { return send(res, 200, hermesAdmin.soul(name)); } catch (err) { return send(res, err.status || 500, { error: err.message }); }
      }
      if (m[2] === 'soul' && req.method === 'PUT') return profileWrite(res, async () => {
        const body = await readJson(req);
        const r = await hermesAdmin.setSoul(name, body?.text, { base: body?.base });
        console.log(`agents: SOUL of ${name} saved (${Buffer.byteLength(r.after.text)} bytes, was ${Buffer.byteLength(r.before.text)}) (${actor})`);
        return r;
      });
      if (m[2] === 'models' && req.method === 'GET') {
        if (!gateway.connected) return send(res, 503, { error: 'Agentbox gateway not connected' });
        try { return send(res, 200, await profileOptions(name)); } catch (err) { return send(res, 502, { error: err.message }); }
      }
      if (m[2] === 'model' && req.method === 'PUT') {
        const body = await readJson(req);
        const choice = body?.model == null ? { model: null } : { model: String(body.model).trim(), provider: body.provider == null ? null : String(body.provider).trim() || undefined };
        try {
          // Each profile has its own model: the chats' (served) and Ace's in the background never follow each other.
          const r = await hermesAdmin.setModel(adminProfile(name), choice);
          // Ace's model in the background: the settings keep a copy for the fallback mode (as PUT /api/settings does).
          if (name === botProfile.name) settings.update({ models: { systemBot: r.after.model ? { model: r.after.model, provider: r.after.provider || '' } : null } });
          console.log(`agents: model of ${name} set to ${r.after.model ? `${r.after.model}${r.after.provider ? ` (${r.after.provider})` : ''}` : 'none'} (was ${r.before.model || 'none'}, ${actor})`);
          return send(res, 200, { name, before: r.before, after: r.after, ...agentProfilesView() });
        } catch (err) { return send(res, err.status || 500, { error: err.message }); }
      }
      return send(res, 405, { error: 'method not allowed' });
    }

    if (p === '/api/agent-workspaces' && ['GET', 'POST'].includes(req.method)) {
      if (toolToken) return send(res, 403, { error: 'user access required' });
      const body = req.method === 'POST' ? await readJson(req) : null;
      const source = agentSources.get(body ? body.provider : url.searchParams.get('provider'));
      if (!source?.workspaces) return send(res, 404, { error: 'Workspace source unavailable' });
      let workspaces;
      try { workspaces = await source.workspaces(); } catch (err) { return send(res, 503, { error: err.message }); }
      if (!body) return send(res, 200, { workspaces });
      const choice = workspaces.find((item) => item.id === body.workspaceId);
      if (!choice) return send(res, 404, { error: 'Workspace not found' });
      return send(res, 200, { session: createWorkspaceDraft(source, choice, projectFor(who, body.project), by) });
    }

    if (p === '/api/models' && req.method === 'GET') {
      if (!gateway.connected) return send(res, 503, { error: 'Agentbox gateway not connected' });
      try { return send(res, 200, await modelOptionsCached()); } catch (err) { return send(res, 502, { error: err.message }); }
    }

    if (p === '/api/sessions' && req.method === 'POST') {
      const body = await readMessage();
      const bad = checkFiles(body.files);
      if (bad) return send(res, bad.status, { error: bad.message });
      const place = { project: toolToken ? toolProject(body.project, auth.via === BOT_ACTOR).id : projectFor(who, body.project), by, label: typeof body.label === 'string' && body.label ? body.label : null };
      if (body.draft) return send(res, 200, { session: createDraft({ title: body.title || '', text: body.text || '', test: !!body.test, images: body.images || [], audio: body.audio || null, files: body.files || [], ...modelChoice(body), ...place }) });
      const id = await startSession({ ...body, ...place, author: auth.member, who });
      // A script that opens a session says how its pushes count (quiet, pushType, urgent; src/push-gate.mjs).
      const mark = pushMarkOf(body);
      if (mark) pushGate.markSession(id, mark);
      return send(res, 200, { session: cardById(id) });
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)$/)) && req.method === 'GET') {
      // A push sent before a workspace draft started still names the draft.
      const requested = decodeURIComponent(m[1]);
      const started = board.data.started[requested]?.id;
      const id = started && board.data.workspaces[started] ? started : requested;
      if (id !== requested && !sees(who, id)) return send(res, 404, { error: 'not found' });
      if (toolToken && itemChatOf(id)) return send(res, 404, { error: 'not found' }); // an item's own chat (ADR 0046)
      if (id.startsWith('draft:')) {
        const d = board.data.drafts[id];
        if (!d) return send(res, 404, { error: 'not found' });
        const attachments = [...d.images.map((i) => ({ kind: 'image', url: i.url })), ...(d.audio ? [{ kind: 'audio', url: d.audio.url }] : []), ...(d.files || []).map((f) => ({ kind: 'file', name: f.name }))];
        return send(res, 200, { session: draftCard(d), messages: [{ role: 'user', text: d.text, ts: d.createdAt, attachments }] });
      }
      const card = cardById(id);
      if (!card) return send(res, 404, { error: 'not found' });
      // A post of the system bot: its message is the thread until the user replies (ADR 0032).
      if (isBotPost(id)) return send(res, 200, { session: card, messages: botThreadMessages(id), hasMore: false });
      // Follow the session live on our gateway socket (history comes from state.db). A chat reading a
      // thread through the MCP tools does not count as the thread open in the UI.
      if (!toolToken) openFollow = id;
      follow(id);
      reconcileOutbox(id); // a message that just landed in the transcript must not show twice
      // Latest window + hasMore; ?around=<message id> (a search hit) widens it back to that message.
      const around = url.searchParams.get('around');
      if (around != null && !(Number.isInteger(Number(around)) && Number(around) > 0)) return send(res, 400, { error: 'around must be a message id' });
      const page = threadMessagesPage(id, { aroundId: around == null ? undefined : Number(around) });
      // A post of the system bot the user replied to: its message opens the thread.
      if (quick.get(id)?.author === BOT_ACTOR && !page.hasMore) page.messages.unshift(botThreadMessage(quick.get(id)));
      return send(res, 200, { session: card, ...page });
    }

    // Older messages, paged backwards from `before` (a message id already on the client). The newest
    // window comes from GET /api/sessions/:id above; this is only for scrolling further back.
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/messages$/)) && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      if (id.startsWith('draft:') || isBotPost(id)) return send(res, 200, { messages: [], hasMore: false });
      if (!cardById(id)) return send(res, 404, { error: 'not found' });
      const before = Number(url.searchParams.get('before'));
      if (!Number.isInteger(before) || before < 1) return send(res, 400, { error: 'before must be a message id' });
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit == null ? THREAD_PAGE_SIZE : Number(rawLimit);
      if (!Number.isInteger(limit)) return send(res, 400, { error: 'limit must be an integer' });
      return send(res, 200, threadMessagesPage(id, { beforeId: before, limit: Math.min(Math.max(limit, 1), 200) }));
    }

    // The menu behind "/" in this chat (src/slash-commands.mjs).
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/commands$/)) && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      if (!store.getSession(id)) return send(res, 404, { error: 'not found' });
      try { return send(res, 200, { commands: await loadSlashMenu(gateway, id, gateway.sessionProfile(id) || PROFILE) }); } catch (err) { return send(res, 502, { error: err.message }); }
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/messages$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const body = await readMessage();
      const bad = checkFiles(body.files);
      if (bad) return send(res, bad.status, { error: bad.message });
      // An item's own chat (ADR 0046) is written to by people only, from the item's detail.
      if (toolToken && itemChatOf(id)) return send(res, 403, { error: 'an item\'s chat is written to from its item, by people' });
      // A reply to a post of the system bot starts the thread (ADR 0032); people only.
      if (isBotPost(id)) {
        if (toolToken) return send(res, 403, { error: 'posts of the system bot are answered by people' });
        if (!quick.has(id)) return send(res, 404, { error: 'not found' });
        try { return send(res, 200, await replyToBotPost(id, { ...body, author: auth.member }, who)); } catch (err) { return send(res, err.status || 502, { error: err.message }); }
      }
      if (id.startsWith('draft:')) {
        if (!mayChange(who, id)) throw missingRight(); // sending starts it
        const d = board.data.drafts[id];
        if (!d) return send(res, 404, { error: 'draft not found' });
        if (body.text) d.text = [d.text, body.text].filter(Boolean).join('\n\n');
        for (const f of body.files || []) {
          const file = saveDocument(board.mediaDir, id, f);
          (d.files ||= []).push({ type: f.type, name: path.basename(file), rel: path.relative(board.mediaDir, file) });
        }
        const newId = await startDraft(id, { author: auth.member, who, added: !!body.text });
        return send(res, 200, { session: cardById(newId) });
      }
      let sent;
      // Push flags with the message: the session's push mark; without them it is the user's own session again.
      const mark = pushMarkOf(body);
      if (mark) pushGate.markSession(id, mark); else pushGate.clearSession(id);
      try {
        sent = await sendPrompt(id, { text: body.text, images: body.images, audio: body.audio, files: body.files, author: auth.member, who }, { typed: !toolToken });
      } catch (err) {
        // The message stays in the thread as failed, with "send again".
        return send(res, 502, { error: err.message, session: cardById(id), ...threadMessagesPage(id) });
      }
      // voice: { transcribed, ms, error? } – a failed transcription is sent as an audio file and reported here.
      // command: { name, output, attachmentsUnused?, unanswered? } – what a slash command answered. Hermes keeps it nowhere.
      return send(res, 200, { session: cardById(id), ...threadMessagesPage(id), voice: sent.voice, command: sent.command });
    }

    if ((m = p.match(/^\/api\/outbox\/([0-9a-f-]{36})(\/retry)?$/)) && (req.method === 'DELETE' || (m[2] && req.method === 'POST'))) {
      const e = outbox.get(m[1]);
      if (!e || !sees(who, e.sessionId)) return send(res, 404, { error: 'not found' });
      if (e.by !== who?.id && !mayChange(who, e.sessionId)) throw missingRight();
      // A command may have run without our knowing: whoever wants it again types it again.
      if (m[2] && isCommandEntry(e)) return send(res, 409, { error: 'a command is not sent again' });
      outbox.remove(e.id);
      if (m[2]) {
        // Images go again from the board's own copy (data/media); the text is what was sent before.
        const images = (e.attachments || []).filter((x) => x.kind === 'image').map((x) => {
          const file = board.mediaPath(...x.url.split('/').slice(-2).map(decodeURIComponent));
          return file && fs.existsSync(file) ? { name: path.basename(file), type: MEDIA[path.extname(file)] || 'image/png', data: fs.readFileSync(file).toString('base64') } : null;
        }).filter(Boolean);
        // It stays the message of whoever wrote it. One from before there were people carries its note in the text.
        const text = e.body ?? (images.length && e.text === t('seeAttachment') ? '' : e.text);
        try { await sendPrompt(e.sessionId, { text, images, who: people?.get(e.by) || null }); } catch (err) {
          return send(res, 502, { error: err.message, session: cardById(e.sessionId), ...threadMessagesPage(e.sessionId) });
        }
      }
      broadcast('reload', { id: e.sessionId, final: false });
      return send(res, 200, { session: cardById(e.sessionId), ...threadMessagesPage(e.sessionId) });
    }

    // ---- Snooze a board card (ADR 0026) or a Chat-tab entry (ADR 0027): PUT { until } (unix seconds), ----
    // DELETE ends it / clears "back". /api/quick/:id/snooze takes feed entries only; /api/sessions both.
    // Snoozing an archived entry or card restores it (it comes back at its time, not into the archive).
    if ((m = p.match(/^\/api\/(sessions|quick)\/([^/]+)\/snooze$/)) && (req.method === 'PUT' || req.method === 'DELETE')) {
      const id = decodeURIComponent(m[2]);
      const row = id.startsWith('draft:') ? null : isBotPost(id) ? (quick.has(id) ? { id, last_msg_id: 0 } : null) : store.getSession(id);
      if (id.startsWith('draft:') ? !board.data.drafts[id] : !row) return send(res, 404, { error: 'not found' });
      if (m[1] === 'quick' && !quick.has(id)) return send(res, 404, { error: 'not in the feed' });
      if (req.method === 'PUT') {
        let until;
        try { until = parseUntil((await readJson(req)).until); } catch (err) { return send(res, err.status || 400, { error: err.message }); }
        archives.unarchive(id);
        snoozes.snooze(id, until, { msgId: row?.last_msg_id ?? 0 });
      } else snoozes.clear(id);
      cardPeople.note(id, by, req.method === 'PUT' ? 'snoozed' : 'woken');
      const card = cardById(id);
      emitCard(card);
      return send(res, 200, { session: card, ...(card.quick ? { item: quickItem(card) } : {}) });
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/column$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const { column } = await readJson(req);
      if (!['auto', 'new', 'doing', 'waiting', 'done'].includes(column)) return send(res, 400, { error: 'bad column' });
      if (id.startsWith('draft:')) {
        if (column === 'doing') {
          need(who, 'cards.write');
          const newId = await startDraft(id, { author: auth.member, who });
          return send(res, 200, { session: cardById(newId), replaced: id });
        }
        if (column === 'done') {
          // Done on a draft deletes it: people only (the tools archive, they never delete).
          if (toolToken) return send(res, 403, { error: 'a draft moved to Done is deleted; not available to the MCP token' });
          const workspace = board.data.workspaces[id];
          if (workspace) {
            delete board.data.workspaces[id];
            agentSources.get(workspace.provider)?.linksChanged();
          }
          delete board.data.drafts[id];
          cardPeople.remove(id);
          snoozes.clear(id);
          board.save();
          broadcast('removed', { id });
          plugins.chatGone(id).catch(() => {});
          return send(res, 200, { session: null, removed: id });
        }
        return send(res, 200, { session: cardById(id) });
      }
      const row = store.getSession(id);
      if (!row) return send(res, 404, { error: 'not found' });
      if (quick.has(id)) return send(res, 409, { error: 'a Chat-tab session has no board column' });
      if (column === 'auto') delete board.data.overrides[id];
      else board.data.overrides[id] = { column, msgId: row.last_msg_id ?? 0, userMsgId: row.last_user_id ?? 0, at: Date.now(), by: actor };
      board.save();
      cardPeople.note(id, by, 'column', column);
      if (toolToken) console.log(`card ${id} -> ${column} by ${auth.via}`);
      const card = toCard(row);
      emitCard(card);
      return send(res, 200, { session: card });
    }

    // ---- who is in charge of a card, and what happened to it (ADR 0053) ----
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/assign$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const { person = null } = await readJson(req);
      const place = placeOf(id);
      if (!who || !place) return send(res, 404, { error: 'not found' });
      if (!mayAssign(who, place, person)) throw missingRight();
      if (person !== null) {
        const to = people.active(person);
        if (!to || !seesPlace(to, place)) return send(res, 400, { error: 'This person is not in the team or does not see the project of the card.' });
      }
      cardPeople.assign(id, person, by);
      const card = cardById(id);
      emitCard(card);
      pushInbox();
      return send(res, 200, { session: card, ...(card.quick ? { item: quickItem(card) } : {}) });
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/history$/)) && req.method === 'GET') return send(res, 200, { entries: cardPeople.history(decodeURIComponent(m[1])) });

    // ---- Agents: those of the sources (plugins, ADR 0033) and Hermes' own children; read-only ----
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/agents$/)) && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      await agentSources.ensure(rootOf(id));
      const sources = agentSources.infos();
      // An older client's path (a plugin's alias) also reads whether that source is connected.
      const legacy = req.aliasOf ? { connected: !!sources.find((x) => x.id === req.aliasOf)?.connected, source: sources.find((x) => x.id === req.aliasOf)?.via || null } : {};
      return send(res, 200, { agents: agentsFor(id), sources, ...legacy });
    }
    // Manual links (board.json attached / detached): an agent started outside any chat, or one linked wrongly.
    if (p === '/api/agents' && req.method === 'GET') {
      const sources = agentSources.infos();
      return send(res, 200, { agents: agentSources.attachable(), sources, ...(req.aliasOf ? { connected: !!sources.find((x) => x.id === req.aliasOf)?.connected } : {}) });
    }
    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/agents(?:\/([0-9a-f-]{36}))?$/)) && (req.method === 'POST' || (m[2] && req.method === 'DELETE'))) {
      const id = rootOf(decodeURIComponent(m[1]));
      if (!store.getSession(id)) return send(res, 404, { error: 'not found' });
      const agentId = req.method === 'POST' ? String((await readJson(req)).agentId || '').toLowerCase() : m[2];
      const src = agentSources.owner(agentId);
      if (!src) return send(res, 400, { error: 'agentId must be the full id of an agent of a source' });
      // Attached, it can be read in this chat: only one the person may change where it is now.
      if (who && req.method === 'POST' && !RULES.change(who, placeOfAgent(agentId) ?? null)) return send(res, 404, { error: 'not found' });
      const attached = (board.data.attached[id] ||= {});
      const detached = (board.data.detached[id] ||= {});
      if (req.method === 'POST') { attached[agentId] = { at: Date.now() }; delete detached[agentId]; src.attach?.(id, agentId); }
      else { delete attached[agentId]; detached[agentId] = { at: Date.now() }; }
      if (!Object.keys(attached).length) delete board.data.attached[id];
      if (!Object.keys(detached).length) delete board.data.detached[id];
      board.save();
      src.linksChanged?.();
      console.log(`agent ${agentId} ${req.method === 'POST' ? 'attached to' : 'detached from'} ${id} by ${actor}`);
      const card = cardById(id);
      if (card) { observeCard(card); emitCard(card); }
      return send(res, 200, { session: card, agents: agentsFor(id) });
    }
    if ((m = p.match(/^\/api\/agents\/(hermes(?::|%3A)[^/]+)\/timeline$/i)) && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      const limit = Math.min(Number(url.searchParams.get('limit') || 150), 400);
      const parent = hermesAgents.index.get(id)?.parent;
      // The MCP token reads only agents a chat of this board started (ADR 0031: no other profile's sessions by id).
      if (toolToken && !parent) return send(res, 404, { error: 'not an agent of a chat on this board' });
      const agent = parent ? hermesAgents.agentsFor(parent).find((a) => a.id === id) : null;
      const t = hermesAgents.timeline(id, limit);
      if (!t) return send(res, 404, { error: 'not found' });
      return send(res, 200, { agent: agent || { id, provider: 'hermes', known: false, title: null, state: 'unknown', status: 'unknown' }, ...t });
    }
    if ((m = p.match(/^\/api\/agents\/([^/]+)\/timeline$/)) && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      const src = agentSources.owner(id);
      if (!src?.timeline) return send(res, 404, { error: 'not found' });
      const limit = Math.min(Number(url.searchParams.get('limit') || 150), 400);
      return send(res, 200, await src.timeline(id, limit));
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/respond$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const body = await readJson(req);
      const { promptId, choice } = body;
      const answer = who ? ownWords(body.answer) : body.answer;
      const answers = who && Array.isArray(body.answers) ? body.answers.map(ownWords) : body.answers;
      const lv = getLive(id);
      const pr = lv.prompts.get(promptId);
      if (!pr) return send(res, 409, { error: t('promptGone') });
      const generation = pr.execution_generation ?? lv.generation;
      let result;
      if (pr.kind === 'approval') {
        if (!(pr.choices || []).includes(choice)) return send(res, 400, { error: t('invalidChoice', { choice }) });
        // The turn can go on (and end) before Hermes' answer is here: what was chosen is known from now on.
        pr.answered = choice === 'deny' ? 'denied' : 'allowed';
        try { result = await gateway.respondApproval(id, { generation, promptId, choice }); } catch (err) {
          delete pr.answered;
          if (!lv.prompts.has(promptId)) settledElsewhere(promptId); // settled meanwhile; whether by this answer is not known
          throw err;
        }
        // A helper's request that ran out just before: Hermes says so without an error, and nothing was executed.
        if (result?.status === 'already_resolved' && consults.owns(id)) {
          delete pr.answered;
          lv.prompts.delete(promptId);
          consults.tooLate(id, promptId);
          pushInbox();
          return send(res, 409, { error: t('promptGone') });
        }
      } else {
        // Multi-select answers go over the wire as a JSON array string, like the desktop app sends them.
        const text = Array.isArray(answers) ? JSON.stringify(answers) : String(answer ?? '');
        result = await gateway.respondClarify(id, { generation, promptId, answer: text });
      }
      lv.prompts.delete(promptId);
      consults.settled(id, promptId, choice === 'deny' ? 'denied' : 'allowed');
      lv.running = true;
      lv.activity = pr.kind === 'approval' ? (choice === 'deny' ? t('denied') : t('approved')) : t('answered');
      lv.at = Date.now();
      recordRequest(id, pr); // in case it was never recorded (e.g. answered right after a restart)
      if (pr.kind === 'approval') cardPeople.note(id, by, choice === 'deny' ? 'denied' : 'approved', choice === 'deny' ? null : choice);
      else cardPeople.note(id, by, 'answered');
      inbox.resolve(`req:${promptId}`, { by: 'ui', device: actor, ...(who ? { person: who.id } : {}), ...(pr.kind === 'approval' ? { choice } : { answer: clip(Array.isArray(answers) ? answers.join(', ') : answer ?? '', 200) }) });
      console.log(`hermes ${pr.kind} ${promptId} in ${id}: ${pr.kind === 'approval' ? choice : 'answered'} by ${actor}`);
      pushCard(id, true);
      pushInbox();
      return send(res, 200, { ok: true, result, session: cardById(id) });
    }

    if ((m = p.match(/^\/api\/sessions\/([^/]+)\/interrupt$/)) && req.method === 'POST') {
      const id = decodeURIComponent(m[1]);
      const lv = getLive(id);
      await gateway.interrupt(id, lv.generation);
      cardPeople.note(id, by, 'stopped');
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'not found' });
  } catch (err) {
    if (err.code === MISSING_RIGHT) return send(res, err.status, { error: err.message, code: err.code });
    console.error(req.method, p, err);
    // The apps sign people out on a 403; "built in, cannot be changed" is not that.
    return send(res, people && err.status === 403 ? 409 : err.status || 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  const where = `http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}${cfg.basePath}`;
  const authInfo = cfg.auth === 'proxy' ? 'auth: proxy (X-Agentbox-User + X-Agentbox-Proxy-Secret)' : `token: AGENTBOX_UI_TOKEN in ${cfg.envFile}`;
  console.log(`Agentbox API on ${where}/api${cfg.ui ? ` · UI on ${where}/` : ' (headless)'} · ${authInfo}`);
  gateway.connect();
  syncIrohAccess();
  remote.start();
  hermesAgents.scan();
  artifacts.start();
  // Snoozes that fell due while the backend was down end now; then one timer for the next (ADR 0026).
  snoozes.start();
  if (boxes) { boxes.start(); readBoxes(); }
  if (library) { library.on('change', (d) => broadcast('library', d)); library.start(); }
  plugins.startAll().catch((err) => console.error('plugins', err));
  // Labels (ADR 0038): links of cards that are gone, and the delegation backend for bot labels.
  if (fs.existsSync(store.path)) labels.prune((id) => (id.startsWith('draft:') ? !!board.data.drafts[id] : !!store.getSession(id)));
  labelsChanged();
});
// ---------- the built-in MCP server in Hermes (ADR 0031) ----------
// mcp_servers.agentbox-ui in every Hermes profile's config.yaml, always: put back on start and on every library
// scan (and on its own timer when the library is off) when it is missing, switched off or changed. The MCP
// process of a profile finds the backend serving it through <home>/agentbox-ui-mcp.json, written here for
// this backend's own profile only (ADR 0020: one profile per backend). After a write Hermes is asked to load
// it (reload.mcp); when Hermes wants the user to confirm reloads, the log says how and the next gateway start loads it.
const MCP_BIN = fileURLToPath(new URL('./bin/agentbox-ui.mjs', import.meta.url));
const mcpUrl = () => `http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}${cfg.basePath}`;
let mcpReloadDue = false;
function ensureMcp() {
  try {
    writeDiscovery(HERMES_HOME, { url: mcpUrl(), tokenFile: MCP_TOKEN_PATH, profile: PROFILE, pid: process.pid });
    // The system bot's profile (ADR 0032): its board tools reach this board, with the bot's token.
    if (fs.existsSync(botProfile.home)) writeDiscovery(botProfile.home, { url: mcpUrl(), tokenFile: BOT_TOKEN_PATH, profile: PROFILE, bot: botProfile.name, pid: process.pid });
    const results = ensureEntries({ homes: hermesHomes(hermesRoot(HERMES_HOME)), entryFor: (home) => selfEntry({ bin: MCP_BIN, home }) });
    for (const r of results) {
      if (r.status === 'unchanged') continue;
      console.log(`mcp: ${r.status} mcp_servers.${MCP_NAME} in ${r.file}${r.error ? ` (${r.error})` : ''}`);
      if (r.status !== 'error') mcpReloadDue = true;
    }
  } catch (err) { console.error('mcp: could not set up the built-in MCP server:', err.message); }
  reloadMcp();
}
let mcpReloading = false;
async function reloadMcp() {
  if (!mcpReloadDue || mcpReloading || !gateway.connected) return;
  mcpReloadDue = false;
  mcpReloading = true;
  try {
    const r = await gateway.call('reload.mcp', {}, 180000);
    if (r?.status === 'confirm_required') {
      console.log('mcp: the gateway asks before reloading MCP servers; the board tools come with /reload-mcp or the next gateway start');
    } else console.log(`mcp: the gateway reloaded its MCP servers (${r?.status || 'ok'})`);
  } catch (err) {
    console.warn(`mcp: reload.mcp failed (${err.message}); the board tools come with the next gateway start or /reload-mcp`);
  } finally { mcpReloading = false; }
}
const { version: AGENTBOX_VERSION } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
gateway.on('status', (up) => { if (up) reloadMcp(); });
ensureMcp();
// The library's scan does it too (every AGENTBOX_UI_LIBRARY_INTERVAL seconds); without the library, this timer.
if (!library) setInterval(ensureMcp, cfg.library.intervalS * 1000).unref();

// Daily release check (ADR 0039): one inbox entry per newer release, for a git checkout only (`agentbox-ui update`
// updates nothing else; an agentbox, a tarball or the desktop app's backend is updated by its installer).
if (cfg.update.check && cfg.auth !== 'proxy' && isGitCheckout(ROOT)) {
  startUpdateCheck({
    current: installedVersion(PKG), repo: cfg.update.repo, prerelease: cfg.update.prerelease,
    onNewer: ({ current, latest }) => {
      inbox.add({
        ...parseNotify({ title: t('updateTitle', { version: latest.version }), group: 'Agentbox', url: latest.url, text: t('updateText', { current, tag: latest.tag, root: ROOT, url: latest.url }) }),
        id: `update:${latest.tag}`,
      });
    },
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { remote.stop(); process.exit(0); });
