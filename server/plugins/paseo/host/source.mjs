// The Paseo agent source (ADR 0033): which Paseo agents belong to which Hermes chat, their views, timelines and
// permissions, Paseo's inbox events and pushes, its usage limits and account pool, and the follow-up turns the
// hermes-paseo-bridge announces. Registered with the host (server/src/agent-sources.mjs) while the plugin is on.
//
// Links between chats and agents are derived from Hermes' own transcript:
//   rel: created (session started the agent) > steers (sent it messages / answered permissions / archived it)
//        > watches (only read it: get_agent, read_timeline, wait_for_agent).
// Through paseo-mcp or through the terminal (paseo CLI, scripts that create an agent; cli.mjs). Beyond the
// transcript (links.mjs): agent labels naming a session, successors inheriting their predecessor's chats,
// agents attached by hand on a card (board.json `attached` / `detached`, kept by the host).

import fs from 'node:fs';
import path from 'node:path';
import { Paseo } from './paseo.mjs';
import { Accounts } from './accounts.mjs';
import { WakeState, wakePending } from './wake-state.mjs';
import { PASEO_ACTIONS, callsOf, paseoItem, paseoTool } from './calls.mjs';
import { linkRel, mergeLink, outputIds, paseoTerminal, REL_RANK } from './cli.mjs';
import { extraLinks, mergeCardLinks } from './links.mjs';
import { isBusyState, sortAgents } from '../../../src/agent-column.mjs';
import { connectionText } from '../check-text.mjs';
import { isLimitText, limitSentence } from '../../../src/agent-limit.mjs';

const UUID = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/;
const FULL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIMIT_RE = /limit|quota|rate.?limit|usage|credit|overloaded|429/i;
// Transcript rows that tie a chat to Paseo agents (the host's store finds them, store.toolRefs).
export const REFS = {
  results: ['mcp__paseo__paseo_create_agent'],
  calls: ['%mcp__paseo__paseo_%'],
  terminal: ['%paseo%', '%agents.create%', '%create_agent%'],
};

const TEXT = {
  en: {
    permission: 'Paseo agent needs a permission', private: 'May I use {connection} from your Claude account? ({tool})', done: 'Paseo agent finished', error: 'Paseo agent failed', limit: 'Paseo agent hit a usage limit',
    gone: 'This request is no longer open.', noRespond: 'Answering Paseo permissions is off (needs paseo-mcp; setting "Answer permissions from the inbox").',
  },
  de: {
    permission: 'Paseo-Agent braucht eine Freigabe', private: 'Darf ich {connection} aus deinem Claude Konto benutzen? ({tool})', done: 'Paseo-Agent fertig', error: 'Paseo-Agent mit Fehler', limit: 'Paseo-Agent hat ein Limit erreicht',
    gone: 'Diese Anfrage ist nicht mehr offen.', noRespond: 'Paseo-Freigaben zu beantworten ist aus (braucht paseo-mcp; Einstellung „Answer permissions from the inbox“).',
  },
};

const truncate = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');
const START_MS = 60_000;
/** How long Ace has to answer an agent's question before the owner is told. */
const ACE_ANSWERS_MS = 60_000;
/** A tool of a private claude.ai connection: only the owner may allow it, Ace cannot. */
const PRIVATE_TOOL = /^mcp__claude_ai_(.+?)__(.+)$/;
const AGENT_CONTINUE = 'Your usage limit is over. Continue where you left off.';

export class PaseoSource {
  /**
   * @param {object} api  the host's extension points (server.mjs hostApi)
   * @param {ReturnType<import('./settings.mjs').paseoSettings>} conf
   */
  constructor(api, conf) {
    this.id = 'paseo';
    this.label = 'Paseo';
    this.api = api;
    this.conf = conf;
    this.paseo = new Paseo({ url: conf.url, opsLoopFile: conf.opsLoopFile, source: conf.source, mcp: conf.mcp, respond: conf.respond });
    this.paseo.createWorkspaceCard = api.board?.createWorkspaceDraft;
    this.accounts = new Accounts({ command: conf.accountsCmd, paseoHome: conf.paseoHome });
    this.sessionAgents = new Map(); // sessionId -> Map<agentRef, link from mergeLink()>
    this.agentSessions = new Map(); // agentRef -> Set<sessionId>
    this.pendingCreates = new Map(); // tool_call_id -> { sessionId, named, sure, ts }
    this.scanned = 0;
    this.links = { bySession: new Map(), predecessors: new Map(), missing: new Set() };
    this.linksDirty = true;
    this.agentRoots = new Map(); // agentId -> Set<root session id>
    this.labelSig = new Map(); // agentId -> labels as last seen
    this.agentPrev = new Map(); // agentId -> { state, perms }
    this.timelineLimits = new Map(); // agentId -> { sig, text|null }
    this.timers = new Set();
    // Follow-up turns the hermes-paseo-bridge announces (wake-state.json), ADR 0019.
    this.wakeState = new WakeState({ hermesHome: api.hermesHome });
    this.wakeByRoot = new Map();
    this.wakeSig = '';
    this.wakeReadAt = 0;
    this.wakeWatchers = new Map();
    this.downSince = Date.now(); // since when there is no connection, null while there is one
    this.limits = {
      limitTextOf: (a) => this.limitTextOf(a),
      pool: () => this.accounts.pool(),
      poolAt: () => this.accounts.listAt,
      decorate: (a) => ({ ...a, account: a.account || this.accounts.accountOf(a.id), poolAccount: this.accounts.accountOf(a.id) }),
      canContinue: () => this.paseo.canSend,
      continueAgent: (id, text = AGENT_CONTINUE) => this.paseo.continueAgent(id, text),
      // A Paseo agent when paseo-mcp is not available: Hermes continues it (a marked notice turn).
      hermesText: (block) => `Paseo agent "${block.agentTitle}" (${block.agentId}) stopped on a usage limit; its account is free again. Continue it with paseo_send_message (agent_id ${block.agentId}).`,
    };
  }

  text(key) { return (TEXT[this.api.lang()] || TEXT.en)[key]; }

  // ---------- lifecycle ----------
  start() {
    const { paseo, api } = this;
    paseo.on('agent', (id) => this.onAgent(id));
    paseo.on('status', (ok) => {
      api.log.info(`paseo ${ok ? `connected (${paseo.sourceLabel})` : 'disconnected'}`);
      this.linksDirty = true;
      api.cards.changed(this.sessions());
      api.sourcesChanged();
      this.report();
    });
    paseo.on('log', (m) => api.log.info(m));
    this.accounts.on('change', () => api.limitsChanged());
    this.refreshWake();
    this.watchWake();
    this.every(2000, () => { this.freshWake(true); this.watchWake(); });
    this.every(5000, () => { if (!paseo.connected) this.report(); });
    this.scan();
    this.report();
    paseo.connect().catch((err) => api.log.warn(`paseo connect: ${err.message}`)).finally(() => this.report());
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
    this.timers.clear();
    for (const w of this.wakeWatchers.values()) { try { w.close(); } catch { /* gone */ } }
    this.wakeWatchers.clear();
    this.accounts.removeAllListeners();
    this.paseo.removeAllListeners();
    return this.paseo.close();
  }

  after(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms); t.unref?.(); this.timers.add(t); }
  every(ms, fn) { const t = setInterval(fn, ms); t.unref?.(); this.timers.add(t); }

  /** Not connected for less than a minute: Paseo is starting (or restarting), nothing is wrong yet. */
  get starting() { return !this.paseo.connected && Date.now() - this.downSince < START_MS; }

  /** Why there is no connection, for "Details". */
  why() {
    const { lastError, lastMcpError } = this.paseo;
    return [lastError, lastMcpError && `paseo-mcp: ${lastMcpError}`].filter(Boolean).join('; ') || `daemon ${this.conf.url}`;
  }

  /** The plugin's status line in Settings. */
  report() {
    const { paseo, api } = this;
    if (paseo.connected) {
      this.downSince = null;
      const transcripts = paseo.mode === 'mcp' && !paseo.daemonOk ? ` · daemon not reachable${paseo.lastError ? ` (${paseo.lastError})` : ''}: transcripts through paseo-mcp` : '';
      api.status('ok', connectionText(api.lang(), 'ok'), `${paseo.sourceLabel}${transcripts}`);
      return;
    }
    this.downSince ??= Date.now();
    const state = this.starting ? 'pending' : 'error';
    api.status(this.starting ? 'starting' : 'error', connectionText(api.lang(), state), this.why());
  }

  status() { return { connected: this.paseo.connected, starting: this.starting, canRespond: this.paseo.canRespond, via: this.paseo.sourceLabel, mode: this.paseo.mode, workspaces: this.paseo.daemonOk }; }

  // ---------- links from the transcript ----------
  linkAgent(sessionId, ref, rel, at, opts) {
    sessionId = this.api.rootOf(sessionId);
    if (!ref) return;
    const m = this.sessionAgents.get(sessionId) || new Map();
    m.set(ref, mergeLink(m.get(ref), rel, at, opts));
    this.sessionAgents.set(sessionId, m);
    if (!this.agentSessions.has(ref)) this.agentSessions.set(ref, new Set());
    this.agentSessions.get(ref).add(sessionId);
  }

  /** New transcript rows since the last call: the chats whose agents changed. */
  scan() {
    const { api } = this;
    const touched = new Set();
    // In pages: the first scan after a start reads the whole history.
    let rows;
    do {
    rows = api.store.toolRefs(this.scanned, REFS);
    for (const r of rows) {
      this.scanned = Math.max(this.scanned, r.id);
      if (r.role === 'tool') {
        const m = String(r.content || '').match(/"id"\s*:\s*"([0-9a-f-]{36})"/) || String(r.content || '').match(UUID);
        if (m) { this.linkAgent(r.session_id, m[1], 'created', r.timestamp); touched.add(api.rootOf(r.session_id)); }
        continue;
      }
      // Direct calls and calls through Hermes' tool_call wrapper alike.
      for (const [callId, list] of callsOf(r.tool_calls)) for (const { name, args } of list) {
        if (name === 'terminal') {
          // CLI refs count only when the daemon knows them (strict); an id in the output only when that
          // agent was created during the call (window, checked in paseoFor).
          const cli = paseoTerminal(args.command);
          for (const { ref, rel } of cli.refs) { this.linkAgent(r.session_id, ref, rel, r.timestamp, { strict: true }); touched.add(api.rootOf(r.session_id)); }
          if (cli.creates) this.pendingCreates.set(callId, { sessionId: r.session_id, named: cli.named, sure: cli.sure, ts: r.timestamp });
          continue;
        }
        if (!paseoTool(name)) continue;
        const ref = String(args.agent_id || '').trim();
        if (!ref) continue;
        const rel = /send_message|respond_permission|archive_agent/.test(name) ? 'steers' : 'watches';
        this.linkAgent(r.session_id, ref, rel, r.timestamp);
        touched.add(api.rootOf(r.session_id));
      }
    }
    } while (rows.length >= 5000);
    const now = Date.now() / 1000;
    for (const [callId, p] of this.pendingCreates) {
      const res = api.store.toolResult(p.sessionId, callId);
      if (!res) { if (now - p.ts > 6 * 3600) this.pendingCreates.delete(callId); continue; }
      this.pendingCreates.delete(callId);
      const ids = outputIds(res.content, p.named);
      for (const id of ids) {
        this.linkAgent(p.sessionId, id, 'created', p.ts, { strict: true, window: [p.ts - 10, res.timestamp + 10], single: p.sure && ids.length === 1 });
        touched.add(api.rootOf(p.sessionId));
      }
    }
    if (touched.size) this.linksDirty = true;
    return touched;
  }

  /** Transcript links of one agent (for what a successor inherits). */
  directLinks(agentId) {
    const out = [];
    const createdAt = this.paseo.view(agentId).createdAt;
    for (const [sid, refs] of this.sessionAgents) for (const [ref, link] of refs) {
      if (ref !== agentId && !(ref.length >= 6 && agentId.startsWith(ref))) continue;
      const rel = linkRel(link, createdAt);
      if (rel) out.push({ sessionId: sid, rel });
    }
    return out;
  }

  extraIndex() {
    if (!this.linksDirty) return this.links;
    this.linksDirty = false;
    const knownIds = new Set();
    for (const refs of this.sessionAgents.values()) for (const ref of refs.keys()) if (FULL_ID.test(ref)) knownIds.add(ref);
    this.links = extraLinks({ agents: this.paseo.agents, direct: (id) => this.directLinks(id), workspaces: this.api.board.workspaces?.(), manual: this.api.board.attached(), isSession: this.api.knownSession, rootOf: this.api.rootOf, knownIds });
    this.agentRoots.clear();
    for (const [sid, m] of this.links.bySession) for (const aid of m.keys()) {
      if (!this.agentRoots.has(aid)) this.agentRoots.set(aid, new Set());
      this.agentRoots.get(aid).add(sid);
    }
    // Archived predecessors are not in the live list: load them, their 'agent' event rebuilds the chain.
    for (const id of this.links.missing) this.paseo.ensure(id);
    return this.links;
  }

  view(id) { return this.paseo.view(id); }

  /** The agents of a chat. Agent refs may be short prefixes (like `paseo ls` prints); resolved against the daemon. */
  agentsFor(sessionId) {
    const { paseo } = this;
    const refs = this.sessionAgents.get(sessionId) || new Map();
    const extra = this.extraIndex().bySession.get(sessionId);
    if (!refs.size && !extra) return [];
    const transcript = new Map();
    for (const [ref, link] of refs) {
      const id = paseo.resolve(ref) || (!link.strict && UUID.test(ref) ? ref : null);
      if (!id) continue;
      if (!paseo.agents.has(id)) paseo.ensure(id); // archived ones load lazily and push a card update
      const rel = linkRel(link, paseo.view(id).createdAt);
      if (!rel) continue;
      const prev = transcript.get(id);
      if (!prev || REL_RANK[rel] > REL_RANK[prev.rel]) transcript.set(id, { rel, linkedAt: link.at });
    }
    const list = [];
    for (const [id, l] of mergeCardLinks(transcript, extra, this.api.board.detached(sessionId))) {
      if (!paseo.agents.has(id)) paseo.ensure(id);
      const pred = this.links.predecessors.get(id) || null;
      list.push({ ...paseo.view(id), ...l, ...(pred ? { successorOf: pred, predecessorTitle: paseo.view(pred).title || pred.slice(0, 8) } : {}) });
    }
    return sortAgents(list);
  }

  async ensure(sessionId) {
    await Promise.all(this.agentsFor(sessionId).filter((a) => !a.known).map((a) => this.paseo.ensure(a.id)));
  }

  sessionsOfAgent(id) {
    const sessions = new Set([...(this.agentSessions.get(id) || [])]);
    for (const [ref, set] of this.agentSessions) if (ref !== id && id.startsWith(ref)) set.forEach((s) => sessions.add(s));
    this.extraIndex();
    this.agentRoots.get(id)?.forEach((s) => sessions.add(s));
    return sessions;
  }

  /** Every chat this source links agents to. */
  sessions() { return new Set([...this.sessionAgents.keys(), ...this.extraIndex().bySession.keys()]); }

  /** The chat an agent belongs to: the one that started it, else one that steers it, else any. */
  chatOfAgent(agentId) {
    let best = null;
    let workspaceCard = null;
    const detached = (sid) => !!this.api.board.detached(sid)?.[agentId];
    for (const sid of this.sessionsOfAgent(agentId)) {
      for (const [ref, link] of this.sessionAgents.get(sid) || []) {
        if (ref !== agentId && !agentId.startsWith(ref)) continue;
        const rel = linkRel(link, this.paseo.view(agentId).createdAt);
        if (rel && !detached(sid) && (!best || REL_RANK[rel] > REL_RANK[best.rel])) best = { sid, rel };
      }
    }
    for (const sid of this.agentRoots.get(agentId) || []) {
      const l = this.links.bySession.get(sid)?.get(agentId);
      // A workspace observes the agent without taking its owner's inbox and push notifications.
      if (l?.via === 'workspace') {
        if (!detached(sid)) workspaceCard ??= sid;
        continue;
      }
      if (l && !detached(sid) && (!best || REL_RANK[l.rel] > REL_RANK[best.rel] || l.via === 'manual')) best = { sid, rel: l.rel };
    }
    return best?.sid || workspaceCard;
  }

  onAgent(id) {
    const { paseo, api } = this;
    // New agents and changed labels can add or move links: rebuild, and update the cards before and after.
    const before = new Set(this.agentRoots.get(id) || []);
    const agent = paseo.agents.get(id);
    const sig = JSON.stringify([agent?.labels, agent?.workspaceId]);
    if (this.labelSig.get(id) !== sig) { this.labelSig.set(id, sig); this.linksDirty = true; }
    api.cards.changed(new Set([...before, ...this.sessionsOfAgent(id)]));
    this.observeAgent(id);
    // A finished agent's wake entry may land a moment after its update: look again shortly.
    if (!isBusyState(paseo.view(id).state)) { const t = setTimeout(() => this.freshWake(true), 400); t.unref?.(); }
  }

  // ---------- manual links ----------
  owns(agentId) { return FULL_ID.test(String(agentId || '')); }
  attach(_sessionId, agentId) { this.paseo.ensure(agentId); this.linksDirty = true; }
  linksChanged() { this.linksDirty = true; }
  async workspaces() {
    const { client, daemonOk } = this.paseo;
    if (!daemonOk) throw new Error('Workspace listing requires a connection to the Paseo daemon');
    const choices = [];
    let cursor;
    do {
      const { entries, pageInfo } = await client.workspaces.list({ page: { limit: 200, cursor } });
      for (const { id, name, projectDisplayName } of entries) {
        choices.push({ id, title: name, project: projectDisplayName });
      }
      cursor = pageInfo.nextCursor;
    } while (cursor);
    return choices;
  }

  attachable() {
    return [...this.paseo.agents.keys()].map((id) => this.paseo.view(id)).filter((a) => a.known && !a.archived)
      .sort((a, b) => Number(isBusyState(b.state)) - Number(isBusyState(a.state)) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .map(({ id, title, state, status, account, kind, cwd, updatedAt, createdAt }) => ({ id, title, state, status, account, kind, cwd, updatedAt, createdAt }));
  }

  // ---------- timelines, thread items ----------
  async timeline(agentId, limit) {
    await this.paseo.ensure(agentId);
    return this.paseo.timeline(agentId, limit);
  }

  threadTool(toolName) { return !!PASEO_ACTIONS[paseoTool(toolName)]; }

  /** Paseo agent started / messaged / archived here: an inline item with live state (calls.mjs). */
  threadItem(row, calls, seen) {
    const item = paseoItem(row, calls, seen);
    if (!item) return null;
    const agentId = this.paseo.resolve(item.ref) || (UUID.test(item.ref) && item.ref.length === 36 ? item.ref : null);
    if (agentId && !this.paseo.agents.has(agentId)) this.paseo.ensure(agentId);
    return { ...item, agentId };
  }

  imageRoots() { return [this.conf.paseoHome]; }
  imageTempPrefixes() { return ['paseo-attachments-']; }

  // ---------- quiet labels: agents started by an automation stay out of the inbox and push ----------
  /**
   * Whether `id`'s agent-done/failed/limit event should skip the inbox and push. `conf.quietLabels`
   * (default empty: nothing is quieted) is a list of `{ labels, unbridged }` filters; a filter matches when
   * every one of its `labels` equals the agent's own raw labels (not the derived card fields) and, if
   * `unbridged` is set, the agent has no chat it is linked to (`sid` falsy). Open permissions are unaffected
   * (that read never checked the label config, so quiet agents still surface a free-standing permission).
   */
  isQuiet(id, sid) {
    const labels = this.paseo.agents.get(id)?.labels || {};
    return (this.conf.quietLabels || []).some((f) => {
      const match = (f && f.labels) || {};
      const keys = Object.keys(match);
      if (!keys.length) return false;
      if (!keys.every((k) => String(labels[k] ?? '') === String(match[k]))) return false;
      return !(f.unbridged && sid);
    });
  }

  // ---------- inbox: open permissions, events ----------
  openItems() {
    const { paseo, api } = this;
    const out = [];
    if (!paseo.connected) return out;
    for (const [id, a] of paseo.agents) {
      if (a.archivedAt || !(a.pendingPermissions || []).length) continue;
      const v = paseo.view(id);
      const sid = this.chatOfAgent(id);
      for (const perm of v.pendingPermissions) {
        if (!perm.id) continue;
        const seen = api.inbox.get(`perm:${perm.id}`);
        out.push({
          key: `perm:${perm.id}`, sessionId: sid, title: sid ? api.sessionTitle(sid) : null, ...(api.isQuick(sid) ? { quick: true } : {}),
          at: seen?.at || Date.parse(a.updatedAt || '') / 1000 || Date.now() / 1000,
          agent: { id, title: v.title, account: v.account, cwd: v.cwd, deepLink: v.deepLink, deepLinkLabel: v.deepLinkLabel },
          permission: perm,
          canRespond: paseo.canRespond,
        });
      }
    }
    return out;
  }

  /** What an agent asks, for a notification. */
  question(p) {
    const [, connection, tool] = PRIVATE_TOOL.exec(p.name || '') || [];
    if (connection) return this.text('private').replace('{connection}', connection.replaceAll('_', ' ')).replace('{tool}', tool);
    return truncate([p.title || p.name, p.description || p.command].filter(Boolean).join(': '), 160) || this.text('permission');
  }

  /** Paseo agents: permission requested/resolved, turn finished, failed or hit a usage limit. */
  observeAgent(id) {
    const { paseo, api } = this;
    const v = paseo.view(id);
    if (!v.known) return;
    const prev = this.agentPrev.get(id);
    const perms = new Set((v.pendingPermissions || []).map((p) => p.id).filter(Boolean));
    this.agentPrev.set(id, { state: v.state, perms });
    const sid = this.chatOfAgent(id);
    const title = v.title || id.slice(0, 8);
    const base = { agentId: id, agentTitle: title, sessionId: sid, title: sid ? api.sessionTitle(sid) : title, ...(api.isQuick(sid) ? { quick: true } : {}) };
    const url = sid ? `#/inbox/${encodeURIComponent(sid)}` : '#/inbox';
    let changed = false;
    if (perms.size && v.pendingPermissions.some((p) => p.id && !p.description && !p.command)) {
      paseo.permissionDetails(id).then((ok) => {
        if (!ok) return;
        for (const p of paseo.view(id).pendingPermissions || []) {
          const item = p.id && api.inbox.get(`perm:${p.id}`);
          const text = truncate([p.title || p.name, p.description, p.command].filter(Boolean).join(' · '), 400);
          if (item && item.text !== text) api.inbox.update(item.id, { text });
        }
        api.inbox.changed();
      });
    }
    for (const p of v.pendingPermissions || []) {
      if (!p.id || prev?.perms.has(p.id)) continue;
      changed = true;
      const item = api.inbox.add({ ...base, id: `perm:${p.id}`, kind: 'permission', text: truncate([p.title || p.name, p.description, p.command].filter(Boolean).join(' · '), 400) });
      if (!item) continue;
      const tell = () => {
        const open = (paseo.view(id).pendingPermissions || []).find((x) => x.id === p.id);
        if (open) api.notify({ category: 'approval', title, body: this.question(open), tag: `perm:${p.id}`, url, ttl: 3600, about: item });
      };
      if (PRIVATE_TOOL.test(p.name || '')) tell();
      else this.after(ACE_ANSWERS_MS, tell);
    }
    for (const rid of prev?.perms || []) {
      if (perms.has(rid)) continue;
      changed = true;
      const t = setTimeout(() => { api.inbox.resolve(`perm:${rid}`, { by: 'elsewhere' }); api.inbox.changed(); }, 1500);
      t.unref?.();
    }
    // Done only once nothing runs any more: a turn that ends with background tasks is not the end yet.
    if (prev && isBusyState(prev.state) && !isBusyState(v.state) && !v.archived) {
      const limit = v.state === 'error' && LIMIT_RE.test(v.lastError || '');
      const kind = v.state === 'error' ? (limit ? 'limit' : 'error') : (v.state === 'finished' || v.state === 'idle') ? 'done' : null;
      if (kind && !this.isQuiet(id, sid)) {
        const item = api.inbox.add({ ...base, id: `agent-${kind}:${id}:${v.updatedAt || Date.now()}`, kind: `agent-${kind}`, text: truncate(v.lastError || v.goal || '', 300) });
        if (item) api.notify({ category: kind === 'done' ? 'done' : 'error', title, body: this.text(kind), tag: `agent:${id}`, url, ttl: 86400, about: item });
      }
    }
    if (changed) api.inbox.changed();
  }

  async respondPermission(agentId, requestId, decision, message, actor) {
    const { paseo, api } = this;
    const a = paseo.agents.get(agentId);
    if (!a || !(a.pendingPermissions || []).some((x) => x.id === requestId)) throw Object.assign(new Error(this.text('gone')), { status: 409 });
    if (!paseo.canRespond) throw Object.assign(new Error(this.text('noRespond')), { status: 409 });
    if (!api.inbox.has(`perm:${requestId}`)) this.observeAgent(agentId);
    api.log.info(`paseo permission ${requestId} of agent ${agentId}: ${decision} by ${actor}`);
    const result = await paseo.respondPermission(agentId, requestId, decision, decision === 'deny' ? String(message || '').slice(0, 500) || undefined : undefined);
    api.inbox.resolve(`perm:${requestId}`, { by: 'ui', decision, device: actor });
    api.inbox.changed();
    return result;
  }

  // ---------- usage limits ----------
  /** Settings → Usage: the Claude accounts of the pool with their plan and usage windows (accounts.mjs). */
  subscriptions() { return this.accounts.subscriptions(); }

  /**
   * Limit text from the end of an agent's timeline, for agents whose lastError does not say it: only the
   * sentence naming the limit is kept (nothing else of the transcript).
   */
  limitTextOf(a) {
    if ((a.state !== 'error' && a.state !== 'archived') || isLimitText(a.lastError)) return null;
    if (a.state === 'archived' && !a.lastError) return null;
    const sig = `${a.updatedAt}`;
    const hit = this.timelineLimits.get(a.id);
    if (hit?.sig === sig) return hit.text;
    if (this.timelineLimits.size > 500) this.timelineLimits.clear();
    this.timelineLimits.set(a.id, { sig, text: null });
    this.paseo.timeline(a.id, 6).then(({ items }) => {
      const last = items.slice(-3).reverse().find((it) => ['error', 'notice', 'assistant'].includes(it.role) && String(it.text || '').length < 600 && isLimitText(it.text));
      if (!last) return;
      this.timelineLimits.set(a.id, { sig, text: limitSentence(last.text) });
      this.api.cards.changed(this.sessionsOfAgent(a.id));
    }).catch(() => {});
    return null;
  }

  // ---------- follow-up turns on their way (wake-state.mjs) ----------
  refreshWake() {
    try {
      const next = this.wakeState.byRoot(this.api.rootOf);
      const sig = JSON.stringify([...next].sort());
      if (sig === this.wakeSig) return [];
      const changed = new Set([...this.wakeByRoot.keys(), ...next.keys()]);
      this.wakeByRoot = next;
      this.wakeSig = sig;
      return [...changed];
    } catch (err) { this.api.log.warn(`wake state: ${err.message}`); return []; }
  }

  freshWake(force = false) {
    if (!force && Date.now() - this.wakeReadAt < 250) return;
    this.wakeReadAt = Date.now();
    const ids = this.refreshWake();
    if (ids.length) this.api.cards.changed(ids);
  }

  watchWake() {
    for (const file of this.wakeState.files()) {
      const dir = path.dirname(file);
      if (this.wakeWatchers.has(dir) || !fs.existsSync(dir)) continue;
      try {
        const w = fs.watch(dir, () => this.freshWake(true));
        w.on('error', () => { w.close(); this.wakeWatchers.delete(dir); });
        this.wakeWatchers.set(dir, w);
      } catch { /* not watchable: the timer still reads it */ }
    }
  }

  wake(rootId, lastActivity) {
    this.freshWake();
    return wakePending(this.wakeByRoot.get(rootId), lastActivity);
  }
}
