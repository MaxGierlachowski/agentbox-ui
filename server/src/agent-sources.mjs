// Agent sources (ADR 0033): outside runners whose agents a Hermes chat starts or steers (a coding-agent
// daemon, later Codex directly, …). The board shows them next to Hermes' own children (src/hermes-agents.mjs):
// chips on the card, the agents pane with timelines, inline items in the thread, open permissions in the inbox,
// usage limits on the card. A source comes from the privileged host part of a bundled plugin and is registered
// while that plugin is switched on; switched off, it is gone and nothing of it shows (no chips, no inbox
// entries, no routes, no push switch).
//
// A source is an object with these members (all optional except id, label, agentsFor):
//   id, label                                  the provider of its agents (the plugin id) and its display name
//   status()                                   { connected, canRespond, via } (via: how it is connected, for logs and settings)
//   agentsFor(sessionId)                       the agents of a chat (root session id), sorted or not, sync
//   ensure(agentIds)                           async: load agents the chat names that are not known yet
//   owns(agentId)                              whether timeline / permission calls for this id are its
//   timeline(agentId, limit)                   async { agent, items, hasOlder }
//   respondPermission(agentId, requestId, decision, message, actor)   async
//   workspaces()                               async: active workspaces for new cards [{ id, title, project }]
//   attachable()                               agents a card may be linked to by hand
//   attach(sessionId, agentId)                 the user linked an agent by hand (board.json `attached`)
//   linksChanged()                             manual links changed (attach, detach)
//   scan()                                     on every DB poll: Set of chats whose agents may have changed
//   sessions()                                 every chat it links agents to (pushed when the source goes)
//   wake(rootId, lastActivity)                 a follow-up turn is on its way to this chat (ADR 0019)
//   openItems()                                open permissions: [{ key, kind: 'permission', sessionId, title, at, agent, permission, canRespond, quick? }]
//   threadTool(toolName)                       whether a tool row of a transcript is one of its calls (thread pages)
//   threadItem(row, calls, seen)               the inline item for one tool row, or null
//   imageRoots(), imageTempPrefixes()          where images of its timelines may come from
//   limits: { limitTextOf(agent), pool(), poolAt(), canContinue(), continueAgent(id, text), hermesText(block) }
//   subscriptions()                            async: the subscription accounts its agents run on, for Settings → Usage
//                                              (src/subscriptions.mjs): { at, error, accounts: [{ id, label, plan, owner,
//                                              reason, windows: [{ id, label, usedPct, resetsAt }] }] }, null = none;
//                                              owner: Hermes' claude_owner_fp of the same login, to show it once
//   stop()                                     called when it is unregistered

import { EventEmitter } from 'node:events';
import { sortAgents } from './agent-column.mjs';

const ID_RE = /^[a-z][a-z0-9-]{0,39}$/;

export class AgentSources extends EventEmitter {
  constructor({ log = (m) => console.log(m) } = {}) {
    super();
    this.map = new Map();
    this.noLimits = new Set(); // sources whose limits part is not used (host.limits not granted)
    this.log = log;
  }

  /** Adds a source (replacing one with the same id); returns its unregister function. limits: false = ignore src.limits. */
  register(src, { limits = true } = {}) {
    if (!src || !ID_RE.test(String(src.id || '')) || src.id === 'hermes') throw new Error(`agent source: invalid id ${src?.id}`);
    if (typeof src.label !== 'string' || !src.label.trim()) throw new Error(`agent source ${src.id}: label is required`);
    if (typeof src.agentsFor !== 'function') throw new Error(`agent source ${src.id}: agentsFor() is required`);
    if (this.map.has(src.id)) this.unregister(src.id);
    this.map.set(src.id, src);
    if (limits) this.noLimits.delete(src.id); else this.noLimits.add(src.id);
    this.log(`agents: source ${src.id} registered`);
    this.emit('change', { id: src.id, registered: true, sessions: [] });
    return () => this.unregister(src.id, src);
  }

  /** Removes a source; `only`: only when it is still this object (a later register won). */
  unregister(id, only = null) {
    const src = this.map.get(id);
    if (!src || (only && src !== only)) return false;
    let sessions = [];
    try { sessions = [...(src.sessions?.() || [])]; } catch { /* gone anyway */ }
    this.map.delete(id);
    try { src.stop?.(); } catch (err) { this.log(`agents: source ${id} stop: ${err.message}`); }
    this.log(`agents: source ${id} unregistered`);
    this.emit('change', { id, registered: false, sessions });
    return true;
  }

  get size() { return this.map.size; }
  list() { return [...this.map.values()]; }
  get(id) { return this.map.get(id) || null; }
  has(id) { return this.map.has(id); }

  /** Each source as the clients see it (AgentSourceInfo). */
  infos() {
    return this.list().map((s) => {
      let st = {};
      try { st = s.status?.() || {}; } catch { st = {}; }
      return { id: s.id, label: s.label, connected: !!st.connected, canRespond: !!st.canRespond, via: st.via || null, ...(s.workspaces && st.workspaces ? { workspaces: true } : {}) };
    });
  }

  /** The source an agent id belongs to (timeline, permissions), or null. */
  owner(agentId) {
    for (const s of this.map.values()) {
      try { if (s.owns?.(agentId)) return s; } catch { /* next */ }
    }
    return null;
  }

  /** The agents of a chat from every source, each with its provider (the source's id) and providerLabel. */
  agentsFor(sessionId) {
    const out = [];
    for (const s of this.map.values()) {
      let list = [];
      try { list = s.agentsFor(sessionId) || []; } catch (err) { this.log(`agents: ${s.id}.agentsFor: ${err.message}`); }
      for (const a of list) out.push({ ...a, provider: s.id, providerLabel: s.label });
    }
    return sortAgents(out);
  }

  async ensure(sessionId) {
    await Promise.all(this.list().map((s) => s.ensure?.(sessionId)?.catch?.(() => {})));
  }

  /** Chats whose agents may have changed since the last poll (every source scans the new transcript rows). */
  scan() {
    const out = new Set();
    for (const s of this.map.values()) {
      try { for (const id of s.scan?.() || []) out.add(id); } catch (err) { this.log(`agents: ${s.id}.scan: ${err.message}`); }
    }
    return out;
  }

  /** Whether any source has a follow-up turn on its way to this chat. */
  wake(rootId, lastActivity) {
    for (const s of this.map.values()) {
      try { if (s.wake?.(rootId, lastActivity)) return true; } catch { /* next */ }
    }
    return false;
  }

  /** Open permissions of every source, as inbox items. */
  openItems() {
    const out = [];
    for (const s of this.map.values()) {
      let list = [];
      try { list = s.openItems?.() || []; } catch (err) { this.log(`agents: ${s.id}.openItems: ${err.message}`); }
      for (const it of list) out.push({ ...it, source: 'agent', provider: s.id, providerLabel: s.label, kind: 'permission' });
    }
    return out;
  }

  /** The source whose tool a transcript row is, or null. */
  threadSource(toolName) {
    for (const s of this.map.values()) if (s.threadTool?.(toolName)) return s;
    return null;
  }

  /** The inline item for one tool row of a thread (role 'agent'), or null. */
  threadItem(row, calls, seen) {
    for (const s of this.map.values()) {
      if (!s.threadItem) continue;
      let it = null;
      try { it = s.threadItem(row, calls, seen); } catch { it = null; }
      if (it) return { ...it, provider: s.id, providerLabel: s.label };
    }
    return null;
  }

  imageRoots() { return this.list().flatMap((s) => { try { return s.imageRoots?.() || []; } catch { return []; } }); }
  imageTempPrefixes() { return this.list().flatMap((s) => { try { return s.imageTempPrefixes?.() || []; } catch { return []; } }); }

  /** Agents a card may be linked to by hand, from every source. */
  attachable() {
    return this.list().flatMap((s) => {
      try { return (s.attachable?.() || []).map((a) => ({ ...a, provider: s.id, providerLabel: s.label })); } catch { return []; }
    });
  }

  /** The limit part of the source that owns agents of this provider (null: none). */
  limits(provider) { return (!this.noLimits.has(provider) && this.map.get(provider)?.limits) || null; }
}
