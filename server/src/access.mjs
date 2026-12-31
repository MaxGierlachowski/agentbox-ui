// What people may do here (docs/decisions/0053-people-and-rights.md): one table over every route and every live event.
// Only on a box with people (AGENTBOX_UI_MEMBERS=1); without it there is one person, who may do everything. A route
// that is not in the table is a 404 for people, and test/access.test.mjs fails.
//
// [method, path, access, rule]. access: shared/rights.ts. In a path `:card`, `:agent`, `:post`, `:media` name what the
// rule looks at, `:x` is anything else. A rule needs the card's project to be one of the person's, and
//   see      nothing more
//   change   move, archive, stop, label: own cards, or cards.all
//   answer   approvals and questions: own cards, or cards.all
// What belongs to no card needs cards.all and every project, unless the route is only read (then every project).
import { allows, can, mayAnswer, mayChangeCard, seesProject } from '../../shared/rights.ts';

const ACE = { any: ['ace.manage', 'ai.manage'] };
const RELEASE = { any: ['approvals.answer', 'boxes.connect'] };
export const ROUTES = [
  // for everybody in the team
  ['GET', '/api/health', 'everyone'],
  ['GET', '/api/events', 'everyone'],
  ['GET', '/api/remote', 'everyone'],
  ['POST', '/api/logout', 'everyone'],
  ['GET', '/api/people/prefs', 'everyone'],
  ['POST', '/api/people/prefs', 'everyone'],
  ['GET', '/api/push', 'everyone'],
  ['POST', '/api/push/:x', 'everyone'],

  // cards and chats
  ['GET', '/api/sessions', 'board.view'],
  ['POST', '/api/sessions', 'cards.create'],
  ['GET', '/api/sessions/:card', 'board.view', 'see'],
  ['GET', '/api/sessions/:card/messages', 'board.view', 'see'],
  ['GET', '/api/speech', 'board.view'],
  ['POST', '/api/sessions/:card/speech', 'board.view', 'see'],
  ['POST', '/api/sessions/:card/messages', 'cards.write', 'see'],
  ['GET', '/api/sessions/:card/history', 'board.view', 'see'],
  ['POST', '/api/sessions/:card/assign', 'board.view', 'see'], // mayAssign, in the route: it needs to know to whom
  ['POST', '/api/sessions/:card/column', 'board.view', 'change'],
  ['PUT', '/api/sessions/:card/archive', 'board.view', 'change'],
  ['DELETE', '/api/sessions/:card/archive', 'board.view', 'change'],
  ['PUT', '/api/sessions/:card/snooze', 'board.view', 'change'],
  ['DELETE', '/api/sessions/:card/snooze', 'board.view', 'change'],
  ['PUT', '/api/sessions/:card/label', 'board.view', 'change'],
  ['POST', '/api/sessions/:card/interrupt', 'board.view', 'change'],
  ['POST', '/api/sessions/:card/respond', 'approvals.answer', 'answer'],
  ['GET', '/api/sessions/:card/commands', 'ace.manage', 'see'], // what isCommand (below) lets through
  ['GET', '/api/sessions/:card/agents', 'board.view', 'see'],
  ['POST', '/api/sessions/:card/agents', 'cards.all', 'change'],
  ['DELETE', '/api/sessions/:card/agents/:x', 'board.view', 'change'],
  ['GET', '/api/sessions/:card/file', 'files.view', 'see'],
  ['GET', '/api/sessions/:card/file/text', 'files.view', 'see'],
  ['DELETE', '/api/outbox/:x', 'cards.write'], // whose message it is: in the route
  ['POST', '/api/outbox/:x/retry', 'cards.write'],
  ['GET', '/api/board/archive', 'board.view'],
  ['POST', '/api/board/archive', 'cards.own'], // each card on its own, in the route
  ['POST', '/api/board/restore', 'cards.own'],
  ['GET', '/api/search', 'board.view'],
  ['GET', '/api/quick', 'board.view'],
  ['POST', '/api/quick', 'cards.create'],
  ['PUT', '/api/quick/:card/archive', 'board.view', 'change'],
  ['DELETE', '/api/quick/:card/archive', 'board.view', 'change'],
  ['PUT', '/api/quick/:card/snooze', 'board.view', 'change'],
  ['DELETE', '/api/quick/:card/snooze', 'board.view', 'change'],
  ['GET', '/api/transcribe', { any: ['cards.create', 'cards.write'] }],
  ['POST', '/api/transcribe', { any: ['cards.create', 'cards.write'] }],
  ['GET', '/api/models', { any: ['cards.create', 'ai.manage', 'ace.manage'] }],
  ['GET', '/api/agent-workspaces', { all: ['cards.create', 'cards.all'] }, 'change'],
  ['POST', '/api/agent-workspaces', { all: ['cards.create', 'cards.all'] }, 'change'],
  ['GET', '/api/agents', 'cards.all', 'change'], // agents outside every chat
  ['GET', '/api/agents/:agent/timeline', 'board.view', 'see'],
  ['POST', '/api/agents/:agent/permissions/:x', 'approvals.answer', 'answer'],
  ['GET', '/api/kanban/stats', 'board.view'],
  ['GET', '/api/kanban/routines', 'board.view'],
  ['GET', '/api/kanban/active', 'board.view'],

  // inbox
  ['GET', '/api/inbox', 'board.view'],
  ['POST', '/api/inbox/read', 'board.view'],
  ['POST', '/api/inbox/dismiss', 'board.view'], // each entry on its own, in the route: cards.own, or it is for this person alone
  ['POST', '/api/inbox/:x/ask-again', 'approvals.answer', 'answer'],
  ['POST', '/api/notify', 'automations.manage'],

  // connected boxes (ADR 0055). Whose question it is, and who is in charge of the connection: in the routes.
  ['GET', '/api/boxes', 'board.view'],
  ['GET', '/api/boxes/ace', 'nobody'], // Ace's tools
  ['POST', '/api/boxes/ace', 'nobody'],
  ['GET', '/api/boxes/:x/questions', 'board.view'],
  ['POST', '/api/boxes/:x/questions', 'cards.write'],
  ['GET', '/api/boxes/questions', 'board.view'], // of one card
  ['GET', '/api/boxes/questions/:x', 'board.view'],
  ['POST', '/api/boxes/questions/:x/messages', 'cards.write'],
  ['POST', '/api/boxes/questions/:x/answer', 'approvals.answer'],
  ['POST', '/api/boxes/questions/:x/cancel', 'cards.write'],
  ['GET', '/api/boxes/:x/released', RELEASE],
  ['POST', '/api/boxes/:x/released', RELEASE],
  ['PATCH', '/api/boxes/:x/released/:x', RELEASE],
  ['DELETE', '/api/boxes/:x/released/:x', RELEASE],

  // files
  ['GET', '/api/artifacts', 'files.view'],
  ['GET', '/api/media/:media/:x', 'board.view', 'see'], // what people attached is part of the chat
  ['GET', '/api/file', 'files.view'],
  ['GET', '/api/hermes-file', 'files.view'],

  // projects and labels
  ['GET', '/api/projects', 'board.view'],
  ['POST', '/api/projects', 'projects.manage'],
  ['PATCH', '/api/projects/:x', 'projects.manage'],
  ['DELETE', '/api/projects/:x', 'projects.manage'],
  ['POST', '/api/projects/:x/join', 'projects.manage'],
  ['POST', '/api/projects/:x/split', 'projects.manage'],
  ['POST', '/api/labels', 'projects.manage'],
  ['PATCH', '/api/labels/:x', 'projects.manage'],
  ['DELETE', '/api/labels/:x', 'projects.manage'],

  // Ace
  ['GET', '/api/settings', ACE],
  ['PUT', '/api/settings', ACE], // the model: ai.manage, the rest: ace.manage, in the route
  ['GET', '/api/memory', 'ace.manage'],
  ['POST', '/api/memory', 'ace.manage'],
  ['GET', '/api/feedback', 'ace.manage'],
  ['GET', '/api/system-bot', 'ace.manage'],
  ['GET', '/api/system-bot/sources', 'ace.manage'],
  ['PUT', '/api/system-bot/sources/:x', 'ace.manage'],
  ['POST', '/api/system-bot/sources/:x/tools', 'ace.manage'],
  ['PUT', '/api/system-bot/sources/:x/overrides', 'ace.manage'],
  ['PUT', '/api/system-bot/sources/:x/trust', 'ace.manage'],
  ['GET', '/api/system-bot/sources-recommended', 'ace.manage'],
  ['POST', '/api/system-bot/sources-recommended', 'ace.manage'],
  ['DELETE', '/api/system-bot/migration-note', 'ace.manage'],
  ['PUT', '/api/system-bot/rules', 'ace.manage'],
  ['DELETE', '/api/system-bot/rules/:x', 'ace.manage'],
  ['POST', '/api/system-bot/posts', 'ace.manage'],
  ['GET', '/api/system-bot/posts/:x', 'ace.manage'],
  ['POST', '/api/system-bot/posts/:card/:x', 'board.view', 'see'], // by what the button does, in the route
  ['POST', '/api/system-bot/posts/:card/:x/:x', 'board.view', 'see'],
  ['POST', '/api/system-bot/pending/:x', 'ace.manage'],
  ['DELETE', '/api/system-bot/pending/:x', 'ace.manage'],
  ['GET', '/api/system-bot/skills/:x', 'ace.manage'],
  ['PUT', '/api/system-bot/skills/:x', 'ace.manage'],
  ['DELETE', '/api/system-bot/skills/:x', 'ace.manage'],
  ['DELETE', '/api/system-bot/memory/:x', 'ace.manage'],
  ['POST', '/api/system-bot/actions/:x/undo', 'ace.manage'],
  ['GET', '/api/hermes/profiles', ACE],
  ['POST', '/api/hermes/profiles', 'ace.manage'],
  ['GET', '/api/hermes/profiles/backups', 'ace.manage'],
  ['PATCH', '/api/hermes/profiles/:x', 'ace.manage'],
  ['DELETE', '/api/hermes/profiles/:x', 'ace.manage'],
  ['GET', '/api/hermes/profiles/:x/contents', 'ace.manage'],
  ['GET', '/api/hermes/profiles/:x/soul', 'ace.manage'],
  ['PUT', '/api/hermes/profiles/:x/soul', 'ace.manage'],
  ['POST', '/api/hermes/profiles/:x/restore', 'ace.manage'],
  ['GET', '/api/hermes/profiles/:x/models', ACE],
  ['PUT', '/api/hermes/profiles/:x/model', 'ai.manage'],
  ['GET', '/api/usage', 'usage.view'],
  ['GET', '/api/usage/limits', 'usage.view'],
  ['PUT', '/api/usage', 'ai.manage'],
  ['GET', '/api/automations', 'automations.manage'],
  ['POST', '/api/automations/:x', 'automations.manage'],

  // skills and MCP servers
  ['GET', '/api/library', 'apps.manage'],
  ['GET', '/api/library/sources', 'apps.manage'],
  ['GET', '/api/library/template', 'apps.manage'],
  ['GET', '/api/library/registry', 'apps.manage'],
  ['POST', '/api/library/undo', 'apps.manage'],
  ['POST', '/api/library/skills', 'apps.manage'],
  ['POST', '/api/library/skills/import', 'apps.manage'],
  ['GET', '/api/library/skills/:x', 'apps.manage'],
  ['PUT', '/api/library/skills/:x', 'apps.manage'],
  ['DELETE', '/api/library/skills/:x', 'apps.manage'],
  ['GET', '/api/library/skills/:x/file', 'apps.manage'],
  ['POST', '/api/library/skills/:x/enabled', 'apps.manage'],
  ['POST', '/api/library/skills/:x/sync', 'apps.manage'],
  ['POST', '/api/library/mcps', 'apps.manage'],
  ['PUT', '/api/library/mcps/:x', 'apps.manage'],
  ['DELETE', '/api/library/mcps/:x', 'apps.manage'],
  ['POST', '/api/library/mcps/:x/enabled', 'apps.manage'],
  ['POST', '/api/library/mcps/:x/sync', 'apps.manage'],
  ['POST', '/api/library/mcps/:x/test', 'apps.manage'],
  ['PUT', '/api/library/items/:x/:x', 'apps.manage'],

  // plugins
  ['GET', '/api/plugins', 'everyone'], // empty without plugins.use and apps.manage, in the route
  ['POST', '/api/plugins/install', 'apps.manage'],
  ['POST', '/api/plugins/install/confirm', 'apps.manage'],
  ['GET', '/api/plugins/:x', { any: ['plugins.use', 'apps.manage'] }],
  ['PUT', '/api/plugins/:x', 'apps.manage'],
  ['DELETE', '/api/plugins/:x', 'apps.manage'],
  ['GET', '/api/plugins/:x/logs', 'apps.manage'],
  ['POST', '/api/plugins/:x/reload', 'apps.manage'],
  ['GET', '/api/plugins/:x/sections/:x', 'apps.manage'],
  ['POST', '/api/plugins/:x/sections/:x/actions/:x', 'apps.manage'],
  ['POST', '/api/plugins/:x/checks/:x/:x', 'apps.manage'],
  ['POST', '/api/plugins/:x/oauth/start', 'apps.manage'],
  ['POST', '/api/plugins/:x/oauth/complete', 'apps.manage'],
  ['POST', '/api/plugins/:x/oauth/disconnect', 'apps.manage'],
  ['GET', '/api/plugins/:x/tabs/:x', 'plugins.use'],
  ['POST', '/api/plugins/:x/tabs/:x/actions/:x', 'plugins.use'],
  ['GET', '/api/plugins/:x/items/:x', 'plugins.use'],
  ['POST', '/api/plugins/:x/items/:x/move', 'plugins.use'],
  ['POST', '/api/plugins/:x/items/:x/actions/:x', 'plugins.use'],
  ['POST', '/api/plugins/:x/items/:x/chat', { all: ['plugins.use', 'cards.write'] }],

  // not for people: Ace's own tools, and what the box does itself (sign in, devices)
  ['GET', '/api/mcp/info', 'nobody'],
  ['GET', '/api/consults', 'nobody'],
  ['POST', '/api/consults', 'nobody'],
  ...['GET', 'POST'].flatMap((method) => ['hermes', 'agentbox'].flatMap((of) => [`/api/admin/${of}/:x`, `/api/admin/${of}/:x/:x`].map((path) => [method, path, 'nobody']))),
  ['POST', '/api/pair', 'nobody'],
  ['GET', '/api/pair/:x', 'nobody'],
  ['DELETE', '/api/pair/:x', 'nobody'],
  ['GET', '/api/devices', 'nobody'],
  ['POST', '/api/devices/remove-others', 'nobody'],
  ['PATCH', '/api/devices/:x', 'nobody'],
  ['PUT', '/api/devices/:x', 'nobody'],
  ['DELETE', '/api/devices/:x', 'nobody'],
];

/** Answered before anybody is known: they check a secret of their own, or say only that the server is up. */
export const OPEN_ROUTES = [
  ['POST', '/api/login'], ['POST', '/api/pair/redeem'], // off behind a proxy
  ['GET', '/api/plugins/:x/oauth/callback'], // a one-time state
  ['POST', '/api/internal/members'], ['POST', '/api/internal/signin'], ['GET', '/api/internal/asking'], ['POST', '/api/internal/boxes'], // the proxy secret, on this machine only
];

const compile = (path) => new RegExp(`^${path.replace(/:(\w+)/g, (_, name) => (name === 'x' ? '[^/]+' : '([^/]+)'))}$`);
const compiled = ROUTES.map(([method, path, access, rule = null]) => ({ method, path, access, rule, re: compile(path), of: /:(card|agent|media)/.exec(path)?.[1] || null }))
  // A fixed name before a placeholder: /api/hermes/profiles/backups is no profile.
  .sort((a, b) => a.path.split(':').length - b.path.split(':').length);

const decoded = (s) => { try { return decodeURIComponent(s); } catch { throw Object.assign(new Error('bad path'), { status: 400 }); } };
/** The entry of a request with the id its rule looks at, or null. */
export function routeOf(method, path) {
  const verb = method === 'HEAD' ? 'GET' : method;
  for (const r of compiled) {
    const m = r.method === verb && path.match(r.re);
    if (m) return { ...r, id: m[1] ? decoded(m[1]) : null };
  }
  return null;
}

// ---------- cards. A place: { project, createdBy, assignee }, `plugin` for an item's own chat, null for no card. ----------

const everything = (who) => who.projects === null;
export const seesPlace = (who, place) => can(who, 'board.view')
  && (!place ? everything(who) : place.plugin ? can(who, 'plugins.use') : seesProject(who, place.project));

const wholeBoard = (who) => everything(who) && can(who, 'cards.all');
export const RULES = {
  see: seesPlace,
  change: (who, place) => seesPlace(who, place) && (place ? mayChangeCard(who, place) : wholeBoard(who)),
  answer: (who, place) => seesPlace(who, place) && (place ? mayAnswer(who, place) : wholeBoard(who) && can(who, 'approvals.answer')),
};

/**
 * 'ok', 'hidden' (as if it did not exist) or 'missing' (a right). `placeOf(kind, id)`: the place of a card, an agent or
 * a media directory, undefined when there is none (the route says so itself).
 */
export function verdict(who, route, placeOf) {
  if (!route) return 'hidden';
  if (!allows(who, route.access)) return 'missing';
  if (!route.rule) return 'ok';
  const place = route.of ? placeOf(route.of, route.id) : null;
  if (place === undefined) return 'ok';
  if (!seesPlace(who, place)) return route.of ? 'hidden' : 'missing';
  return RULES[route.rule](who, place) ? 'ok' : 'missing';
}

// A slash command changes Ace himself (/model, /reload-mcp, /yolo, skills), so it needs ace.manage. A path ("/home/me/x
// is broken") is none.
export const isCommand = (text) => /^\s*\/[\p{L}\p{N}][\p{L}\p{N}\p{M}_:.-]*(\s|$)/u.test(String(text ?? ''));

// ---------- live events: who gets which. `id`: people who see the card; `own`: built per person in server.mjs ----------
export const EVENTS = {
  gateway: 'everyone', remote: 'everyone', plugins: 'everyone', reload: 'id',
  session: 'id', quick: 'id', message: 'id', delta: 'id', removed: 'board.view', agents: 'board.view',
  'item-chat': 'plugins.use', plugin: 'plugins.use', library: 'apps.manage',
  places: 'own', artifacts: 'own', inbox: 'own', 'inbox-item': 'own', 'inbox-read': 'own', 'inbox-dismiss': 'board.view', 'board-archive': 'own', boxes: 'own',
  pairing: 'nobody', devices: 'nobody',
};
