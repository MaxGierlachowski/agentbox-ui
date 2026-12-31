// `agentbox-ui mcp`: the built-in MCP server (stdio, ADR 0031). Chats (Hermes, Claude Code, Codex …) manage
// the Agentbox board with it: list and search cards, read threads, create and start cards, write into a
// thread, move cards between columns, archive, snooze, the Chat tab, agents and the inbox.
//
// It has no logic of its own: every tool is one or a few calls of the backend's REST API on loopback, with the
// MCP token (src/mcp-access.mjs), so changes reach the UI live over the same SSE path as UI actions. The
// backend serves one Hermes profile (ADR 0020); these tools see that profile's board only.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const COLUMNS = ['new', 'doing', 'waiting', 'done'];
const ID_HINT = 'Card/session id as returned by board_list (a session id, or "draft:…" for a card that was not started yet).';

export const INSTRUCTIONS = `Tools of Agentbox, the Kanban board for the user's chats. Every card is one chat (session).
Columns: new (created, not answered yet), doing (an agent works on it), waiting (waits for the user), done (finished; only a person or these tools move a card there).
The Chat tab holds one-message chats; they never appear on the board (use chat_list / chat_start for them).
Your own chat: your session id is in the terminal environment as HERMES_SESSION_ID (run \`echo $HERMES_SESSION_ID\` with the terminal tool); use it as session_id to act on your own card.
Ids: board_list returns them. Nothing is ever deleted: archive cards instead (card_archive), they can be restored.
Names: the user knows the assistant as Ace and this product as Agentbox. Unless your SOUL gives you another name, introduce yourself as Ace, whatever name files, tools or commands carry.`;

const PROJECT_ARG = { type: 'string', description: 'Project (board) the task belongs to: id or exact name from project_list. Pick it yourself from what the task is about (its repository, topic or card) and tell the user which one you took. Leave it out only when none fits: it then goes into the default.' };

/** Tool definitions (JSON Schema inputs). Kept in step with SCOPE in src/mcp-access.mjs. */
export const TOOLS = [
  {
    name: 'board_list',
    description: 'List or search the cards on the Agentbox board, newest first. One line per card: id, column, title, what it is doing. Use `query` to search titles and message text. Snoozed and archived cards are left out unless asked for.',
    inputSchema: {
      type: 'object',
      properties: {
        column: { type: 'string', enum: COLUMNS, description: 'Only cards in this column.' },
        query: { type: 'string', description: 'Search text (titles and messages).' },
        archived: { type: 'string', enum: ['exclude', 'include', 'only'], description: 'Archived cards: left out (default), included, or only them.' },
        snoozed: { type: 'boolean', description: 'Include snoozed cards (default false).' },
        system: { type: 'boolean', description: 'Include cron/webhook/system runs (default false).' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'At most this many cards (default 30).' },
      },
    },
    annotations: { title: 'List board cards', readOnlyHint: true },
  },
  {
    name: 'project_list',
    description: 'The projects of the board (id, name, folder names; usually one per repository): what `project` of card_create and chat_start takes. Look here before you create something, to pick the project it belongs to.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List projects', readOnlyHint: true },
  },
  {
    name: 'thread_read',
    description: 'Read a card\'s thread: its metadata (title, column, status, agents) and its latest messages, oldest first. Long tool outputs are shortened. Page further back with before_message_id (the lowest #id you got).',
    inputSchema: {
      type: 'object',
      required: ['session_id'],
      properties: {
        session_id: { type: 'string', description: ID_HINT },
        last: { type: 'integer', minimum: 1, maximum: 200, description: 'How many of the latest messages (default 20).' },
        before_message_id: { type: 'integer', minimum: 1, description: 'Only messages older than this message id (paging back).' },
        max_chars: { type: 'integer', minimum: 100, maximum: 20000, description: 'Cut each message after this many characters (default 2000; tool outputs 300).' },
      },
    },
    annotations: { title: 'Read a thread', readOnlyHint: true },
  },
  {
    name: 'card_create',
    description: 'Create a new card (a new chat) on the board and start it with the prompt; it appears in New and moves to Doing once the agent works. With draft=true the card is only created and waits in New until someone starts it (card_move to doing, or thread_send).',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { type: 'string', description: 'The first message for the agent.' },
        title: { type: 'string', description: 'Card title (default: from the prompt).' },
        model: { type: 'string', description: 'Model id, only if a specific one is wanted (default: the profile\'s model).' },
        provider: { type: 'string', description: 'Provider of that model, if needed.' },
        draft: { type: 'boolean', description: 'Only create, do not start (default false).' },
        project: PROJECT_ARG,
      },
    },
    annotations: { title: 'Create a card', destructiveHint: false },
  },
  {
    name: 'thread_send',
    description: 'Send a message into an existing card\'s thread (like typing in the UI). A draft card is started with it. If the agent is busy, the message waits in its queue.',
    inputSchema: {
      type: 'object',
      required: ['session_id', 'text'],
      properties: { session_id: { type: 'string', description: ID_HINT }, text: { type: 'string', description: 'The message.' } },
    },
    annotations: { title: 'Send a message', destructiveHint: false },
  },
  {
    name: 'thread_interrupt',
    description: 'Stop the turn the agent of a card is running right now (like the stop button).',
    inputSchema: { type: 'object', required: ['session_id'], properties: { session_id: { type: 'string', description: ID_HINT } } },
    annotations: { title: 'Interrupt a turn', destructiveHint: false },
  },
  {
    name: 'card_move',
    description: 'Move a card to another column: new, doing, waiting or done; "auto" hands the column back to the board\'s own rules. Done stays until someone writes in the thread again. Moving a draft to doing starts it.',
    inputSchema: {
      type: 'object',
      required: ['session_id', 'column'],
      properties: { session_id: { type: 'string', description: ID_HINT }, column: { type: 'string', enum: [...COLUMNS, 'auto'] } },
    },
    annotations: { title: 'Move a card', destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'card_archive',
    description: 'Archive cards (they leave the board, nothing is deleted; new activity brings a card back) or, with restore=true, put archived cards back. Also works for Chat-tab entries.',
    inputSchema: {
      type: 'object',
      required: ['session_ids'],
      properties: {
        session_ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100, description: 'Card ids (not drafts).' },
        restore: { type: 'boolean', description: 'Restore instead of archive (default false).' },
      },
    },
    annotations: { title: 'Archive or restore cards', destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'card_snooze',
    description: 'Snooze a card (or Chat-tab entry) until a time: it hides and comes back then, or earlier on new activity. Give `until` (ISO date-time or unix seconds) or `minutes`; cancel=true ends a snooze.',
    inputSchema: {
      type: 'object',
      required: ['session_id'],
      properties: {
        session_id: { type: 'string', description: ID_HINT },
        until: { type: 'string', description: 'When it comes back: ISO 8601 (e.g. 2026-12-17T09:00:00+01:00) or unix seconds.' },
        minutes: { type: 'number', minimum: 1, description: 'Or: come back in this many minutes.' },
        cancel: { type: 'boolean', description: 'End the snooze now instead.' },
      },
    },
    annotations: { title: 'Snooze a card', destructiveHint: false },
  },
  {
    name: 'chat_list',
    description: 'List the Chat tab: one-message chats (quick questions), newest first, with their reply counts. They are not board cards.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 20.' } } },
    annotations: { title: 'List Chat-tab chats', readOnlyHint: true },
  },
  {
    name: 'chat_start',
    description: 'Start a new chat in the Chat tab (a quick question that should not become a board card). Read the answer later with thread_read.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' }, model: { type: 'string' }, provider: { type: 'string' }, project: PROJECT_ARG },
    },
    annotations: { title: 'Start a quick chat', destructiveHint: false },
  },
  {
    name: 'agents_list',
    description: 'The agents working for a card: your subagents and agents of other tools it started or steers, with state. Read one with agent_timeline.',
    inputSchema: { type: 'object', required: ['session_id'], properties: { session_id: { type: 'string', description: ID_HINT } } },
    annotations: { title: 'List a card\'s agents', readOnlyHint: true },
  },
  {
    name: 'agent_timeline',
    description: 'Read an agent\'s timeline (its messages and tool calls), latest last. agent_id from agents_list (a full agent id or "hermes:…").',
    inputSchema: {
      type: 'object',
      required: ['agent_id'],
      properties: { agent_id: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Latest entries (default 30).' } },
    },
    annotations: { title: 'Read an agent timeline', readOnlyHint: true },
  },
  {
    name: 'inbox_read',
    description: 'Read the Agentbox inbox: open requests (approvals, questions, agent permissions waiting for a person) and the latest notifications.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Latest notifications (default 20).' },
        unread_only: { type: 'boolean', description: 'Only unread notifications.' },
      },
    },
    annotations: { title: 'Read the inbox', readOnlyHint: true },
  },
  {
    name: 'inbox_dismiss',
    description: 'Clear stale inbox history entries (notifications, past automation reports) so they stop showing in the inbox list. Open requests cannot be dismissed this way — answer or let them expire instead.',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Entry ids to clear (from inbox_read).' },
        all: { type: 'boolean', description: 'Clear every history entry currently visible instead of listing ids.' },
      },
    },
    annotations: { title: 'Dismiss inbox entries', readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'artifact_list',
    description: 'Find files earlier chats delivered (artifacts: MEDIA attachments, previews, linked documents), newest first: name, kind, path, size, the chat and message that produced it. Searches file names, paths, the text of text files and chat titles. Read-only; it lists files, it does not return their content (read a file with your own file tools).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search text (partial words work).' },
        session_id: { type: 'string', description: `Only this chat's artifacts. ${ID_HINT}` },
        kind: { type: 'string', enum: ['image', 'html', 'pdf', 'document', 'table', 'media', 'other'], description: 'Only this kind of file.' },
        all_files: { type: 'boolean', description: 'Also files a chat only mentioned or wrote (source code and the like); default false.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 20.' },
      },
    },
    annotations: { title: 'Find artifacts of chats', readOnlyHint: true },
  },
];

// ---------- formatting ----------
const one = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const cut = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}… [${t.length - n} more chars]` : t; };
const iso = (sec) => (sec ? new Date(sec * 1000).toISOString().replace(/\.\d+Z$/, 'Z') : '');

export function cardLine(c, projects = null) {
  const flags = [
    c.draft && 'draft',
    c.running && 'running',
    c.pending?.length && 'needs-you',
    c.override && 'moved-by-hand',
    c.snoozedUntil && `snoozed-until ${iso(c.snoozedUntil)}`,
    c.archivedAt && 'archived',
    c.agents?.length && `${c.agents.length} agent${c.agents.length > 1 ? 's' : ''}`,
  ].filter(Boolean);
  const project = projects && projectName(projects, c.project);
  return `${c.id} | ${c.column} | ${one(c.title, 80)}${project ? ` | project ${one(project, 60)}` : ''}${flags.length ? ` | ${flags.join(', ')}` : ''} | updated ${iso(c.updatedAt)}${c.activity ? ` | ${one(c.activity, 140)}` : ''}`;
}

const projectName = (projects, id) => projects.find((p) => p.id === (id || 'default'))?.name || null;
/** The projects (ids and names) for the card lines; null when the backend does not tell. */
const projectsOf = async (api) => { try { return (await api('GET', '/api/projects')).projects || null; } catch { return null; } };

function cardHeader(c, projects = null) {
  const lines = [
    `id: ${c.id}`,
    `title: ${c.title}`,
    `column: ${c.column}${c.override ? ' (moved by hand)' : ''}${c.running ? ', running' : ''}`,
    `created: ${iso(c.createdAt)} · updated: ${iso(c.updatedAt)} · messages: ${c.messageCount ?? 0}`,
  ];
  if (projects && projectName(projects, c.project)) lines.push(`project: ${projectName(projects, c.project)}`);
  if (c.quick) lines.push('chat tab: yes (not a board card)');
  if (c.snoozedUntil) lines.push(`snoozed until: ${iso(c.snoozedUntil)}`);
  if (c.archivedAt) lines.push(`archived: ${iso(c.archivedAt)}`);
  if (c.activity) lines.push(`activity: ${one(c.activity, 220)}`);
  for (const p of c.pending || []) lines.push(`waiting for a person: ${p.kind} ${one(p.description || p.command || p.question, 200)}`);
  if (c.agents?.length) lines.push(`agents: ${c.agents.map((a) => `${a.id} (${a.state})`).join(', ')}`);
  return lines.join('\n');
}

function messageLine(m, max) {
  const head = `#${m.id ?? '-'} ${m.role}${m.toolName ? ` ${m.toolName}` : ''} ${iso(m.ts)}`;
  let body;
  if (m.role === 'agent') body = `agent ${m.agent?.action || ''} ${m.agent?.agentId || m.agent?.ref || ''} ${m.agent?.title ? `"${one(m.agent.title, 80)}"` : ''}`.trim();
  else if (m.role === 'event') body = `${m.event?.source ? `[${m.event.source}] ` : ''}${cut(m.text, max)}`;
  else body = cut(m.text, m.role === 'tool' ? Math.min(300, max) : max);
  const extra = [];
  if (m.attachments?.length) extra.push(`attachments: ${m.attachments.map((a) => a.name || a.kind).join(', ')}`);
  if (m.outbox) extra.push(`(${m.outbox.status})`);
  return `${head}\n${body}${extra.length ? `\n${extra.join(' ')}` : ''}`;
}

/** Connected boxes (server/src/boxes/ace.mjs, ADR 0055): listed to chats and to the bot, on a box that has them on. */
export const BOX_TOOLS = [
  {
    name: 'box_list',
    description: 'The Agentboxes of other people the user connected, whether they can be reached, how many questions are left today, and your open questions to them.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List connected boxes', readOnlyHint: true },
  },
  {
    name: 'box_ask',
    description: 'Ask a connected box when a fact or a decision is missing that only somebody over there has. Only when the user wants it, unless your autonomy is "full". It leaves this box and another person reads it: write what a stranger needs to understand it, never passwords, keys or anything private. Returns at once; the answer comes back later by itself, into the card.',
    inputSchema: {
      type: 'object',
      required: ['box', 'question'],
      properties: {
        box: { type: 'string', description: 'Id or name of the box, from box_list.' },
        question: { type: 'string', description: 'One complete question; they know nothing of this chat.' },
        kind: { type: 'string', enum: ['question', 'decision'], description: '"decision" when you need a yes or a no from a person. Default: question.' },
        card_id: { type: 'string', description: 'The card you are working in: the answer continues there.' },
        reply_to: { type: 'string', description: 'Id of an open question of yours: goes on in it, for example when they asked back.' },
      },
    },
    annotations: { title: 'Ask a connected box', destructiveHint: false, openWorldHint: true },
  },
];

/**
 * The system bot's local Hermes administration (ADR 0037): listed only to the bot's token (GET /api/mcp/info),
 * reached only with it (BOT_SCOPE in mcp-access.mjs). Every change is logged by the backend with before/after and
 * an undo; with autonomy "normal" changes need the user's word.
 */
const PROFILE_ARG = { type: 'string', enum: ['served', 'own'], description: 'served = the user\'s profile this board serves (default); own = your own profile.' };
export const ADMIN_TOOLS = [
  {
    name: 'hermes_cron_list',
    description: 'List the cron jobs (scheduled tasks): id, name, state, schedule, delivery target, last status and errors (also delivery errors).',
    inputSchema: { type: 'object', properties: { profile: PROFILE_ARG } },
    annotations: { title: 'List cron jobs', readOnlyHint: true },
  },
  {
    name: 'hermes_cron_update',
    description: 'Change one cron job: pause, resume, edit (deliver, schedule, name) or remove. Logged with before/after; undo is possible (a removed job is created again with a new id).',
    inputSchema: {
      type: 'object',
      required: ['job_id', 'op'],
      properties: {
        job_id: { type: 'string' },
        op: { type: 'string', enum: ['pause', 'resume', 'edit', 'remove'] },
        deliver: { type: 'string', description: 'edit: the new delivery target (e.g. local, or a connected platform).' },
        schedule: { type: 'string', description: 'edit: the new schedule.' },
        name: { type: 'string', description: 'edit: the new name.' },
        profile: PROFILE_ARG,
      },
    },
    annotations: { title: 'Change a cron job', destructiveHint: false },
  },
  {
    name: 'hermes_config',
    description: 'Read (op get) or change (op set / unset) one key of a profile\'s config.yaml, e.g. model.default or display.skin. Keys holding credentials and your own guardrails (approvals, disabled toolsets, your MCP servers) are refused.',
    inputSchema: {
      type: 'object',
      required: ['key'],
      properties: { op: { type: 'string', enum: ['get', 'set', 'unset'] }, key: { type: 'string' }, value: { type: ['string', 'number', 'boolean'] }, profile: PROFILE_ARG },
    },
    annotations: { title: 'Agent config', destructiveHint: false },
  },
  {
    name: 'hermes_plugin',
    description: 'Switch an agent plugin on or off.',
    inputSchema: { type: 'object', required: ['name', 'enabled'], properties: { name: { type: 'string' }, enabled: { type: 'boolean' }, profile: PROFILE_ARG } },
    annotations: { title: 'Plugin on/off', destructiveHint: false },
  },
  {
    name: 'hermes_mcp_server',
    description: 'Switch an MCP server entry of the user\'s profile on or off (your own MCP servers are your data sources: the user grants them in Settings).',
    inputSchema: { type: 'object', required: ['name', 'enabled'], properties: { name: { type: 'string' }, enabled: { type: 'boolean' } } },
    annotations: { title: 'MCP server on/off', destructiveHint: false },
  },
  // A question to a hidden helper (server/src/ace-consult.mjs, ADR 0043).
  {
    name: 'agent_ask',
    description: 'Ask another profile a question in the background when a fact is missing that you cannot look up yourself. Nobody sees a card or a chat; the helper only reads (a write waits for the user\'s approval). Returns at once: end your run, the answer wakes you with your context. One question per run.',
    inputSchema: {
      type: 'object',
      required: ['question'],
      properties: {
        question: { type: 'string', description: 'One complete question; the helper knows nothing of your run.' },
        profile: { type: 'string', description: 'Profile to ask, from agent_list (default: the profile this board serves).' },
        context: { type: 'string', description: 'What the helper needs to know, and what you want to do with the answer (you get it back with the answer).' },
        card_id: { type: 'string', description: 'The card it is about (default: the one of your run).' },
        project: PROJECT_ARG,
      },
    },
    annotations: { title: 'Ask a helper', destructiveHint: false },
  },
  {
    name: 'agent_list',
    description: 'Whom agent_ask can ask (profiles with their description), your open questions and how many are left today. Not the agents of a card: that is agents_list.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List helpers', readOnlyHint: true },
  },
  // 0.12.1: Agentbox itself (server/src/agentbox-admin.mjs).
  {
    name: 'agentbox_settings',
    description: 'Read (op get) or change (op set) one Agentbox setting, e.g. models.chat (the default model for new chats: {"model": "…", "provider": "…"} or null). Your own settings (switch, autonomy, limits, your model) are the user\'s and refused.',
    inputSchema: { type: 'object', properties: { op: { type: 'string', enum: ['get', 'set'] }, key: { type: 'string' }, value: { type: ['object', 'string', 'number', 'boolean', 'null'] } } },
    annotations: { title: 'Agentbox settings', destructiveHint: false },
  },
  {
    name: 'agentbox_plugin',
    description: 'List Agentbox plugins (op list), or switch one on/off and change its settings (op set). Secrets and consent to capabilities stay the user\'s: a plugin that needs consent stays off.',
    inputSchema: { type: 'object', properties: { op: { type: 'string', enum: ['list', 'set'] }, id: { type: 'string' }, enabled: { type: 'boolean' }, settings: { type: 'object', description: 'setting key → value (no secrets)' } } },
    annotations: { title: 'Agentbox plugins', destructiveHint: false },
  },
  {
    name: 'agentbox_skill',
    description: 'The skills of the user\'s profile: list, read, enable, disable, edit (files: {"SKILL.md": "…"}) or delete (a backup is kept; undo restores it). Logged with before/after.',
    inputSchema: { type: 'object', properties: { op: { type: 'string', enum: ['list', 'read', 'enable', 'disable', 'edit', 'delete'] }, name: { type: 'string' }, files: { type: 'object', description: 'edit: file path → new text (null removes the file)' } } },
    annotations: { title: 'Skills of the user\'s profile', destructiveHint: true },
  },
];

const changeText = (r) => `${r.change} ${r.target}: ${JSON.stringify(r.before)} → ${JSON.stringify(r.after)}${r.undoable ? ' (undo in Settings → Ace)' : ''}`;

// ---------- the tools ----------
const str = (v, name) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} is required`); return v.trim(); };
const enc = encodeURIComponent;

function parseWhen({ until, minutes }) {
  if (minutes != null) {
    const m = Number(minutes);
    if (!(m > 0)) throw new Error('minutes must be positive');
    return Math.round(Date.now() / 1000 + m * 60);
  }
  if (until == null || until === '') throw new Error('give until or minutes');
  if (/^\d+(\.\d+)?$/.test(String(until).trim())) return Number(until);
  const ms = Date.parse(String(until));
  if (!Number.isFinite(ms)) throw new Error(`until is not a date: ${until}`);
  return Math.round(ms / 1000);
}

/**
 * Runs a tool. `api(method, path, body?)` calls the backend and resolves with the JSON body (throws on errors).
 * Returns the text for the chat.
 */
export async function runTool(name, args, api) {
  args ||= {};
  switch (name) {
    case 'board_list': {
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 200);
      const archived = args.archived || 'exclude';
      let cards;
      if (args.query && String(args.query).trim()) {
        const r = await api('GET', `/api/search?q=${enc(String(args.query).trim())}${archived !== 'exclude' ? '&archived=1' : ''}`);
        const seen = new Set();
        cards = [...r.title, ...r.content].map((h) => h.session).filter((c) => c && !seen.has(c.id) && seen.add(c.id));
        cards = cards.filter((c) => !c.quick);
        if (archived === 'only') cards = cards.filter((c) => c.archived || c.archivedAt);
        if (archived === 'exclude') cards = cards.filter((c) => !c.archived && !c.archivedAt);
      } else {
        cards = [];
        if (archived !== 'only') cards.push(...(await api('GET', `/api/sessions?limit=200${args.system ? '&system=1' : ''}`)).sessions);
        if (archived !== 'exclude') cards.push(...(await api('GET', `/api/board/archive?limit=${Math.min(limit * 2, 500)}`)).sessions.map((c) => ({ archivedAt: c.archivedAt || 1, ...c })));
      }
      if (!args.system) cards = cards.filter((c) => !c.system);
      if (!args.snoozed) cards = cards.filter((c) => !c.snoozedUntil);
      if (args.column) cards = cards.filter((c) => c.column === args.column);
      cards.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const total = cards.length;
      cards = cards.slice(0, limit);
      if (!cards.length) return 'No cards match.';
      const projects = await projectsOf(api);
      return `${cards.length}${total > cards.length ? ` of ${total}` : ''} card(s), newest first. Fields: id | column | title${projects ? ' | project' : ''} | flags | updated | activity\n${cards.map((c) => cardLine(c, projects)).join('\n')}`;
    }
    case 'project_list': {
      const r = await api('GET', '/api/projects');
      return `${r.projects.length} project(s). Fields: id | name | folders\n${r.projects.map((p) => `${p.id} | ${p.name}${p.id === r.default ? ' (your default)' : ''} | ${p.folders?.join(', ') || '-'}`).join('\n')}${r.default && !r.projects.some((p) => p.id === r.default) ? `\nYour default project (${r.default}) does not exist any more: name one, and tell the user to choose another in Settings.` : ''}`;
    }
    case 'thread_read': {
      const id = str(args.session_id, 'session_id');
      const last = Math.min(Math.max(Number(args.last) || 20, 1), 200);
      const max = Math.min(Math.max(Number(args.max_chars) || 2000, 100), 20000);
      const r = await api('GET', `/api/sessions/${enc(id)}`);
      let msgs;
      let hasMore;
      if (args.before_message_id) {
        const p = await api('GET', `/api/sessions/${enc(id)}/messages?before=${Number(args.before_message_id)}&limit=${last}`);
        msgs = p.messages; hasMore = p.hasMore;
      } else {
        msgs = r.messages; hasMore = r.hasMore;
        // The first window is the latest 60; page back for more.
        while (msgs.length < last && hasMore) {
          const oldest = msgs.find((m) => m.id != null)?.id;
          if (!oldest) break;
          const p = await api('GET', `/api/sessions/${enc(id)}/messages?before=${oldest}&limit=${Math.min(last - msgs.length, 200)}`);
          msgs = [...p.messages, ...msgs]; hasMore = p.hasMore;
        }
      }
      const shown = msgs.slice(-last);
      const older = hasMore || shown.length < msgs.length;
      const lowest = shown.find((m) => m.id != null)?.id;
      return `${cardHeader(r.session, await projectsOf(api))}\n\n${shown.length} message(s)${older && lowest ? `; older ones exist (before_message_id=${lowest})` : ''}:\n\n${shown.map((m) => messageLine(m, max)).join('\n\n')}`;
    }
    case 'card_create': {
      const prompt = str(args.prompt, 'prompt');
      const body = { text: prompt, ...(args.title ? { title: String(args.title) } : {}), ...(args.model ? { model: String(args.model) } : {}), ...(args.provider ? { provider: String(args.provider) } : {}), ...(args.draft ? { draft: true } : {}), ...(args.project != null ? { project: String(args.project) } : {}) };
      const { session } = await api('POST', '/api/sessions', body);
      if (!session) throw new Error('the card was not created');
      const projects = await projectsOf(api);
      // The folder decides (ADR 0038): with overlapping folders a card can end up in another project than asked for.
      const got = projectName(projects || [], session.project);
      const want = String(args.project ?? '').trim().toLowerCase();
      const other = want && got && ![got.toLowerCase(), String(session.project || 'default').toLowerCase()].includes(want);
      return `${args.draft ? 'Created (not started)' : 'Created and started'}: ${cardLine(session, projects)}${other ? `\nNote: the board shows it under "${got}", because that project owns the folder it runs in.` : ''}`;
    }
    case 'thread_send': {
      const id = str(args.session_id, 'session_id');
      const { session } = await api('POST', `/api/sessions/${enc(id)}/messages`, { text: str(args.text, 'text') });
      return `Sent.${session ? ` ${cardLine(session)}` : ''}`;
    }
    case 'thread_interrupt': {
      const id = str(args.session_id, 'session_id');
      await api('POST', `/api/sessions/${enc(id)}/interrupt`, {});
      return `Interrupt sent to ${id}.`;
    }
    case 'card_move': {
      const id = str(args.session_id, 'session_id');
      const column = str(args.column, 'column');
      if (![...COLUMNS, 'auto'].includes(column)) throw new Error(`column must be one of ${[...COLUMNS, 'auto'].join(', ')}`);
      const r = await api('POST', `/api/sessions/${enc(id)}/column`, { column });
      if (!r.session) throw new Error('card not found');
      return `${r.replaced ? `Started draft ${r.replaced}. ` : ''}${cardLine(r.session)}`;
    }
    case 'card_archive': {
      const ids = Array.isArray(args.session_ids) ? args.session_ids.map(String).filter(Boolean) : [];
      if (!ids.length) throw new Error('session_ids is required');
      const lines = [];
      for (const id of ids.slice(0, 100)) {
        try {
          const r = await api(args.restore ? 'DELETE' : 'PUT', `/api/sessions/${enc(id)}/archive`, {});
          lines.push(`${args.restore ? 'restored' : 'archived'}: ${cardLine(r.session)}`);
        } catch (err) { lines.push(`${id}: ${err.message}`); }
      }
      return lines.join('\n');
    }
    case 'card_snooze': {
      const id = str(args.session_id, 'session_id');
      if (args.cancel) {
        const r = await api('DELETE', `/api/sessions/${enc(id)}/snooze`);
        return `Snooze ended: ${cardLine(r.session)}`;
      }
      const until = parseWhen(args);
      const r = await api('PUT', `/api/sessions/${enc(id)}/snooze`, { until });
      return `Snoozed until ${iso(until)}: ${cardLine(r.session)}`;
    }
    case 'chat_list': {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100);
      const r = await api('GET', `/api/quick?limit=${limit}`);
      if (!r.items.length) return 'The Chat tab is empty.';
      return `${r.items.length} chat(s), newest first (profile ${r.profile?.label || r.profile?.id || '?'}). Fields: id | status | message | replies\n${r.items.map((it) => `${it.id} | ${it.running ? 'running' : it.archivedAt ? 'archived' : it.snoozedUntil ? 'snoozed' : 'idle'} | ${one(it.message?.text, 120)} | ${it.replies} repl${it.replies === 1 ? 'y' : 'ies'}${it.lastReplyAt ? `, last ${iso(it.lastReplyAt)}` : ''}`).join('\n')}`;
    }
    case 'chat_start': {
      const text = str(args.text, 'text');
      const { item } = await api('POST', '/api/quick', { text, ...(args.model ? { model: String(args.model) } : {}), ...(args.provider ? { provider: String(args.provider) } : {}), ...(args.project != null ? { project: String(args.project) } : {}) });
      return `Started chat ${item.id} in the Chat tab. Read the answer with thread_read(session_id="${item.id}").`;
    }
    case 'agents_list': {
      const id = str(args.session_id, 'session_id');
      const r = await api('GET', `/api/sessions/${enc(id)}/agents`);
      const down = (r.sources || []).filter((x) => !x.connected).map((x) => x.label);
      if (!r.agents?.length) return `No agents linked to ${id}.${down.length ? ` (${down.join(', ')} not connected; its agents are not known right now.)` : ''}`;
      return `${r.agents.length} agent(s). Fields: id | provider | state | title | relation\n${r.agents.map((a) => `${a.id} | ${a.providerLabel || a.provider || '?'} | ${a.state || a.status || '?'} | ${one(a.title, 80)} | ${a.rel || ''}${a.pendingPermissions?.length ? ' | needs permission' : ''}`).join('\n')}`;
    }
    case 'agent_timeline': {
      const id = str(args.agent_id, 'agent_id');
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 200);
      const p = `/api/agents/${enc(/^hermes:/i.test(id) ? id : id.toLowerCase())}/timeline?limit=${limit}`;
      const r = await api('GET', p);
      const items = (r.items || []).slice(-limit);
      const a = r.agent || {};
      return `agent ${a.id || id}${a.title ? ` "${one(a.title, 80)}"` : ''} · ${a.state || a.status || '?'}${r.hasOlder ? ' · older entries exist' : ''}\n\n${items.map((it) => `${it.role}${it.toolName ? ` ${it.toolName}` : ''} ${iso(it.ts)}: ${it.role === 'todo' ? (it.todos || []).map((t) => `[${t.done ? 'x' : ' '}] ${t.text}`).join('; ') : cut(it.summary || it.text, it.role === 'tool' ? 300 : 2000)}`).join('\n') || '(empty)'}`;
    }
    case 'artifact_list': {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100);
      const qs = new URLSearchParams({ limit: String(limit) });
      if (args.query && String(args.query).trim()) qs.set('q', String(args.query).trim());
      if (args.session_id) qs.set('session', String(args.session_id));
      if (args.kind) qs.set('kind', String(args.kind));
      if (args.all_files) qs.set('scope', 'all');
      const r = await api('GET', `/api/artifacts?${qs}`);
      const building = r.index?.state === 'building' ? `\n(The index is still being built: ${r.index.scanned} of ${r.index.total} messages read; more may follow.)` : '';
      if (!r.items.length) return `No artifacts match.${building}`;
      const lines = r.items.map((a) => {
        const c = a.chats?.[0];
        return `${a.name} | ${a.kind} | ${a.status === 'missing' ? 'MISSING' : a.size != null ? `${a.size} B` : ''} | ${a.path} | ${c ? `${c.id} #${c.msgId} "${one(c.title, 60)}"${a.chatCount > 1 ? ` (+${a.chatCount - 1} more chats)` : ''}` : ''} | ${iso(a.at)}`;
      });
      return `${r.items.length} of ${r.counts?.all ?? r.items.length} artifact(s), newest first. Fields: name | kind | size | path | chat #message "title" | when${building}\n${lines.join('\n')}`;
    }
    case 'inbox_read': {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 200);
      const r = await api('GET', '/api/inbox');
      const open = (r.open || []).map((o) => `OPEN ${o.kind} | ${o.sessionId || o.agentId || ''} | ${one(o.title, 80)} | ${one(o.prompt?.description || o.prompt?.command || o.prompt?.question || o.text || '', 160)}`);
      let items = r.items || [];
      if (args.unread_only) items = items.filter((i) => !i.read);
      items = items.slice(0, limit).map((i) => `${i.read ? '' : '[unread] '}${iso(i.at)} | ${i.group || i.source || i.kind || ''} | ${one(i.title, 100)}${i.sessionId ? ` | ${i.sessionId}` : ''}${i.text ? ` | ${one(i.text, 160)}` : ''}`);
      return `${open.length} open request(s), ${r.unread ?? 0} unread.\n${[...open, ...items].join('\n') || '(nothing)'}`;
    }
    case 'inbox_dismiss': {
      const ids = args.all ? 'all' : Array.isArray(args.ids) ? args.ids.map(String) : [];
      if (ids !== 'all' && !ids.length) throw new Error('inbox_dismiss: pass ids (from inbox_read) or all=true');
      const r = await api('POST', '/api/inbox/dismiss', { ids });
      return `dismissed ${r.removed.length} entr${r.removed.length === 1 ? 'y' : 'ies'}, ${r.unread} unread remaining.`;
    }
    case 'hermes_cron_list': {
      const r = await api('GET', `/api/admin/hermes/cron${args.profile === 'own' ? '?profile=own' : ''}`);
      if (!r.jobs.length) return `No cron jobs in the ${r.profile} profile.`;
      return `${r.jobs.length} cron job(s) (${r.profile} profile). Fields: id | name | state | schedule | deliver | last | errors\n${r.jobs.map((j) => `${j.id} | ${j.name || '-'} | ${j.paused ? 'paused' : j.state || (j.enabled ? 'active' : 'off')} | ${j.schedule || '?'} | ${j.deliver || '-'} | ${j.lastStatus || '-'} | ${[j.lastError, j.lastDeliveryError && `delivery: ${j.lastDeliveryError}`].filter(Boolean).map((x) => one(x, 160)).join('; ') || '-'}`).join('\n')}`;
    }
    case 'hermes_cron_update': {
      const id = str(args.job_id, 'job_id');
      const r = await api('POST', `/api/admin/hermes/cron/${enc(id)}`, { op: str(args.op, 'op'), ...(args.deliver != null ? { deliver: String(args.deliver) } : {}), ...(args.schedule != null ? { schedule: String(args.schedule) } : {}), ...(args.name != null ? { name: String(args.name) } : {}), profile: args.profile === 'own' ? 'own' : 'served' });
      return changeText(r);
    }
    case 'hermes_config': {
      const key = str(args.key, 'key');
      const profile = args.profile === 'own' ? 'own' : 'served';
      if (!args.op || args.op === 'get') {
        const r = await api('GET', `/api/admin/hermes/config?key=${enc(key)}&profile=${profile}`);
        return `${key} (${profile}) = ${JSON.stringify(r.value)}`;
      }
      return changeText(await api('POST', '/api/admin/hermes/config', { op: args.op, key, value: args.value, profile }));
    }
    case 'hermes_plugin':
      return changeText(await api('POST', `/api/admin/hermes/plugins/${enc(str(args.name, 'name'))}`, { enabled: args.enabled !== false, profile: args.profile === 'own' ? 'own' : 'served' }));
    case 'hermes_mcp_server':
      return changeText(await api('POST', `/api/admin/hermes/mcp/${enc(str(args.name, 'name'))}`, { enabled: args.enabled !== false }));
    case 'agent_ask': {
      const r = await api('POST', '/api/consults', { question: str(args.question, 'question'), ...(args.profile ? { profile: String(args.profile) } : {}), ...(args.context ? { context: String(args.context) } : {}), ...(args.card_id ? { cardId: String(args.card_id) } : {}), ...(args.project != null ? { project: String(args.project) } : {}) });
      return `Asked ${r.profile} (consult ${r.id}, project ${r.project}). Do not wait for it: end this run, the answer wakes you with your question and context.`;
    }
    case 'agent_list': {
      const r = await api('GET', '/api/consults');
      return `${r.recipients.length} profile(s) you can ask. Fields: name | description\n${r.recipients.map((x) => `${x.name}${x.name === r.default ? ' (default)' : ''} | ${one(x.description || x.title || '-', 200)}`).join('\n')}\nOpen questions: ${r.open.map((x) => `${x.id} to ${x.profile} (${x.status}): ${one(x.question, 120)}`).join('; ') || 'none'}\nLeft: ${r.left.today} today, ${r.left.parallel} at the same time.`;
    }
    case 'box_list': {
      const r = await api('GET', '/api/boxes/ace');
      if (!r.boxes.length) return 'No connected boxes. The user connects one in Settings.';
      return `${r.boxes.length} connected box(es). Fields: id | name | person | reachable | questions left today\n${r.boxes.map((x) => `${x.id} | ${one(x.name, 80)} | ${one(x.person || '-', 80)} | ${x.outdated ? 'needs an update first' : x.online === false ? 'offline' : 'yes'} | ${x.left}`).join('\n')}\nOpen questions: ${r.open.map((x) => `${x.id} to ${one(x.box, 80)} (${x.state}): ${one(x.question, 120)}`).join('; ') || 'none'}`;
    }
    case 'box_ask': {
      const text = (key) => (args[key] ? { [key]: String(args[key]) } : {});
      const r = await api('POST', '/api/boxes/ace', { box: str(args.box, 'box'), question: str(args.question, 'question'), ...text('kind'), ...text('card_id'), ...text('reply_to') });
      return `Asked ${r.box} (question ${r.id}). ${r.next}`;
    }
    case 'agentbox_settings': {
      if (!args.op || args.op === 'get') {
        const r = await api('GET', `/api/admin/agentbox/settings${args.key ? `?key=${enc(String(args.key))}` : ''}`);
        return args.key ? `${args.key} = ${JSON.stringify(r.value)}` : `Agentbox settings: ${JSON.stringify(r.models)}; you may change: ${r.changeable.join(', ')}`;
      }
      return changeText(await api('POST', '/api/admin/agentbox/settings', { key: str(args.key, 'key'), value: args.value ?? null }));
    }
    case 'agentbox_plugin': {
      if (!args.op || args.op === 'list') {
        const r = await api('GET', '/api/admin/agentbox/plugins');
        if (!r.enabled) return 'Plugins are off on this backend.';
        if (!r.plugins.length) return 'No plugins installed.';
        return `${r.plugins.length} plugin(s). Fields: id | name | on | state | settings | needs consent\n${r.plugins.map((x) => `${x.id} | ${x.name} | ${x.enabled ? 'on' : 'off'} | ${x.state || '-'} | ${one(JSON.stringify(x.settings), 200)} | ${x.needsConsent.join(', ') || '-'}`).join('\n')}`;
      }
      return changeText(await api('POST', `/api/admin/agentbox/plugins/${enc(str(args.id, 'id'))}`, { ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}), ...(args.settings ? { settings: args.settings } : {}) }));
    }
    case 'agentbox_skill': {
      if (!args.op || args.op === 'list') {
        const r = await api('GET', '/api/admin/agentbox/skills');
        return `${r.skills.length} skill(s) of the user's profile. Fields: name | on | category | description\n${r.skills.map((x) => `${x.name} | ${x.enabled ? 'on' : 'off'} | ${x.category || '-'} | ${one(x.description, 120)}`).join('\n')}`;
      }
      const name = str(args.name, 'name');
      if (args.op === 'read') { const r = await api('GET', `/api/admin/agentbox/skills/${enc(name)}`); return `${name} (${r.enabled === false ? 'off' : 'on'}), files: ${(r.files || []).map((f) => f.path).join(', ')}\n\n${r.skillMd || ''}`; }
      return changeText(await api('POST', `/api/admin/agentbox/skills/${enc(name)}`, { op: args.op, ...(args.files ? { files: args.files } : {}) }));
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

/** The MCP server over `api`. `watchMs`: how often it looks whether its tools changed, and then tells the client. */
export function createMcpServer({ api, version = '0.0.0', watchMs = 0 }) {
  const server = new Server({ name: 'agentbox-ui', version }, { capabilities: { tools: { listChanged: true } }, instructions: INSTRUCTIONS });
  // The bot's token gets its Hermes administration tools too, a box with connected boxes theirs. A backend that is not
  // up right now changes nothing.
  let info = {};
  let listed = null;
  const look = async () => {
    info = await api('GET', '/api/mcp/info').catch(() => info);
    return `${!!info.boxes} ${!!info.bot}`;
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    listed = await look();
    return { tools: [...TOOLS, ...(info.boxes ? BOX_TOOLS : []), ...(info.bot ? ADMIN_TOOLS : [])] };
  });
  if (watchMs) {
    const timer = setInterval(async () => {
      if (listed === null) return;
      const now = await look();
      if (now === listed) return;
      listed = now;
      await server.sendToolListChanged().catch(() => {});
    }, watchMs);
    timer.unref();
    server.onclose = () => clearInterval(timer);
  }
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    try {
      return { content: [{ type: 'text', text: await runTool(name, args, api) }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: `Error: ${err.message}` }] };
    }
  });
  return server;
}

/**
 * fetch-based client of the backend for the MCP process. `target()` says where the backend is and its token
 * ({ url, token }); asked on every call, so a backend that starts (or moves) later is found.
 */
export function backendApi({ target, fetchImpl = fetch }) {
  return async (method, p, body) => {
    const { url, token } = target();
    const base = url.replace(/\/$/, '');
    let res;
    try {
      res = await fetchImpl(`${base}${p}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      throw new Error(`Agentbox backend not reachable at ${base} (${err.cause?.code || err.message})`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
    return data;
  };
}

/** `agentbox-ui mcp`: stdio until the client closes. */
export async function runStdio({ target, version }) {
  const server = createMcpServer({ api: backendApi({ target }), version, watchMs: 15e3 });
  await server.connect(new StdioServerTransport());
}
