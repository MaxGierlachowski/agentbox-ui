import type { CardPeople } from './rights.ts'
import type { QuestionState } from './peer.ts'

export type Column = 'new' | 'doing' | 'waiting' | 'done'
export const COLUMNS: { id: Column; label: string }[] = [
  { id: 'new', label: 'New Task' },
  { id: 'doing', label: 'Doing' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'done', label: 'Done' },
]

export type PendingPrompt = {
  promptId: string
  kind: 'approval' | 'clarify'
  generation: number | null
  command: string | null
  description: string | null
  question: string | null
  choices: string[]
  multiSelect: boolean
  edit: unknown
  timeoutS: number | null
  at: number
}

// 'background': the agent's turn ended, but its background tasks (subagents, shells, monitors) still run.
export type AgentState = 'running' | 'background' | 'idle' | 'closed' | 'error' | 'needs-attention' | 'finished' | 'archived' | 'unknown'
// provider 'hermes': an agent Hermes started itself (delegate_task subagent, kind 'subagent'; a terminal
// `hermes chat` run, kind 'terminal'; a terminal command in the background, kind 'process'). Any other provider is
// the id of an agent source a plugin registered (ADR 0033); its display name comes along as `providerLabel`.
// match says how it was tied to the chat: 'id' / 'goal' / 'order' (Hermes' own parent link) or 'prompt' / 'time'
// (terminal runs: a heuristic, shown as such).
export type AgentProvider = string
export type AgentMatch = 'id' | 'goal' | 'order' | 'prompt' | 'time' | null
// How an agent of a source is tied to the chat besides its transcript (server/src/agent-links.mjs): a label naming the
// session, the successor of a linked agent (labels.predecessor), or attached by hand. Absent = transcript.
/** How an agent is tied to a chat; `transcript` (the chat's own calls) only in the agents list, not on the chips. */
export type AgentVia = 'transcript' | 'label' | 'successor' | 'manual' | 'workspace'
/** An agent of a chat on its card: Hermes' own children (provider 'hermes') and the agents of plugin sources (ADR 0033). */
export type AgentChip = { id: string; title: string | null; state: AgentState; status: string; rel: 'created' | 'steers' | 'watches'; account: string | null; kind: string | null; archived: boolean; pendingCount: number; createdAt?: string | null; updatedAt?: string | null; provider?: AgentProvider; providerLabel?: string; match?: AgentMatch; via?: AgentVia; successorOf?: string | null; predecessorTitle?: string | null; backgroundTasks?: number }
export type AgentInfo = AgentChip & {
  known: boolean
  pendingPermissions?: { kind: string; name: string; title: string | null }[]
  attentionReason?: string | null
  lastError?: string | null
  goal?: string | null
  phase?: string | null
  model?: string | null
  cwd?: string | null
  updatedAt?: string | null
  createdAt?: string | null
  /** Opens the agent in its own app (the source's deep link), when it has one. */
  deepLink?: string | null
  /** Label of the deep link's app ("Open in …"), from the source. */
  deepLinkLabel?: string | null
  // What still runs in the background; kind agent | shell | monitor | other.
  backgroundTaskList?: { id: string; kind: string; description: string | null; startedAt: string }[]
  // provider 'hermes'
  profile?: string | null
  sessionId?: string | null
  command?: string | null
}
/** An agent source a plugin registered (ADR 0033), as GET /api/sessions/:id/agents and the inbox report it. */
export type AgentSourceInfo = { id: string; label: string; connected: boolean; canRespond: boolean; workspaces?: boolean; via?: string | null }
/** GET /api/sessions/:id/agents */
export type SessionAgents = { agents: AgentInfo[]; sources: AgentSourceInfo[] }
export type AgentItem = {
  role: 'user' | 'assistant' | 'tool' | 'todo' | 'error' | 'notice'
  text?: string
  ts: number
  toolName?: string
  status?: string
  summary?: string
  level?: string
  images?: string[]
  todos?: { text: string; done: boolean }[]
}

/**
 * Something the chat waits for (one of its agents, or Hermes' own model credentials) hit a usage
 * limit and nobody carries the work on yet; the card stays in Doing (server src/agent-limit.mjs).
 * limited: blocked, free again at resetAt if known; resuming: free again, the work is being continued.
 * No target account: only the account the work actually continues on counts. Times in unix seconds.
 */
export type SessionLimit = {
  state: 'limited' | 'resuming'
  /** 'agent': an agent of a plugin's source (provider names it); 'hermes': Hermes' own credentials. */
  source: 'agent' | 'hermes'
  provider?: string
  agentId: string | null
  agentTitle: string
  account: string | null
  since: number
  resetAt: number | null
  text: string
}

/** One entry of a card's history (GET /api/sessions/:id/history), `at` in unix s. `target`: a person's id, a column, a label's name, or the choice. */
export type CardHistory = {
  at: number
  by: { kind: 'person' | 'ace' | 'automation'; id: string | null; name: string }
  action: 'created' | 'assigned' | 'column' | 'archived' | 'restored' | 'snoozed' | 'woken' | 'label' | 'stopped' | 'approved' | 'denied' | 'answered'
  target: string | null
}

/** `CardPeople`: who created the card and who is in charge of it; neither without a team and on older cards. */
export type Session = CardPeople & {
  id: string
  title: string
  source: string
  system: boolean
  column: Column
  autoColumn: Column
  override: boolean
  running: boolean
  draft?: boolean
  activity: string
  initialPrompt: string
  createdAt: number
  updatedAt: number
  messageCount: number
  test: boolean
  pending: PendingPrompt[]
  /** The chat's agents: Hermes' own children and those of plugin agent sources (ADR 0033). */
  agents: AgentChip[]
  /** Delivered artifacts of the chat (ADR 0044): the count on its header button; missing = none. */
  artifacts?: number
  /** Why the card stays in Doing / Waiting because of its agents ('' = nothing). */
  agentNote: string
  limit?: SessionLimit
  /** A Chat-tab session (ADR 0022): never a board card, shown in the Chat tab's feed. */
  quick?: boolean
  /** An item's own chat (ADR 0046): a hidden session that only the item's detail shows (SSE `item-chat`). */
  itemChat?: { plugin: string; item: string }
  /** Drafts only: the model the chat will start with (none = the gateway's default). */
  model?: string
  /** Snoozed (ADR 0026; Chat-tab entries ADR 0027): off the board / out of the feed until this time (unix s) or new activity; the filter shows it. */
  snoozedUntil?: number
  /** Back from a snooze (its time, or new activity) at this time; marked until the card / thread is opened. */
  returnedAt?: number
  /**
   * Archived at this time: a board card (ADR 0028) is off the board (GET /api/board/archive lists it), a feed
   * entry (ADR 0026) hidden in the feed; the filter "Archived" shows them dimmed. New activity clears it.
   */
  archivedAt?: number
  /** The project the card belongs to (ADR 0038): a Hermes Project's id, or 'default'. Older backends send none. */
  project?: string
  /** The card's label (ADR 0038), one at most: a Label id of its project. */
  label?: string
  /** Ace waits here for the answer of a connected box (ADR 0055), the oldest open question; missing = none. */
  asks?: { question: string; connection: string; box: string; person: string | null; since: number }
}

/** Colors a label can have: names of the theme's label palette (tailwind `label-<name>`). */
export const LABEL_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'] as const
export type LabelColor = (typeof LABEL_COLORS)[number]
/** A project (ADR 0038): a Hermes Project of the served profile (name, folder); 'default' is everything else. */
export type Project = {
  id: string; name: string; color: string | null
  /** Where its chats start. */
  folder: string | null
  /** All of its folders, `folder` first: usually repositories that belong together (ADR 0051). Missing on an older backend. */
  folders?: string[]
}
/** A label inside a project (ADR 0038). `profile`: the Hermes profile (bot) the main assistant delegates the card to. */
export type Label = { id: string; project: string; name: string; color: LabelColor; profile: string | null; createdAt: number }
/** GET /api/projects, SSE `places`. handoff: whether bot labels reach Hermes (the agentbox-labels delegation backend). */
export type Places = {
  supported: boolean
  projects: Project[]
  labels: Label[]
  profiles: string[]
  handoff: { status: 'off' | 'ok' | 'other-backend' | 'error'; error?: string; backend?: string }
}
export const DEFAULT_PROJECT = 'default'

/**
 * One entry of the Chat tab's feed (GET /api/quick, SSE `quick`; ADR 0022): a message that started its
 * own Hermes session, and the thread line under it like in Slack (replies, last reply, who wrote).
 */
export type QuickChat = Session & {
  quick: true
  /** author 'system-bot': a post of the system bot (Ace, ADR 0032); its message is what it wrote. */
  message: { text: string; ts: number; attachments: Attachment[]; outbox?: OutboxState; by?: string; author?: 'system-bot' }
  /** A post of the system bot: its name, what it wants, the card, the proposal, what it did (with undo). */
  bot?: BotPost
  replies: number
  lastReplyAt: number | null
  /** Who wrote in the thread, the latest first (the avatars of the thread line). */
  /** 'bot': the system bot answered in the thread of its post (a conversation, ADR 0034). */
  participants: ('hermes' | 'user' | 'bot')[]
}
/** What the system bot proposes; the user accepts it with one tap ("yes"). */
export type BotProposal = { action: 'move'; column: 'new' | 'doing' | 'waiting' | 'done' } | { action: 'archive' } | { action: 'snooze'; minutes: number }
/** One write of the system bot through its board tools (server/src/system-bot.mjs recordAction). */
export type BotAction = { id: string; kind: 'move' | 'start' | 'archive' | 'unarchive' | 'snooze' | 'unsnooze' | 'send' | 'interrupt' | 'draft' | 'create' | 'chat' | 'hermes'; column?: string; title: string; undoable: boolean; undone: boolean }
/** One action button of a post (0.12.0, ADR 0037): the backend does it when the user taps it. */
export type BotChoice = {
  id: string
  label: string
  do: 'answer' | 'start' | 'send' | 'create' | 'move' | 'archive' | 'snooze' | 'cron_pause' | 'cron_resume' | 'cron_edit' | 'cron_remove'
  cardId?: string; text?: string; prompt?: string; title?: string; column?: string; minutes?: number; job?: string; deliver?: string; schedule?: string
}
/**
 * A post of the system bot in the Chat tab: ask = the user decides or unblocks; propose = concrete actions;
 * release = a major release; report = a pre-0.12 post.
 */
export type BotPost = {
  name: string
  involve: 'report' | 'ask' | 'propose' | 'release'
  cardId?: string
  cardTitle?: string | null
  proposal: BotProposal | null
  /** The action buttons (at most 3). */
  choices?: BotChoice[]
  /** Longer background, shown expanded on demand. */
  details?: string
  /** The action the user tapped and when. */
  done?: { id: string; label: string; at: number }
  /** Withdrawn by itself because it was resolved (archived; restorable). */
  withdrawn?: { at: number; reason: string }
  /** A script's question: a reply opens a normal chat with Hermes (there is no conversation with the bot). */
  opensChat?: boolean
  /** An app or a skill he suggests to set up (ADR 0050); `intro`: the first post, which says that he looks. */
  suggestion?: BotSuggestion
  /** "Later" asks again after this many minutes. */
  laterMinutes?: number
  /** 0.12.1: held back by the daily budget since then (ms), shown now. */
  heldAt?: number
  actions: BotAction[]
  /** The user's answer: undone (its actions), yes (an action) / no / later; withdrawn = resolved by itself; null = open. */
  state: 'undone' | 'yes' | 'no' | 'later' | 'withdrawn' | 'replied' | null
  /** A one-tap 👍/👎 on the post (chat or Heute view), independent of `state` (never exclusive with yes/no/later/act). */
  reaction?: 'up' | 'down' | null
}
/** `seen`: the tasks that made him think of it. */
export type BotSuggestion = { kind: 'intro' } | { kind: 'mcp' | 'skill'; id: string; name: string; summary: string; seen: { id: string; title: string }[] }
/** Settings → Ace: until when he looks (null: not started), the last look, and what he suggested. Times in ms. */
export type BotSuggestions = {
  until: number | null
  lastLook: { at: number; outcome: 'suggested' | 'none' | 'few' | 'open' | 'enough' | 'error'; tasks: number } | null
  made: { id: string; name: string; at: number; state: 'yes' | 'no' | 'later' | null }[]
}
/** `hermes kanban stats --json` (by_status counts), surfaced read-only in the Heute view. Null: CLI off or failed. */
export type KanbanStats = { running: number; blocked: number; todo: number; triage: number; done: number } | null
/** One active (enabled, not paused) Hermes cron job for the Heute "routines" row (GET /api/kanban/routines).
 *  Generic over any job, not instance-specific; `purpose` is the job's own name, or its id when unnamed. */
export type Routine = { id: string; purpose: string; schedule: string | null; lastStatus: string | null; nextRunAt: string | null }
/** A job Ace runs on a schedule (Settings → Automations, GET /api/automations): the paused ones too. */
export type Automation = { id: string; name: string; active: boolean; schedule: string | null; prompt: string | null; lastStatus: string | null; lastError: string | null; nextRunAt: string | null }
/** What the assistant remembers (Settings → Memory, GET /api/memory): about the user, and its own notes. */
export type MemoryList = { entries: { id: string; text: string }[]; used: number; limit: number }
export type MemoryView = { user: MemoryList; notes: MemoryList }
/** Without `id` a new entry; with `id` and an empty text the entry goes. */
export type MemoryChange = { list: keyof MemoryView; id?: string; text: string }
export type AutomationOp = 'pause' | 'resume' | 'run' | 'remove'
/** One Hermes Kanban task by id + title, for the Heute view's own-work-by-name rows. */
export type KanbanTaskRef = { id: string; title: string }
/** Hermes Kanban's own running/blocked tasks by title (GET /api/kanban/active), not just their counts.
 *  Null until loaded, or CLI off/failed (older backend: the row stays hidden). */
export type KanbanActive = { running: KanbanTaskRef[]; blocked: KanbanTaskRef[] } | null
/** The Hermes profile the feed belongs to (this backend's HERMES_HOME): "default" → label "Default". */
export type QuickProfile = { id: string; label: string }

// A local file the backend confirmed for this chat (exists, allowed, not on the denylist; see
// docs/security.md "Files in chats"). `key` is the path as the message wrote it (shared/file-refs.ts),
// `url` serves it (preview; `&download=1` as attachment), `text` its first MB as JSON for text previews.
export type FileInfo = { key: string; path: string; name: string; size: number; mtime: number; mime: string; url: string; preview: boolean }

// ---------- artifacts (ADR 0044) ----------
/** What the artifact views filter by (server/src/artifacts.mjs KINDS). */
export type ArtifactKind = 'image' | 'html' | 'pdf' | 'document' | 'table' | 'media' | 'other'
export const ARTIFACT_KINDS: ArtifactKind[] = ['image', 'html', 'pdf', 'document', 'table', 'media', 'other']
/** A chat that delivered or named the file: its latest and first message with it. `quick`: a Chat-tab chat (opens there). */
export type ArtifactChat = { id: string; title: string; msgId: number; firstMsgId: number; at: number; quick?: boolean; archived?: boolean }
/**
 * A file of a chat (GET /api/artifacts). One entry per file across all chats; `chats` latest first (up to five of
 * `chatCount`). `file` only while it exists (status ok): the preview goes through the first chat's file endpoint.
 */
export type Artifact = {
  id: string; path: string; name: string; kind: ArtifactKind; status: 'ok' | 'missing'; size: number | null; mtime: number | null; mime: string | null
  at: number; delivered: boolean; file?: FileInfo; chats: ArtifactChat[]; chatCount: number
}
/** The index while it is built for the first time ("wird aufgebaut"): messages read of all. */
export type ArtifactIndexState = { state: 'building' | 'ready' | 'off'; scanned: number; total: number }
export type ArtifactPage = { items: Artifact[]; nextCursor: string | null; counts: Partial<Record<ArtifactKind | 'all', number>>; index: ArtifactIndexState }

export type Attachment = { kind: 'image'; url: string } | { kind: 'audio'; url: string } | { kind: 'file'; name: string; file?: FileInfo }

// Sent while Hermes works, not in the transcript yet: sending → queued (Hermes' FIFO, next turn) → started →
// gone once it is in the transcript; lost / failed → send again. id null = queued from another client.
export type OutboxState = { id: string | null; status: 'sending' | 'waiting' | 'queued' | 'started' | 'lost' | 'failed' | 'unknown'; mode?: string; error?: string; /** Why the turn was refused; `code` is the layer (auth, provider, …). */ reason?: { code: string; text: string }; /** A slash command: not sent again, only dismissed. */ command?: boolean }

/** One agent a notice in a chat is about (server/src/user-markers.mjs). */
export type AgentNotice = { title: string; state: 'finished' | 'error' | 'limit' | 'canceled' | 'permission' | 'closed' | 'update'; detail?: string }

/** The state of a tool call in a chat (ThreadMessage.status). */
export type ToolStatus = 'running' | 'done' | 'error'

export type ThreadMessage = {
  id?: number
  // Row key when one transcript row yields several items (a delegate_task call starting several subagents).
  key?: string
  // event: delivered to the session but not typed by the user (webhook, cron, background notices)
  role: 'user' | 'assistant' | 'tool' | 'system' | 'event' | 'agent'
  text: string
  /** The person who wrote it (an id of the team); missing without a team and for older messages. */
  by?: string
  ts?: number
  toolName?: string
  summary?: string
  /**
   * A tool call's state (role 'tool'): 'running' while its turn runs and no result is stored, then 'done' or 'error'
   * (Hermes' own verdict on the result, server/src/tool-status.mjs). Missing from a backend before 0.41.
   */
  status?: ToolStatus
  /** The tool call's id in the transcript (role 'tool'); a live call and its stored row share it. */
  callId?: string
  live?: boolean
  attachments?: Attachment[]
  /** Local files this message mentions that may be opened (file chips in the text, tool output). */
  files?: FileInfo[]
  /** source 'system-bot': a message of the system bot (title = its name), with what it did in that turn. */
  event?: { source: string; route?: string; title: string; actions?: BotAction[]; agents?: AgentNotice[]; box?: BoxNotice }
  meta?: { kind: 'reply' | 'origin' | 'label' | 'author'; text: string }[]
  steer?: boolean
  threadContext?: string
  /** A message in an item's own chat (ADR 0046): the item's context it carried for the model, shown on demand. */
  context?: string
  outbox?: OutboxState
  // An agent started / messaged at this point of the chat (role 'agent'); live state comes from the session's agent chips.
  agent?: { action: 'create' | 'message' | 'archive' | 'permission'; ref: string; agentId: string | null; title?: string | null; account?: string | null; text?: string; provider?: AgentProvider; providerLabel?: string; kind?: string | null }
}

/** What came of a question to a connected box, in the card that asked (server/src/boxes/ace.mjs). */
export type BoxNotice = { name: string; from: string; state: QuestionState; decision?: 'yes' | 'no' }

export type RemoteState = {
  mode: string
  status: 'off' | 'starting' | 'online' | 'reconnecting' | 'needs-login' | 'needs-approval' | 'error'
  url: string | null
  loginUrl: string | null
  error: string | null
  /** token = standalone (board token, device cookies); proxy = signed in by a reverse proxy (AGENTBOX_UI_AUTH). */
  auth?: 'token' | 'proxy'
  /** Proxy mode: the proxy's device pairing page (AGENTBOX_UI_PAIRING_URL). */
  pairingUrl?: string | null
  /** The URL prefix the backend is served under (AGENTBOX_UI_BASE_PATH), '' at the root. */
  basePath?: string
  endpointId?: string | null
  relayUrl?: string | null
  uiUrl?: string | null
  connections?: number
}

/** A paired device (GET /api/remote, /api/devices). Times in ms. `addedBy`: the device (name) that paired it, none = the host. */
export type Device = { id: string; name: string; via: string; remote: boolean; irohId?: string | null; createdAt: number; lastSeen: number; expiresAt: number; addedBy?: string | null }
/**
 * What this caller may do with devices (ADR 0048). Missing on backends before it: the app then only lists them.
 * manage: rename and remove; allowed: mint a pairing code here; policy: AGENTBOX_UI_PAIRING.
 */
export type PairingPolicy = { manage: boolean; allowed: boolean; policy: 'devices' | 'host'; ttlMs?: number }
export type RemoteInfo = { remote: RemoteState; devices: Device[]; local?: boolean; current?: string | null; pairing?: PairingPolicy }
/** POST /api/pair: a one-time code as link and QR modules (`bits`: base64 of size×size bytes, 1 = dark). */
export type PairingCode = { id: string; link: string; expiresAt: number; qr?: { size: number; bits: string } }
/** SSE `pairing`: the code with this id was redeemed (with the new device) or cancelled. */
export type PairingEvent = { id: string; status: 'paired' | 'cancelled'; device?: Device }

export type Upload = { name?: string; type: string; data: string }
/**
 * `model` + `provider` (both or neither) pin a NEW chat's model; omitted, the gateway's default applies.
 * `files`: documents of any type (PDF, Office, text, archives …), up to MAX_FILE_BYTES each; the backend
 * stores them where Hermes can read them and adds Hermes' document marker to the text (server/src/documents.mjs).
 */
export type OutgoingMessage = { text: string; title?: string; /** ADR 0038: the project and label of a new chat. */ project?: string; label?: string; /** A reply to a post of the system bot that goes to Hermes as a normal Chat-tab chat (ADR 0034). */ handoff?: boolean; test?: boolean; draft?: boolean; model?: string; provider?: string; images: Upload[]; audio: Upload | null; files?: Upload[] }
/** Largest file the composer attaches (decoded size; the backend refuses larger ones too). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024
/** Files per message. */
export const MAX_FILES = 10

/** GET /api/models: what the "new chat" picker offers (Hermes' `model.options` of this backend's profile, usable providers only). */
export type ModelChoice = { model: string; provider: string }

/**
 * Settings → Agents (ADR 0040): one Hermes profile of this backend's Hermes home. `kind`: main = the served
 * profile, ace = the system bot's own, bot = another profile in use, unused = no sessions and no bot entry.
 * `lastActive`: unix seconds of its last session (state.db), null when it has none.
 */
export type AgentProfile = {
  name: string
  kind: 'main' | 'ace' | 'bot' | 'unused'
  title: string | null
  description: string | null
  model: { model: string; provider: string | null } | null
  sessions: number
  lastActive: number | null
}
export type AgentProfilesView = { served: string; ace: string | null; profiles: AgentProfile[] }
export type AgentModelChange = AgentProfilesView & { name: string; before: { model: string | null; provider: string | null }; after: { model: string | null; provider: string | null } }
/** A profile lifecycle or SOUL write of Settings → Agents (ADR 0042) with the operation that undoes it. */
export type ProfileUndo =
  | { op: 'profileDelete'; args: [string] }
  | { op: 'profileRename'; args: [string, string] }
  | { op: 'profileDescribe'; args: [string, string] }
  | { op: 'profileRestore'; args: [string, string] }
  | { op: 'setSoul'; args: [string, string, { base: string }] }
export type ProfileChange = {
  kind: 'profile.create' | 'profile.describe' | 'profile.rename' | 'profile.delete' | 'profile.restore' | 'soul.set'
  target: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  undo: ProfileUndo | null
  /** profile.delete: the export archive kept before the delete. */
  backup?: string
  /** profile.delete: how many bot labels were unlinked (linked again on restore). */
  labels?: number
  /** profile.create: the profile is there, its model could not be set. */
  modelError?: string
}
export type ProfileWrite = AgentProfilesView & { change: ProfileChange }
/** What goes with a profile when it is deleted. */
export type ProfileContents = { name: string; sessions: number; memory: number; skills: number; crons: number; labels: string[] }
export type ProfileBackup = { file: string; profile: string; size: number }
export type ProfileSoul = { name: string; text: string; locked: boolean }

/** Settings → Ace (GET/PUT /api/settings, server/src/settings.mjs). null model = the gateway's default. */
export type BotEventKind = 'column' | 'turn' | 'agent' | 'inbox' | 'idle'
export type HermesSettings = {
  models: { chat: ModelChoice | null; systemBot: ModelChoice | null }
  systemBot: {
    enabled: boolean
    /** The visible name (default "Ace"). */
    name: string
    autonomy: 'cautious' | 'normal' | 'full'
    events: Record<BotEventKind, boolean>
    idleHours: number
    debounceSeconds: number
    limitPush?: boolean
    holdBusy?: boolean
    holdAway?: boolean
    budgetPerDay: number
    pauseMinutes: number
    dedupeDays: number
    /** Percent: below it the bot's actions are undone and become a suggestion. */
    minConfidence: number
    quietHours: { from: string; to: string } | null
    /** ADR 0050: suggests apps and skills in the first two weeks; missing on a backend before it. */
    suggest?: boolean
    /** ADR 0043: the project of everything he creates without naming one ('default': the Default project). */
    project: string
    /** ADR 0043: limits of his questions to hidden helpers; perDay 0 = off. */
    consult: { perDay: number; parallel: number; timeoutMinutes: number; cooldownHours: number; answerChars: number }
  }
}
/** One question of the system bot to a hidden helper (ADR 0043), for its log. Times in ms. */
export type BotConsult = {
  id: string
  at: number
  /** The Hermes profile that was asked, and its readable name. */
  profile: string
  recipient: string
  question: string
  status: 'starting' | 'running' | 'waiting' | 'answered' | 'empty' | 'timeout' | 'error' | 'refused' | 'approval-open'
  answer: string | null
  error: string | null
  /** null while it is open. */
  durationMs: number | null
  project: string
  /** Asked by a run that an earlier answer had woken. */
  followUp: boolean
  usage: { input: number; output: number; costUsd?: number } | null
  requests: { text: string; state: string }[]
  /** What the helper would have asked somebody. */
  questions: string[]
  /** What the bot did with the answer. */
  outcome: { at: number; outcome: string; text?: string; postId?: string; actions: { kind: string; title: string }[] } | null
}
/** One decision of the system bot in its log (newest first). */
export type BotLogEntry = {
  at: number
  key: string
  types?: string[]
  title?: string
  outcome: 'posted' | 'silent' | 'acted' | 'muted' | 'resolved' | 'withdrawn' | 'restored' | 'learned' | 'migrated' | 'unchanged' | 'budget' | 'pause' | 'duplicate' | 'bad-answer' | 'error' | 'stale' | 'refused' | 'declined' | 'conversation' | 'review' | 'paused' | 'resumed'
    | 'held' | 'expired' | 'dropped' | 'rule-rejected' | 'rule-removed'
  /** Why the post policy turned a decision into no post (FYI, acted, no actions). */
  downgraded?: string
  /** Hermes' gateway refused the run (its reason code, e.g. permission_denied); `reason` says it in English. */
  refusal?: BotRefusal
  involve?: 'silent' | 'act' | 'report' | 'ask' | 'propose' | 'release'
  confidence?: number
  reason?: string
  message?: string
  actions?: number
  cardId?: string
  postId?: string
  /** 0.12.1: a message for an agent that claimed an approval the user never gave was replaced by the user's words. */
  relayFixed?: string
  /** 0.12.1: a post the daily budget held back since then (ms), posted now. */
  held?: number
}
/** A refusal of Hermes' gateway: its reason code (permission_denied, profile_mismatch, …) and detail. */
export type BotRefusal = { code: string; detail?: string }
export type BotActionEntry = Omit<BotAction, 'undone'> & { at: number; cardId: string | null; runId: string | null; postId?: string; detail?: string; by?: string; undone?: { at: number; by: string }
  /** kind 'hermes': the change of Hermes (ADR 0037), what it was and what it is now. */
  before?: { op?: string; target?: string; was?: unknown; now?: unknown } | null }
/** `match`: a mute ("you do not need to tell me this"): similar events stay silent. */
export type BotRule = { id: string; text: string; at: number; by: 'bot' | 'user'; match?: { types: string[]; source?: string; group?: string; words?: string[] }
  /** 0.12.1: where Ace learned it (the run's event key and title; feedback or a run; unchecked: the model check had no answer). */
  origin?: BotRuleOrigin }
export type BotRuleOrigin = { key: string; title?: string; runId?: string; kind?: 'run' | 'feedback'; at: number; unchecked?: boolean }
/** A rule Ace wanted to keep and the check refused (0.12.1): against a built-in rule, or about one case only. */
export type BotRejectedRule = { at: number; text: string; kind: 'contradiction' | 'specific' | 'empty'; why: string; rule?: string; by: 'check' | 'migration'; origin?: BotRuleOrigin }
/** A post the daily budget held back (0.12.1): shown once the budget allows, or now by the user. */
export type BotPendingPost = { id: string; at: number; involve: 'propose' | 'release' | 'ask'; message: string; title: string | null }
/** A built-in rule (ADR 0037): part of the product, shown read-only in the UI language (0.12.1: title/textDe German, titleEn/text English). */
export type BotBuiltinRule = { id: string; title: string; titleEn?: string; text: string; textDe?: string }
export type SystemBotStatus = {
  enabled: boolean
  name: string
  running: boolean
  queued: number
  /** Posts today that count against the budget (proposals and releases, 0.12.1). */
  postsToday: number
  /** Questions (approvals, failures) today: never counted, never held back. */
  asksToday?: number
  /** Posts the budget held back. */
  pending?: BotPendingPost[]
  pushGate?: { held: { id: string; title: string; why: 'busy' | 'away' | 'budget' | 'quiet' | 'unavailable' }[] }
  /** Learned rules the check refused, newest first. */
  rejected?: BotRejectedRule[]
  log: BotLogEntry[]
  actions: BotActionEntry[]
  rules: BotRule[]
  /** The built-in rules (locked). */
  builtin?: BotBuiltinRule[]
  /** Its Hermes profile: profile = its own; fallback = runs in the served profile (error says why); off = bot off. */
  profile: { name: string; mode: 'profile' | 'fallback' | 'off' | 'pending'; error: string | null }
  /** Its Hermes memory (memories/MEMORY.md of its profile), read only. */
  memory: string | null
  /** The same, entry by entry (removable: DELETE /api/system-bot/memory/:id). */
  memoryEntries?: BotMemoryEntry[]
  /** Skills it made itself through Hermes' review (or patched); the cloned ones only counted. */
  skills?: BotSkill[]
  inheritedSkills?: number
  /** The one-time 0.11.1 migration (his memory and skills apart from yours), until the note is dismissed. */
  migration?: { version: string; at: string; memoryRemoved: number; skillsMoved: number; backup: string | null } | null
  /** ADR 0050; only on a box. */
  suggestions?: BotSuggestions
  /** Its questions to hidden helpers, newest first (ADR 0043). */
  consults?: BotConsult[]
  /** Its default project (settings) was archived or deleted: creating without a project is refused. */
  projectMissing?: boolean
  /** Runs paused after gateway refusals in a row (0.11.2): until when (ms), why; they resume by themselves. */
  paused?: (BotRefusal & { at: number; until: number; count: number; backoff: number }) | null
}
export type BotMemoryEntry = { index: number; id: string; text: string }
export type BotSkill = { name: string; description: string; origin: 'created' | 'patched' | 'bundled'; enabled: boolean; patches: number; at: string | null }
/** One tool of a data source and whether it may be granted (read) and why (ADR 0035). */
export type BotSourceTool = { name: string; read: boolean; reason: string; description: string; override?: 'allow' | 'deny' | 'server' | null; annotated?: boolean }
export type BotSourceOverrides = { allow: string[]; deny: string[]; readOnlyServer: boolean }
/** An MCP server of the served profile as a data source of the bot: off or read-only in its profile. */
export type BotDataSource = {
  name: string
  transport: 'stdio' | 'http' | 'sse'
  enabledForUser: boolean
  /** OAuth servers: whether your profile is signed in (Ace uses that login); null for other servers */
  login?: 'signed-in' | 'signed-out' | null
  level: 'off' | 'read'
  granted: string[]
  /** null: not listed yet (load them first) */
  tools: BotSourceTool[] | null
  toolsAt: string | null
  toolsFrom: 'cache' | 'probe' | null
  overrides?: BotSourceOverrides
  /** Hermes' trust tier of the grant in Ace's profile (null: not granted). `untrusted`: Hermes asks before every
   *  call, and nobody answers in Ace's sessions, so his calls are refused. */
  trust?: BotSourceTrust | null
  /** The user's choice (null: none made, "Automatisch" = full; a grant from before keeps its tier until the
   *  user clicks); kept across regrants and off → on */
  trustChoice?: BotSourceTrust | null
}
export type BotSourceTrust = 'full' | 'untrusted'
export type BotSourcesSummary = { servers: { name: string; read: number; total: number }[]; read: number; total: number }
export type BotSourcesView = { profile?: string; own?: boolean; sources: BotDataSource[]; summary?: BotSourcesSummary }
export type SettingsView = { settings: HermesSettings; systemBot: SystemBotStatus }
/** `limited`: rate-limited models of the provider -> ISO time they free up (null = unknown). */
/** An entry of the menu behind "/" in a chat (server/src/slash-commands.mjs); `name` without the slash. */
export type SlashCommand = { name: string; description: string; kind: 'shortcut' | 'skill' | 'command' }
/**
 * What a slash command answered. `attachmentsUnused`: the command took none, so they were not sent. `unanswered`: no
 * answer came in time or the connection ended; it may have run all the same.
 */
export type CommandAnswer = { name: string; output: string; attachmentsUnused?: boolean; unanswered?: boolean }
export type ModelOptions = { current: { model: string; provider: string | null } | null; providers: { slug: string; name: string; models: string[]; limited?: Record<string, string | null> }[] }

/** A home tab: board, the Chat tab (ADR 0022), inbox, the Skills & MCPs library or a plugin's tab (`plugin:<id>`, shared/plugins.ts). */
export type Tab = 'board' | 'chat' | 'inbox' | 'library' | 'artifacts' | `plugin:${string}`

export type AgentPermission = {
  id: string
  kind: string
  name: string
  title: string | null
  description: string | null
  command: string | null
  actions: { id: string; label: string; behavior: 'allow' | 'deny' }[] | null
}

export type BotHelperRequest = { recipient: string; question: string }

/** Something that needs the user now (derived live by the backend); `CardPeople`: those of its card. */
export type OpenItem = CardPeople & (
  | { key: string; source: 'hermes'; kind: 'approval' | 'clarify'; sessionId: string; title: string; at: number; prompt: PendingPrompt; quick?: boolean
      /** ADR 0043: asked by a hidden helper of the system bot; its session cannot be opened. */
      helper?: BotHelperRequest
      /** ADR 0046: asked in an item's own chat; opening it goes to the item's detail. */
      itemChat?: boolean; plugin?: string; pluginItem?: string }
  | {
      key: string; source: 'agent'; provider: string; providerLabel: string; kind: 'permission'; sessionId: string | null; title: string | null; at: number
      agent: { id: string; title: string | null; account: string | null; cwd: string | null; deepLink: string | null; deepLinkLabel?: string | null }
      permission: AgentPermission
      canRespond: boolean
      quick?: boolean
    }
)

/** agent-*: an agent of a plugin source finished, failed, hit a usage limit (entries of older versions are migrated on load). */
export type InboxKind = 'approval' | 'clarify' | 'permission' | 'done' | 'error' | 'agent-done' | 'agent-error' | 'agent-limit' | 'automation' | 'snooze' | 'signin'

/** Where an inbox entry comes from: chats, agents (of a plugin source), the box itself (somebody signed in on a new device), or automations (cron runs, webhook runs, `POST /api/notify`, plugins). */
export type InboxSource = 'hermes' | 'agent' | 'cron' | 'webhook' | 'notify' | 'plugin' | 'agentbox'
export const AUTOMATION_SOURCES: readonly InboxSource[] = ['cron', 'webhook', 'notify', 'plugin']

/** One entry of the inbox history (backend data/inbox.json). */
/** `CardPeople`: those of its card. */
export type InboxItem = CardPeople & {
  id: string
  kind: InboxKind
  source: InboxSource
  sessionId: string | null
  title: string | null
  text: string
  at: number
  read: boolean
  agentId?: string
  agentTitle?: string
  /** kind signin: the new device. */
  device?: { id: string; name: string }
  /** Only these people see the entry. */
  people?: string[]
  /** source agent: the agent source's id and display name. */
  provider?: string
  providerLabel?: string
  /** The entry is about a Chat-tab session (ADR 0022): opening it goes to the Chat tab, not the board. */
  quick?: boolean
  helper?: BotHelperRequest & {
    /** Its approval ran out unanswered: nothing was executed. `asked`: the user had the question asked again. */
    expired?: { consultId: string; tool: string | null; args: string; asked: boolean; postId?: string | null }
  }
  /** `person`: who answered, an id of the team (shared/rights.ts); missing without one. */
  resolution?: { at: number; by: 'ui' | 'elsewhere' | 'cancelled' | 'expired'; person?: string; choice?: string; answer?: string; decision?: string; device?: string }
  // Automations (kind 'automation', source cron | webhook | notify):
  /** Job name (cron), route name (webhook) or the caller's group (notify); the inbox groups by it. */
  group?: string
  /** ok = a run that reported something (or notify info/warn); error = a failed or blocked run, notify level error. */
  status?: 'ok' | 'error'
  /** notify only: the level the caller sent. */
  level?: 'info' | 'warn' | 'error'
  /** The full report as Markdown (bounded), shown when the entry is expanded. `text` is the one-line preview. */
  body?: string
  /** notify only: a link the caller attached (http/https). */
  link?: string
  /** notify only: the section of the settings where one does something about it; a tap opens that. */
  section?: string
  /** cron only: the Hermes job id. */
  jobId?: string
  /** The same error again (same group, same text): folded into this entry instead of a new one. */
  repeat?: number
  /** source plugin: the plugin's id, and the item an entry is about (opens `#/plugin:<id>/<item>`). */
  plugin?: string
  pluginItem?: string
  /** About an item's own chat (ADR 0046, with plugin + pluginItem): opening it goes to the item's detail, not a thread. */
  itemChat?: boolean
}

export type PushSettings = {
  approval: boolean
  done: boolean
  error: boolean
  /** Include the events of plugin agent sources (agent finished, failed, needs a permission). */
  agents: boolean
  /** Automations that reported something (cron, webhook). */
  automations: boolean
  /** Automations that failed or were blocked. */
  automationErrors: boolean
  /** Messages sent with `POST /api/notify` / `agentbox-ui notify` (level error counts as automationErrors). */
  notify: boolean
  /** Plugins with the push capability (`plugins`). */
  plugins?: boolean
  /** The system bot (Ace) wrote in the Chat tab (server/src/system-bot.mjs). */
  systemBot?: boolean
  skipWhenVisible: boolean
  quiet: { enabled: boolean; from: string; to: string }
  tz: string | null
}

// ---------- Settings → Usage (server/src/usage.mjs) ----------
/** `included`: tokens a subscription covers; `unpriced`: tokens of models without a known price. */
/** `worthUsd`: what the tokens a subscription covers would cost at list price (missing on older backends). */
export type UsageSum = { costUsd: number; worthUsd?: number; tokens: number; included: number; unpriced: number }
/** What it was used for; `agent`: another profile than the main one, by `name`. */
export type UsageGroup = UsageSum & { kind: 'chat' | 'routine' | 'agent'; name?: string }
/** Since `since` (ms) in this calendar month; `limit`: the owner gets a notice at this amount in dollars. */
export type SpendMonth = { usd: number; since: number; limit: number | null }
export type UsageView = { /** Missing on a backend before 0.26.0. */ month?: SpendMonth; /** Where the list prices come from and when they were loaded (ms). */ prices?: { at: number; source: string } | null; days: number; ace: string | null; total: UsageSum; groups: UsageGroup[]; top: (UsageGroup & { id: string; title: string | null })[] }
// ---------- Settings → Usage, subscription limits (server/src/subscriptions.mjs, GET /api/usage/limits) ----------
/** One usage window: `kind` session (5 hours), weekly, model (one model family's week, `model` its name) or other
 *  (`label` as the provider names it); `usedPct` 0–100; `resetsAt` ms, null when unknown. */
export type SubscriptionWindow = { kind: 'session' | 'weekly' | 'model' | 'other'; label: string; model?: string; usedPct: number; resetsAt: number | null }
/** Why a reading failed: the login no longer counts, the provider allows no reading right now, it took too long, anything else. */
export type SubscriptionReason = 'login' | 'busy' | 'timeout' | 'unknown'
/** Who uses a subscription: `hermes` (the chats and Ace) or an agent source by its id and label (`paseo`). */
export type SubscriptionUser = { id: string; label: string | null }
/** A subscription the box is signed in to. `name`: the product (Claude, ChatGPT, …); `account`: the account's own
 *  label when known, null for people who may not manage accounts; `at` (ms): when it was read; `stale`: the last good reading, the newest read failed
 *  (`reason`); a subscription without windows says why in `reason` (a login that expired). */
export type Subscription = { key: string; provider: string; name: string; plan: string | null; account: string | null; usedBy: SubscriptionUser[]; windows: SubscriptionWindow[]; at: number | null; stale: boolean; reason: SubscriptionReason | null }
/** `problems`: sources that could not be read and have nothing older to show; `pending`: a source is still reading, ask again in a few seconds. */
export type SubscriptionsView = { items: Subscription[]; problems: { source: string; label: string | null; reason: SubscriptionReason }[]; pending?: boolean }
