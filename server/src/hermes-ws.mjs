// Client for the running Hermes gateway, speaking the same protocol as the Hermes desktop app:
//   1. ~/.hermes/gateway.sock (one JSON line per request): `identify` + single-use `session-ticket`s
//   2. ws://127.0.0.1:<api_port>/api/ws, JSON-RPC 2.0, ticket in the subprotocol, no Origin header
//   3. REST on the same origin with `X-Hermes-Gateway-Ticket` (purpose native-http) for image upload and speech
// Nothing here restarts or reconfigures the gateway.

import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';

function control(socketPath, verb, params, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath);
    let buf = '';
    const timer = setTimeout(() => { sock.destroy(); reject(new Error(`control ${verb}: timeout`)); }, timeoutMs);
    sock.on('connect', () => sock.write(`${JSON.stringify({ protocol: 1, id: 1, verb, ...(params ? { params } : {}) })}\n`));
    sock.on('data', (d) => {
      buf += d;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      clearTimeout(timer);
      sock.end();
      try {
        const msg = JSON.parse(buf.slice(0, nl));
        if (msg.error) reject(new Error(`control ${verb}: ${JSON.stringify(msg.error)}`));
        else resolve(msg.result ?? msg);
      } catch (err) { reject(err); }
    });
    sock.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

/** What a user's message needs. The app gives a message 30 s. */
const WAITS_FOR_RESTART = new Set(['session.create', 'session.resume', 'prompt.submit']);

export class HermesGateway extends EventEmitter {
  constructor({ hermesHome = process.env.HERMES_HOME || path.join(os.homedir(), '.hermes') } = {}) {
    super();
    this.hermesHome = hermesHome;
    this.controlSocket = path.join(hermesHome, 'gateway.sock');
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.connected = false;
    this.identity = null;
    this.subscribed = new Set();
    this.backoff = 1000;
    // Session id -> the Hermes profile (name) it lives in, for sessions outside the served profile (the system
    // bot's, ADR 0032). See `call`.
    this.sessionProfiles = new Map();
    /** @type {(id: string) => string|null|undefined} a fallback lookup (sessions created before a restart) */
    this.profileOf = () => null;
  }

  /** Records that session `id` lives in Hermes profile `profile` (a name); every later call about it names it. */
  bindSession(id, profile) {
    if (id && profile) this.sessionProfiles.set(id, profile);
  }

  /** The profile a session lives in when it is not the served one, else null. */
  sessionProfile(id) {
    if (!id) return null;
    return this.sessionProfiles.get(id) || this.profileOf(id) || null;
  }

  async identify() {
    this.identity = await control(this.controlSocket, 'identify');
    const profile = (this.identity.served_profiles || []).find((p) => p.profile_id === this.hermesHome) || this.identity.served_profiles?.[0];
    this.profileId = profile?.profile_id || this.hermesHome;
    this.origin = this.identity.api_origin;
    return this.identity;
  }

  /** Whether the gateway serves the Hermes home `home` now (`served_profiles` of a fresh `identify`). */
  async serves(home) {
    const id = await control(this.controlSocket, 'identify');
    return (id.served_profiles || []).some((p) => path.resolve(String(p.profile_id)) === path.resolve(home));
  }

  /** Asks a multiplexing gateway to serve what is under profiles/ now (what `hermes profile create` sends). */
  rescanProfiles() {
    return control(this.controlSocket, 'rescan-profiles');
  }

  /** Asks the gateway to load the plugins of the Hermes home `home` as they are on disk now (no restart). */
  reloadPlugins(home) {
    return control(this.controlSocket, 'reload-plugins', { home }, 60000);
  }

  async ticket(purpose, scope) {
    const res = await control(this.controlSocket, 'session-ticket', {
      profile_id: this.profileId,
      instance_id: this.identity.instance_id,
      purpose,
      ...(scope ? { scope } : {}),
    });
    return res.ticket;
  }

  async connect() {
    try {
      await this.identify();
      const ticket = await this.ticket('interactive', 'host');
      const wsUrl = `${this.origin.replace(/^http/, 'ws')}/api/ws`;
      // Node's WebSocket (undici) sends no Origin header, which the gateway requires for local clients.
      const ws = new WebSocket(wsUrl, ['hermes-gateway-v1', `hermes-gateway-ticket.${ticket}`]);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.backoff = 1000;
        this.emit('status', true);
        // Re-subscribe to sessions we were following before a reconnect.
        for (const id of this.subscribed) this.resume(id).catch(() => {});
      };
      ws.onmessage = (ev) => this.#onFrame(ev.data);
      ws.onclose = () => this.#onClose();
      ws.onerror = () => {};
    } catch (err) {
      this.emit('log', `gateway connect failed: ${err.message}`);
      this.#scheduleReconnect();
    }
  }

  #onClose() {
    const wasConnected = this.connected;
    this.connected = false;
    for (const { reject } of this.pending.values()) reject(new Error('gateway connection closed'));
    this.pending.clear();
    if (wasConnected) this.emit('status', false);
    this.#scheduleReconnect();
  }

  /** Waits while the gateway restarts (new tools, an update), so a message sent meanwhile still goes out. */
  async whenConnected(timeoutMs = 25000) {
    if (!this.connected) await once(this, 'status', { signal: AbortSignal.timeout(timeoutMs) }).catch(() => {});
    if (!this.connected) throw new Error('Ace is restarting. Try again in a moment.');
  }

  #scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), this.backoff);
    // The gateway runs on this box: after a restart it is back within seconds, so keep looking often.
    this.backoff = Math.min(this.backoff * 2, 3000);
  }

  #onFrame(data) {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg.id != null && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      // A refusal's detail (e.g. a plugin RPC's own error) goes into the message, so callers can tell them apart.
      const detail = msg.error?.data && typeof msg.error.data === 'object' ? [msg.error.data.field, msg.error.data.detail].filter((x) => typeof x === 'string' && x).join(': ') : '';
      // The JSON-RPC code stays on the error (createSession turns -32602, invalid params, into a 400).
      if (msg.error) reject(Object.assign(new Error([msg.error.message || JSON.stringify(msg.error), detail].filter(Boolean).join(' – ')), { code: msg.error.code, data: msg.error.data }));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'event' && msg.params) this.emit('event', msg.params);
  }

  // The socket's ticket is host-scoped (`connect`), and the gateway routes a request to the authority of a
  // sibling profile only when the request names it (`profile`, gateway/session_controls.py
  // AuthorityConnection._sibling_for); without it every verb goes to the served profile, which does not know a
  // sibling's session: `prompt.submit` is refused with permission_denied, `session.info` with not_found. So a
  // call about a session that lives in another profile names that profile, every time.
  async call(method, params = {}, timeoutMs = 30000) {
    if (!this.connected && WAITS_FOR_RESTART.has(method)) await this.whenConnected();
    if (!this.connected) return Promise.reject(new Error('Agentbox gateway not connected'));
    const scoped = typeof params?.session_id === 'string' && params.profile === undefined ? this.sessionProfile(params.session_id) : null;
    if (scoped) params = { ...params, profile: scoped };
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method}: timeout`)); }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
    });
  }

  async request(method, urlPath, body, signal) {
    if (!this.identity) await this.identify();
    const ticket = await this.ticket('native-http');
    return fetch(`${this.origin}${urlPath}`, {
      method, signal,
      headers: { 'X-Hermes-Gateway-Ticket': ticket, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async rest(method, urlPath, body) {
    const res = await this.request(method, urlPath, body);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (!res.ok) throw new Error(`${method} ${urlPath}: ${res.status} ${text.slice(0, 300)}`);
    return json;
  }

  // ---- high-level helpers ----

  // `model` + `provider` pin this one session (see models.mjs); omitted, the gateway's default applies.
  // A pair the gateway rejects (invalid params, e.g. a model the provider does not serve) is the
  // caller's mistake: status 400 with Hermes' message instead of a generic 500.
  // `profile` (a Hermes profile name): the gateway hosts the session in that profile's home (its own state.db,
  // memory and skills); the system bot's runs use it (ADR 0032). `hidden`: left out of Hermes' own lists.
  /**
   * `cwd`: the session's working directory (a project's folder, ADR 0038); else the home directory.
   * `toolsets`: an explicit list of toolsets for the session; `[]` = no tools at all, no MCP servers either
   * (Hermes: an explicitly empty list means zero toolsets, gateway/session_policy.py _resolve_toolsets).
   * `title`: for sessions nobody sees. Hermes answers a create with a known title (or a session's id as the title) with
   * that old session, so it always gets a random end. What people see is named afterwards (nameSession in server.mjs).
   * `timeoutMs`: the first session of a profile after a gateway start can take longer than a plain call.
   */
  async createSession({ title, model, provider, profile, hidden = false, toolsets, cwd, timeoutMs } = {}) {
    const snap = await this.call('session.create', {
      source: 'gui',
      // A project's chat runs in the project's folder (ADR 0038): an explicit pick, so it wins over a profile's terminal.cwd.
      cwd: cwd || os.homedir(),
      ...(cwd ? { cwd_explicit: true } : {}),
      ...(title ? { title: `${title.slice(0, 80)} · ${randomUUID().slice(0, 8)}` } : {}),
      ...(model && provider ? { model, provider } : {}),
      ...(profile ? { profile } : {}),
      ...(hidden ? { hidden: true } : {}),
      ...(Array.isArray(toolsets) ? { toolsets: [...toolsets] } : {}),
      request_id: randomUUID(),
      client: { name: 'hermes-ui', version: '0.1.0' },
    }, timeoutMs).catch((err) => {
      if (err.code === -32602) err.status = 400;
      throw err;
    });
    const id = snap.session_id || snap.stored_session_id;
    if (profile) this.bindSession(id, profile);
    this.subscribed.add(id);
    return { id, snap };
  }

  // Provider/model inventory of this backend's Hermes profile (credential pool + provider probe, can take
  // seconds on the gateway side), so the picker lists what that profile can use. The socket is already
  // bound to that profile by its session ticket (profile_id), so no params: ModelOptionsParams only knows
  // `profile` (a profile name) and rejects unknown fields such as `profile_id` with invalid_params.
  // `profile` given (Settings → Agents, ADR 0040): that sibling profile's inventory; the gateway routes a request
  // to a sibling only when it names it, so this call names it every time.
  // `explicit_only`: only providers the user connected (a subscription or an API key). Without it Hermes also lists
  // logins it merely finds, e.g. its own Nous guest account, whose models refuse every message.
  async modelOptions(profile) {
    return this.call('model.options', { explicit_only: true, ...(profile ? { profile } : {}) }, 60000);
  }

  // Subscribes this socket to the session's live events; the snapshot carries pending prompts.
  async resume(id) {
    const snap = await this.call('session.resume', { session_id: id, omit_messages: true });
    this.subscribed.add(id);
    this.emit('snapshot', id, snap);
    return snap;
  }

  async respondApproval(id, { generation, promptId, choice }) {
    if (!this.subscribed.has(id)) await this.resume(id);
    return this.call('approval.respond', { session_id: id, execution_generation: generation, prompt_id: promptId, choice });
  }

  async respondClarify(id, { generation, promptId, answer }) {
    if (!this.subscribed.has(id)) await this.resume(id);
    return this.call('clarify.respond', { session_id: id, execution_generation: generation, prompt_id: promptId, answer });
  }

  // While a gateway turn runs in this session, Hermes forwards the prompt to the owner's FIFO
  // (session_admissions, answer { status: 'queued', admission_id }): it runs as the next turn.
  async submit(id, { text, attachments = [], voice = false, titlePreview = '', submissionId = randomUUID() }) {
    if (!this.subscribed.has(id)) await this.resume(id);
    return this.call('prompt.submit', {
      session_id: id,
      text,
      submission_id: submissionId, // Hermes writes it to the transcript row (outbox.mjs)
      ...(attachments.length ? { attachments } : {}),
      ...(voice ? { voice_turn: true } : {}),
      ...(titlePreview ? { title_preview: titlePreview } : {}), // what the chat's title is made from
    });
  }

  // Mid-turn correction into the running turn (gateway/session_busy_controls.py `session.steer`),
  // delivered after the current tool batch finishes. `generation` is the live execution_generation this
  // text targets (tracked from the session's events/snapshot); a stale generation, no live turn, or a
  // managed worker answers `{ status: 'rejected', delivered: false }` instead of throwing. `timeoutMs`:
  // the caller's own steer-timeout config (cfg.steerTimeoutMs), longer than a plain call's default — see
  // that config's comment for why a timed-out steer must not be retried as prompt.submit.
  async steer(id, { text, generation, attachments = [] }, timeoutMs = 30000) {
    if (!this.subscribed.has(id)) await this.resume(id);
    return this.call('session.steer', {
      session_id: id,
      text,
      execution_generation: generation,
      ...(attachments.length ? { attachments } : {}),
    }, timeoutMs);
  }

  async interrupt(id, executionGeneration) {
    return this.call('session.interrupt', { session_id: id, execution_generation: executionGeneration });
  }

  async uploadImage({ data, type, name }) {
    const res = await this.rest('POST', '/api/chat/image-upload', { data_url: `data:${type};base64,${data}`, filename: name });
    return { path: res.path, mime: res.mime_type || type };
  }

  speak(text, signal) {
    return this.request('POST', '/api/audio/speak', { text }, signal);
  }

  async transcribe({ data, type }) {
    return this.rest('POST', '/api/audio/transcribe', { data_url: `data:${type};base64,${data}`, mime_type: type });
  }
}
