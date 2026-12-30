// The /api/events stream (Server-Sent Events). Every stream starts with a `hello` event that names this
// backend process (bootId), the UI build it serves (build) and the heartbeat interval, then a `ping`
// event follows every heartbeat. Clients use them to tell a live stream from a dead one (a stream over a
// tunnel or a suspended phone can stay "open" without delivering anything) and to resync their whole
// state after a reconnect, a backend restart, or a new UI build.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HEARTBEAT_MS = 15000;

const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export class LiveStream {
  constructor({ heartbeatMs = HEARTBEAT_MS, build = () => null, about = {} } = {}) {
    this.bootId = crypto.randomUUID();
    this.about = about; // { version, install }: lets an app see that this backend is older than itself
    this.heartbeatMs = heartbeatMs;
    this.build = build;
    this.clients = new Map(); // response -> the person's id, null without people
    this.timer = setInterval(() => this.broadcast('ping', { ts: Date.now() }), heartbeatMs);
    this.timer.unref?.();
  }

  hello() {
    return { bootId: this.bootId, build: this.build(), heartbeatMs: this.heartbeatMs, ts: Date.now(), ...this.about };
  }

  /** Turns the response into an event stream: hello, then the initial [event, data] pairs, then live events. */
  attach(req, res, initial = [], person = null) {
    // X-Accel-Buffering: tunnels must not buffer the stream.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    req.socket?.setKeepAlive?.(true, this.heartbeatMs);
    // retry: how long a browser waits before it reconnects on its own after the stream ends.
    res.write(`retry: 2000\n${frame('hello', this.hello())}`);
    for (const [event, data] of initial) res.write(frame(event, data));
    this.clients.set(res, person);
    const drop = () => this.clients.delete(res);
    req.on('close', drop);
    res.on('close', drop);
    res.on('error', drop);
  }

  /** `dataFor(person, data)`: what a client of this person gets, undefined for nothing. */
  broadcast(event, data, dataFor = (_person, d) => d) {
    const frames = new Map(); // the clients of one person get the same
    for (const [res, person] of this.clients) {
      if (res.destroyed || res.writableEnded) { this.clients.delete(res); continue; }
      if (!frames.has(person)) {
        const mine = person === null ? data : dataFor(person, data);
        frames.set(person, mine === undefined ? null : frame(event, mine));
      }
      const text = frames.get(person);
      if (text) try { res.write(text); } catch { this.clients.delete(res); }
    }
  }

  /**
   * Ends the streams of these people ({ id, gone }); their apps connect again, with the rights they have by then.
   * Whoever is out is told: from now on their devices do not reach the box, so they could not find out.
   */
  end(people) {
    const byId = new Map(people.map((x) => [x.id, x]));
    for (const [res, person] of this.clients) {
      if (!byId.has(person)) continue;
      this.clients.delete(res);
      res.end(byId.get(person).gone ? frame('signed-out', {}) : undefined);
    }
  }

  close() {
    clearInterval(this.timer);
    for (const res of this.clients.keys()) { try { res.end(); } catch { /* gone */ } }
    this.clients.clear();
  }
}

/**
 * Build id of the UI in `dir` (written by the Vite build into version.json), re-read only when the file
 * changes, so a rebuild while the backend runs is noticed by the next hello.
 */
export function buildReader(dir) {
  const file = path.join(dir, 'version.json');
  let mtime = -1;
  let build = null;
  return () => {
    try {
      const m = fs.statSync(file).mtimeMs;
      if (m !== mtime) { mtime = m; build = JSON.parse(fs.readFileSync(file, 'utf8')).build || null; }
    } catch { mtime = -1; build = null; }
    return build;
  };
}
