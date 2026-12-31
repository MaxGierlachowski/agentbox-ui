// User-role rows in state.db carry more than what the user typed: Hermes wraps gateway input in
// markers (origin JSON, reply quotes, Slack thread context, steer envelopes) and stores webhook/cron
// deliveries, background-process and delegation notices as user messages too. This turns one row
// into what the thread shows: the user's own text plus small meta lines and attachments, or an
// "event" (not written by the user) with a route and a title.
// Formats as stored by Hermes (gateway/run.py, gateway/platforms/*), checked against state.db.

import { commandOf } from './slash-commands.mjs';

const SENDER_RE = /^\[[^\]\n|]+ \| [A-Za-z]+ user <@[\w.-]+>\]\s*/;
const DELIVERY_RE = /^\[(Webhook|Cron) delivery: ([^\]\n]+)\]\s*\n?/;
const STEER_OPEN_RE = /^\[OUT-OF-BAND USER MESSAGE[^\n]*\]\n?/;
const STEER_CLOSE_RE = /\n?\[\/OUT-OF-BAND USER MESSAGE\]\s*$/;
const ORIGIN_RE = /Gateway message origin \(JSON data[^\n]*\n(\{[^\n]*\})\n?(?:Do not guess a reply destination[^\n]*\n?)?/;
const THREAD_RE = /^\[Thread context[^\n]*\]\n([\s\S]*?)\n\[End of thread context\]\s*(?:\[New message\]\s*)?/;
const REPLY_RE = /^\[Replying to: "([\s\S]*?)"\]\s*/;
const SLACK_CTX_RE = /^\[Slack app context: [^\]\n]*\]\s*/;
// A turn started with a slash command for a skill, or for several ("/a /b"): Hermes puts the skills' text around the
// typed words (session_rules/turns.py describe_skill_invocation reads it the same way).
const SKILL_RE = /^\[IMPORTANT: The user has invoked the "([^"]+)" ([^\n]*)/;
export const SKILL_WORDS = 'The user has provided the following instruction alongside the skill invocation: ';
const BUNDLE_WORDS = '\nUser instruction: ';
/** The command as it was typed: "/skill words". */
function typedCommand(turn, [, name, header]) {
  const bundle = header.includes(' skill bundle,');
  // A skill's own text may quote the marker: the words come after a skill, but before the skills of a bundle.
  const at = bundle ? turn.indexOf(BUNDLE_WORDS) : turn.lastIndexOf(SKILL_WORDS);
  const words = at < 0 ? '' : turn.slice(at + (bundle ? BUNDLE_WORDS : SKILL_WORDS).length).split(bundle ? '\n\n[Loaded as part of the ' : '\n\n[Runtime note:')[0].trim();
  return [name.startsWith('/') ? name : commandOf(name), words].filter(Boolean).join(' ');
}
// A reply to a post of the system bot (server.mjs, ADR 0032): the bot's message goes along as context and shows
// as the reply's quote, not as text the user typed.
export const BOT_REPLY_OPEN = (name) => `[Agentbox UI: reply to ${name}, the system bot]`;
export const BOT_REPLY_CLOSE = '[/Agentbox UI context]';
// The handoff note in front of a message of a card whose label names a bot (ADR 0038, src/labels.mjs handoffText).
const LABEL_NOTE_RE = /^\[Agentbox UI: label "([^"\n]{1,60})", bot "[^"\n]{1,64}"\]\n[\s\S]*?\n\[\/Agentbox UI context\]\s*/;
const WORKSPACE_NOTE_RE = /^\[Agentbox UI: workspace\]\n[\s\S]*?\n\[\/Agentbox UI context\]\s*/;
const PROJECT_NOTE_RE = /^\[Agentbox UI: project "[^"\n]*", \d+ folders\]\n[\s\S]*?\n\[\/Agentbox UI context\]\s*/; // projects.mjs, projectNote
// In front of a message by a colleague who shares the box: Ace knows whom it answers, the thread shows the name.
// `limits`: what they may not do (limitsText), so that he does not do it for them either.
export const authorNote = (name, limits = '') => `[Agentbox UI: written by "${name.replace(/["\]\s]+/g, ' ').trim().slice(0, 60)}"${limits && `. ${limits.replace(/[[\]\n]+/g, ' ')}`}]\n\n`;
const AUTHOR = '\\[Agentbox UI: written by "([^"\\]\\n]{1,60})"[^\\]\\n]*\\]\\s*';
const AUTHOR_RE = new RegExp(`^${AUTHOR}`);
// Several waiting messages become one turn: the names of the later ones stay readable.
const LATER_AUTHOR_RE = new RegExp(`(?<=\\n)${AUTHOR}`, 'g');
/** What others wrote, inside a prompt: JSON, and no "@", because "@file:" in a message makes the agent read that file. */
export const asData = (value) => JSON.stringify(value, null, 1).replace(/@/g, '\\u0040');
// The answer of a connected box, in the card whose question it was (boxes/ace.mjs).
const BOX_ANSWER_RE = /^\[Agentbox UI: answer from another box\]\n(\{.*\})\n[\s\S]*\[\/Agentbox UI context\]\s*$/;
/** `data`: { box, from, state, decision, question, text }. It says to the agent what it is, and people see only the text. */
export const boxAnswerNote = (data, what) => `[Agentbox UI: answer from another box]\n${JSON.stringify(data).replace(/@/g, '\\u0040')}\n${what}\n[/Agentbox UI context]`;
const RIGHT_WORDS = {
  'cards.create': 'start new tasks', 'cards.all': 'change the tasks of others', 'approvals.answer': 'approve anything', 'projects.manage': 'change projects and labels',
  'files.view': 'see files', 'usage.view': 'see usage and costs', 'activity.view': 'see the activity log', 'ace.manage': "change Ace's rules, memory, skills or assistants",
  'automations.manage': 'change automations', 'plugins.use': 'use plugins such as mail', 'apps.manage': 'connect or change apps, skills and programs', 'code.manage': 'change code accounts and repositories',
  'ai.manage': 'change AI accounts and models', 'browser.use': 'use the browser of the box', 'boxes.connect': 'connect other boxes', 'members.manage': 'change people, roles or invitations', 'box.manage': 'change settings of the box', 'box.data': 'download or restore the data of the box',
};
/** What somebody may not do, for Ace; empty when they may do everything. `projects`: the names of theirs, null for all. */
export function limitsText(rights, projects, { boxes = false } = {}) {
  const missing = Object.keys(RIGHT_WORDS).filter((r) => !rights.includes(r) && (boxes || r !== 'boxes.connect')).map((r) => RIGHT_WORDS[r]);
  return [
    missing.length && `They may not: ${missing.join('; ')}.`,
    projects && `They may only see and work on: ${projects.join(', ') || 'no project'}.`,
    (missing.length || projects) && 'Do not do for them, or show them, what they may not; say that somebody who manages the team can',
  ].filter(Boolean).join(' ');
}
// Our notes are ours alone: typed by a person, they could name somebody else. The same for the notes about files
// (FILE_MARKERS below): what they name can be opened in the chat, wherever it lies.
const NOT_TYPED = /\[(\/?)(?=\s*(?:(?:Agentbox|Hermes) UI\b|(?:The )?user sent |Image attached at:|voice message could not|Sprachnachricht konnte))/gi;
export const ownWords = (text) => (text == null ? text : String(text).replace(NOT_TYPED, '($1'));
// Hermes itself puts a file, a folder or a page in place of these, before Ace reads the message (its
// agent/context_references.py). With the full width sign it leaves them alone.
export const inertRefs = (text) => text.replace(/(?<![\w/])@(?=(?:diff|staged)\b|(?:file|folder|git|url):)/g, '\uff20');
const BOT_REPLY_RE = /^\[Agentbox UI: reply to [^\]\n]{1,60}, the system bot\]\n([\s\S]*?)\n\[\/Agentbox UI context\]\s*/;

// Notices Hermes delivers as a user turn (display_kind, or the text prefix for older rows).
const NOTICE_KINDS = { internal_notification: 'process', process_complete: 'process', async_delegation_complete: 'delegation' };
const NOTICE_PREFIXES = [
  [/^\[IMPORTANT: (?:Background process|\d+ background process results)/, 'process'],
  [/^\[ASYNC DELEGATION (?:BATCH )?COMPLETE/, 'delegation'],
  [/^\[CONTEXT COMPACTION/, 'compaction'],
  [/^\[IMPORTANT: You are running as a scheduled cron job/, 'scheduled'],
  // Agentbox continues a chat whose usage limit is over (server.mjs continueWork, src/agent-limit.mjs);
  // chats from before 0.9.0 carry the old product name.
  [/^\[(?:Agentbox|Hermes) UI: usage limit over/, 'limit'],
  // The hermes-paseo-bridge plugin's wake-up notice (paseo_bridge/messages.py HEADER); inject_message
  // has no display_kind param, so this is text-prefix matched like the other bundled-plugin notices.
  [/^\[Paseo agent update\]/, 'paseo'],
];

const FILE_MARKERS = [
  // [User sent audio: /path/audio.m4a]
  [/\n*\[User sent audio: ([^\]\n]+)\]/g, (m) => ({ kind: 'audio', path: m[1] })],
  // [The user sent an audio file attachment: 'x.ogg'. It is saved at: /path. …]
  [/\n*\[The user sent an audio file attachment: '([^'\n]*)'\. It is saved at: (\S+?)\.?(?:\s[^\]]*)?\]/g, (m) => ({ kind: 'audio', name: m[1], path: m[2] })],
  // [The user sent a document: 'x.pdf'. It is saved at: /path. Its text is not inlined here …]
  // The path may hold spaces (the desktop app's data dir is in "Application Support", file names keep
  // theirs): it ends before Hermes' next sentence. Other wordings: the older form below (no spaces).
  [/\n*\[The user sent a document: '([^'\n]*)'\. It is saved at: ([^\]\n]+?)\.\s(?:Its|To read)\b[^\]]*\]/g, (m) => ({ kind: 'file', name: m[1], path: m[2] })],
  // [The user sent a document: 'x.pdf'. It is saved at: /path. …]
  [/\n*\[The user sent a document: '([^'\n]*)'\. It is saved at: (\S+?)\.?(?:\s[^\]]*)?\]/g, (m) => ({ kind: 'file', name: m[1], path: m[2] })],
  // [voice message could not be transcribed automatically; the audio is available at: /path]
  [/\n*\[voice message could not be transcribed[^\]\n]*?: (\S+?)\]/g, (m) => ({ kind: 'audio', path: m[1], note: 'untranscribed' })],
  // [Sprachnachricht konnte nicht transkribiert werden. Audiodatei: /path]  (this board, older builds)
  [/\n*\[Sprachnachricht konnte nicht transkribiert werden\. Audiodatei: (\S+?)\]/g, (m) => ({ kind: 'audio', path: m[1], note: 'untranscribed' })],
  // [Image attached at: /path]
  [/\n*\[Image attached at: ([^\]\n]+)\]/g, (m) => ({ kind: 'image', path: m[1] })],
];

const plain = (s) => String(s ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/^\s*#+\s+/gm, '').replace(/^\s*[-*]\s+/gm, '');
const oneLine = (s, n) => {
  const t = plain(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** First Markdown heading, else the first non-empty line. */
export function titleOf(body, n = 120) {
  const text = String(body ?? '');
  const heading = text.match(/^\s*#{1,6}\s+(.+)$/m);
  const line = heading ? heading[1] : text.split('\n').find((l) => l.trim()) || '';
  return oneLine(line, n);
}

function parseMeta(raw) {
  if (!raw) return {};
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return {}; }
}

// What a line of the bridge says about its agent (paseo_bridge/messages.py).
const AGENT_STATES = [
  [/^finished its turn/, 'finished'], [/^stopped with an error/, 'error'], [/^hit a limit/, 'limit'], [/^was canceled/, 'canceled'],
  [/^is waiting for a permission/, 'permission'], [/^was closed/, 'closed'],
];

/** The bridge's notice for people: who and what as data (the app words it in its language), and what the agents wrote. No ids. */
function agentNotice(t, displayText) {
  const agents = [...t.matchAll(/^- Agent (?:"(.+)" \([^\s)]+\)|\S+?):? (.+)$/gm)].map(([, title, what]) => ({
    title: title || '',
    state: AGENT_STATES.find(([re]) => re.test(what))?.[1] || 'update',
    ...(what.startsWith('is waiting for a permission: ') ? { detail: oneLine(what.slice(29).replace(/\.$/, ''), 120) } : {}),
    line: `Agent${title ? ` "${title}"` : ''} ${what}`,
  }));
  const said = [...t.matchAll(/(?:^ {4}\| ?.*\n?)+/gm)].map(([block]) => block.replace(/^ {4}\| ?/gm, '').trim()).filter(Boolean);
  const title = oneLine(agents[0]?.line || displayText || t, 240);
  return { text: said.join('\n\n'), event: { source: 'paseo', title, ...(agents.length ? { agents: agents.map(({ line, ...a }) => a) } : {}) } };
}

/**
 * @param {string} content       messages.content
 * @param {{ kind?: string|null, meta?: string|object|null }} [o]  display_kind / display_metadata
 * @returns {{ type: 'user'|'event', text: string, meta: {kind: string, text: string}[], files: {kind: string, path: string, name?: string, note?: string}[],
 *   event?: { source: string, route?: string, title: string }, steer?: boolean, threadContext?: string }}
 */
export function parseUserMessage(content, { kind = null, meta = null } = {}) {
  let t = String(content ?? '').replace(/\r\n/g, '\n');
  const out = { type: 'user', text: '', meta: [], files: [] };

  const delivery = t.match(DELIVERY_RE);
  if (delivery) {
    const body = t.slice(delivery[0].length).trim();
    return { ...out, type: 'event', text: body, event: { source: delivery[1].toLowerCase(), route: delivery[2].trim(), title: titleOf(body) || delivery[2].trim() } };
  }

  const boxAnswer = t.match(BOX_ANSWER_RE);
  if (boxAnswer) {
    const { box, from, state, decision, text } = parseMeta(boxAnswer[1]);
    return { ...out, type: 'event', text: text || '', event: { source: 'box', title: [from, box].filter(Boolean).join(', '), box: { name: box, from, state, ...(decision && { decision }) } } };
  }

  t = t.replace(SENDER_RE, '');
  // The Paseo prefix wins over the stored kind: bridge notices are stored as 'internal_notification', the kind
  // generic process notices use, so the kind alone would hide the agent line.
  const prefixSource = NOTICE_PREFIXES.find(([re]) => re.test(t))?.[1];
  const noticeSource = prefixSource === 'paseo' ? 'paseo' : NOTICE_KINDS[kind] || prefixSource;
  if (noticeSource) {
    const m = parseMeta(meta);
    if (noticeSource === 'paseo') return { ...out, type: 'event', ...agentNotice(t, m.display_text) };
    const title = oneLine(m.display_text || (t.match(/^\[([^\]\n]+)\]?/)?.[1] || t).replace(/^IMPORTANT:\s*/, ''), 120);
    return { ...out, type: 'event', text: t.trim(), event: { source: noticeSource, title } };
  }

  if (kind === 'steer' || STEER_OPEN_RE.test(t)) {
    out.steer = true;
    t = t.replace(STEER_OPEN_RE, '').replace(STEER_CLOSE_RE, '');
  }

  const labelNote = t.match(LABEL_NOTE_RE);
  if (labelNote) {
    out.meta.push({ kind: 'label', text: labelNote[1] });
    t = t.slice(labelNote[0].length);
  }

  t = t.replace(PROJECT_NOTE_RE, '');

  const author = t.match(AUTHOR_RE);
  if (author) {
    out.meta.push({ kind: 'author', text: author[1] });
    t = t.slice(author[0].length).replace(LATER_AUTHOR_RE, '$1: ');
  }

  t = t.replace(WORKSPACE_NOTE_RE, '');

  const botReply = t.match(BOT_REPLY_RE);
  if (botReply) {
    out.meta.push({ kind: 'reply', text: oneLine(botReply[1], 300) });
    t = t.slice(botReply[0].length);
  }

  const origin = t.match(ORIGIN_RE);
  if (origin) {
    t = t.replace(ORIGIN_RE, '');
    try {
      const o = JSON.parse(origin[1]);
      const where = [o.platform, o.chat_type].filter(Boolean).join(' · ');
      if (where) out.meta.push({ kind: 'origin', text: where });
    } catch { /* not JSON: drop the block anyway */ }
  }
  t = t.trimStart();

  // Prefixes come in any order (thread context, reply quote, sender, Slack app context); peel them off.
  for (let guard = 0; guard < 6; guard++) {
    const before = t;
    const thread = t.match(THREAD_RE);
    if (thread) { out.threadContext = thread[1].trim(); t = t.slice(thread[0].length); }
    const reply = t.match(REPLY_RE);
    if (reply) { out.meta.push({ kind: 'reply', text: oneLine(reply[1], 160) }); t = t.slice(reply[0].length); }
    t = t.replace(SENDER_RE, '').replace(SLACK_CTX_RE, '');
    if (t === before) break;
  }

  for (const [re, make] of FILE_MARKERS) {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, -2);
      const f = make(m);
      out.files.push(f);
      return '';
    });
  }
  t = t.replace(/\n*\[screenshot\]\s*$/, '');

  const skill = t.match(SKILL_RE);
  if (skill) t = typedCommand(t, skill);

  out.text = t.trim();
  return out;
}

/** One line for card previews and the board title: the user's text, or the event title. */
export function previewOf(content, o) {
  const p = parseUserMessage(content, o);
  if (p.type === 'event') return { event: true, text: p.event.title, source: p.event.source, route: p.event.route };
  const files = p.files.map((f) => (f.kind === 'image' ? '🖼' : f.kind === 'audio' ? '🎙' : '📎')).join(' ');
  return { event: false, text: [p.text, files].filter(Boolean).join(' ') };
}
