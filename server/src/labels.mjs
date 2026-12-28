// Labels (ADR 0038): inside a project, a managed set (name, color from the theme's label palette), exactly one per
// card. A label may name a Hermes profile: a bot with its own SOUL and skills. A card stays with the main
// assistant; for a card whose label has a bot, the main assistant reads the task first and then delegates it to
// that profile with more context (delegate_task, routed by the agentbox-labels delegation plugin, src/handoff.mjs).
// Kept in board.json: labels, cardLabels (card id -> label id), labelSent (card id -> what the last handoff note named).

import crypto from 'node:crypto';

export const LABEL_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'];
export const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NAME_MAX = 40;

export class LabelError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export class Labels {
  constructor(board) {
    this.board = board;
    board.data.labels ||= {};
    board.data.cardLabels ||= {};
    board.data.labelSent ||= {};
  }

  get data() { return this.board.data; }

  /** Every label, or a project's, in the order they were made. */
  list(project) {
    const all = Object.values(this.data.labels).sort((a, b) => a.createdAt - b.createdAt);
    return project ? all.filter((l) => l.project === project) : all;
  }

  get(id) { return this.data.labels[id] || null; }

  create({ project, name, color = 'gray', profile = null }) {
    if (!project) throw new LabelError('project is required');
    const l = { id: crypto.randomUUID(), project, createdAt: Date.now(), ...this.check({ project, name, color, profile }) };
    this.data.labels[l.id] = l;
    this.board.save();
    return l;
  }

  update(id, patch) {
    const l = this.get(id);
    if (!l) throw new LabelError('not found', 404);
    const next = { ...l, ...pick(patch, ['name', 'color', 'profile']) };
    Object.assign(l, this.check(next, id));
    this.board.save();
    return l;
  }

  /** Deletes a label and takes it off every card. Returns the ids of the cards that carried it. */
  remove(id) {
    if (!this.get(id)) throw new LabelError('not found', 404);
    delete this.data.labels[id];
    const cards = Object.keys(this.data.cardLabels).filter((c) => this.data.cardLabels[c] === id);
    for (const c of cards) { delete this.data.cardLabels[c]; delete this.data.labelSent[c]; }
    this.board.save();
    return cards;
  }

  /** Labels of a project that is gone (archived in Hermes) stay until the project is back or they are deleted. */
  forCard(cardId) {
    const id = this.data.cardLabels[cardId];
    return id ? this.get(id) : null;
  }

  /** Sets (or with null clears) the label of a card; the label must belong to the card's project. */
  setCard(cardId, labelId, project) {
    if (labelId == null) {
      delete this.data.cardLabels[cardId];
    } else {
      const l = this.get(labelId);
      if (!l) throw new LabelError('unknown label', 404);
      if (project && l.project !== project) throw new LabelError('the label belongs to another project');
      this.data.cardLabels[cardId] = l.id;
    }
    this.board.save();
  }

  /** A project became part of another one: its labels go along, one the other has by name too becomes that one. */
  moveProject(from, to) {
    for (const l of this.list(from)) {
      const same = this.list(to).find((x) => x.name.toLowerCase() === l.name.toLowerCase());
      if (!same) { l.project = to; continue; }
      for (const c of Object.keys(this.data.cardLabels)) if (this.data.cardLabels[c] === l.id) this.data.cardLabels[c] = same.id;
      delete this.data.labels[l.id];
    }
    this.board.save();
  }

  /** A draft was started: its label moves to the session. */
  move(fromId, toId) {
    if (this.data.cardLabels[fromId]) this.data.cardLabels[toId] = this.data.cardLabels[fromId];
    delete this.data.cardLabels[fromId];
    delete this.data.labelSent[fromId];
    this.board.save();
  }

  /** Drops label links of cards that no longer exist (deleted sessions, discarded drafts). */
  prune(exists) {
    let changed = false;
    for (const c of Object.keys(this.data.cardLabels)) {
      if (exists(c)) continue;
      delete this.data.cardLabels[c];
      delete this.data.labelSent[c];
      changed = true;
    }
    if (changed) this.board.save();
  }

  /** The bot profiles labels name, each with the labels that point to it (the delegation plugin's settings). */
  profiles() {
    const by = new Map();
    for (const l of this.list()) if (l.profile) by.set(l.profile, [...(by.get(l.profile) || []), l.name]);
    return [...by].map(([name, labels]) => ({ name, labels })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The note that goes in front of the next message of a card, once per label and bot: the main assistant reads
   * the task, then delegates it to the label's profile. Null when the card has no bot label or was told already.
   */
  handoffNote(cardId) {
    const l = this.forCard(cardId);
    if (!l?.profile) return null;
    const key = `${l.id}:${l.profile}`;
    if (this.data.labelSent[cardId] === key) return null;
    return { key, text: handoffText(l) };
  }

  markSent(cardId, key) {
    this.data.labelSent[cardId] = key;
    this.board.save();
  }

  check({ project, name, color, profile }, id = null) {
    const n = String(name ?? '').trim();
    if (!n || n.length > NAME_MAX) throw new LabelError(`name: 1 to ${NAME_MAX} characters`);
    if (this.list(project).some((l) => l.id !== id && l.name.toLowerCase() === n.toLowerCase())) throw new LabelError('a label with this name exists in the project');
    if (!LABEL_COLORS.includes(color)) throw new LabelError(`color: one of ${LABEL_COLORS.join(', ')}`);
    const p = profile ? String(profile).trim() : null;
    if (p && !PROFILE_NAME.test(p)) throw new LabelError('profile: a profile name');
    return { name: n, color, profile: p || null };
  }
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && k in o).map((k) => [k, o[k]]));

// Read by Hermes as the start of the user's message; the UI shows it as one meta line (src/user-markers.mjs).
export function handoffText(l) {
  return `[Agentbox UI: label "${l.name}", bot "${l.profile}"]
This chat has the label "${l.name}", which belongs to the profile "${l.profile}": a specialist with its own SOUL, skills and model. Read the task yourself first. Then hand the work over with delegate_task and set profile to "${l.profile}". Give the specialist what it needs: the goal, the relevant files, decisions and constraints, and what done looks like. Review its result and answer here. A short question you can answer without the specialist.
[/Agentbox UI context]
`;
}
