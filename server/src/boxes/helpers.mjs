// The two hidden helpers of Ace for connected boxes (ADR 0055), as sessions of the gateway: the one that knows only the
// released facts (self-answer.mjs) and the one that reads and suggests (draft.mjs). Both work in an empty folder.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PLUGIN_VERSION } from '../ace-consult.mjs';
import { parseHermesYaml } from '../library/fsutil.mjs';
import { draftPolicy } from './draft.mjs';
import { BOXES_SOUL, emptyFolder, emptyHome } from './self-answer.mjs';

const SOLO_MS = 90e3;
const READER_MS = 180e3;
const TRIES = 4; // the gateway deletes no chat that is still ending

/**
 * @param {object} io
 *   gateway · root: the Hermes home of all profiles · served: { name, home } · solo: { name, home }, the empty profile
 *   consult: how a session gets its read-only policy (`consultIo` in server.mjs)
 *   adopt(id, profile): the session is ours and never shown
 *   ask(id, text, ms) → the final reply of the hidden session `id`, null when none came in time · name()
 */
export function boxHelpers({ gateway, root, served, solo, consult, adopt, ask, name }) {
  const cwd = () => emptyFolder(path.join(root, 'empty-boxes'));
  const startedAt = Date.now() / 1000;
  let creating = null;

  async function soloProfile() {
    if (!fs.existsSync(solo.home)) {
      creating ||= gateway.call('profiles.create', { name: solo.name, no_alias: true, no_skills: true, description: `Answers other boxes for ${name()}, from released facts alone`, soul: BOXES_SOUL }, 180000)
        .then(() => emptyHome(solo.home, served.home, { created: true })).finally(() => { creating = null; });
      await creating;
    }
    emptyHome(solo.home, served.home);
    if (await gateway.serves(solo.home)) return;
    await gateway.rescanProfiles();
    if (!(await gateway.serves(solo.home))) throw new Error('the gateway does not serve the profile for other boxes');
  }

  /** Questions of other boxes and what he noted about them stay out of earlier chats and of the download of the box. */
  async function forget(id) {
    for (let i = 0; i < TRIES; i++) {
      try {
        const { revision, execution_generation: generation } = await gateway.call('session.resume', { session_id: id, omit_messages: true });
        return await gateway.call('session.mutate', {
          session_id: id, request_id: randomUUID(), operation: 'delete', payload: {},
          expected_revision: revision, expected_generation: generation,
        });
      } catch (err) {
        if (i === TRIES - 1) return console.warn(`boxes: a chat of a helper stays: ${err.message}`);
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
  }

  /** Chats of helpers that were at work when this server or the gateway went away. */
  function leftOver(home) {
    const file = path.join(home, 'state.db');
    if (!fs.existsSync(file)) return [];
    const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
    try {
      return db.prepare("SELECT id FROM sessions WHERE hidden = 1 AND title LIKE '% · another box · %' AND started_at < ?").all(startedAt).map((s) => s.id);
    } finally { db.close(); }
  }

  return {
    async tidy() {
      for (const { name: profile, home } of [served, solo]) {
        for (const id of leftOver(home)) {
          gateway.bindSession(id, profile);
          await forget(id);
        }
      }
    },

    async solo(prompt) {
      await soloProfile();
      const { id } = await gateway.createSession({ title: `${name()} · another box`, hidden: true, toolsets: [], cwd: cwd(), profile: solo.name, timeoutMs: SOLO_MS });
      adopt(id, solo.name);
      try { return await ask(id, prompt, SOLO_MS); } finally { void forget(id); }
    },

    async reader(prompt) {
      const { policy, toolsets } = draftPolicy(parseHermesYaml(fs.readFileSync(path.join(served.home, 'config.yaml'), 'utf8')));
      await consult.ready(served.name, served.home);
      const id = await consult.create({ title: `${name()} · another box · suggestion`, profile: served.name, toolsets, cwd: cwd() });
      adopt(id, served.name);
      let reply = null;
      try {
        const armed = await consult.arm(id, { ...policy, asker: name(), question: 'a question of another box' });
        if (armed?.ok !== true || armed.version !== PLUGIN_VERSION || armed.session_id !== id) throw new Error('read-only was not confirmed');
        reply = await ask(id, prompt, READER_MS);
        return reply;
      } finally {
        await consult.stop(id, reply != null).catch(() => {});
        void forget(id);
      }
    },
  };
}
