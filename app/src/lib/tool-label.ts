// What a tool row of a chat says instead of the raw tool name (`mcp__paseo__paseo_create_agent`), which stays in the
// row's details. Labels are i18n keys; a name without one is made readable. They name the action, not its outcome:
// the row does not know whether the call is still running or has failed.

const LABEL: Record<string, string> = {
  terminal: 'Befehl ausführen',
  process: 'Hintergrundprozess prüfen',
  execute_code: 'Code ausführen',
  read_file: 'Datei lesen',
  write_file: 'Datei schreiben',
  patch: 'Datei bearbeiten',
  search_files: 'Dateien durchsuchen',
  desktop_preview: 'Datei zeigen',
  web_search: 'Im Web suchen',
  web_extract: 'Webseite lesen',
  browser_navigate: 'Webseite öffnen',
  vision_analyze: 'Bild ansehen',
  image_generate: 'Bild erstellen',
  text_to_speech: 'Sprachausgabe erstellen',
  todo: 'Aufgabenliste aktualisieren',
  memory: 'Gedächtnis aktualisieren',
  session_search: 'Frühere Chats durchsuchen',
  skills_list: 'Skills ansehen',
  skill_view: 'Skill lesen',
  skill_manage: 'Skill bearbeiten',
  clarify: 'Rückfrage stellen',
  delegate_task: 'Aufgabe an einen Helfer geben',
  cronjob: 'Automation verwalten',
  send_message: 'Nachricht senden',
  tool_search: 'Tool suchen',
  tool_describe: 'Tool nachschlagen',
  tool_call: 'Tool benutzen',
  paseo_create_agent: 'Coding-Agent starten',
  paseo_send_message: 'Nachricht an Coding-Agent senden',
  paseo_list_agents: 'Coding-Agents ansehen',
  paseo_get_agent: 'Coding-Agent ansehen',
  paseo_read_timeline: 'Verlauf des Coding-Agents lesen',
  paseo_wait_for_agent: 'Auf Coding-Agent warten',
  paseo_wait_for_events: 'Auf Coding-Agent warten',
  paseo_respond_permission: 'Freigabe beantworten',
  paseo_archive_agent: 'Coding-Agent archivieren',
  // Claude Code's own tools, in a coding agent's thread.
  Bash: 'Befehl ausführen',
  Read: 'Datei lesen',
  Write: 'Datei schreiben',
  Edit: 'Datei bearbeiten',
  Grep: 'Dateien durchsuchen',
  Glob: 'Dateien durchsuchen',
  WebSearch: 'Im Web suchen',
  WebFetch: 'Webseite lesen',
  TodoWrite: 'Aufgabenliste aktualisieren',
  Agent: 'Aufgabe an einen Helfer geben',
}

const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean)
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Texts say Ace, never the agent's own name (docs/legacy-identifiers.md). */
const readable = (list: string[]) => capital(list.join(' ')).replace(/hermes/gi, 'Ace')

/** The i18n key of a tool's label; unknown tools: "Web extract", over MCP "Server: action words". */
export function toolLabel(name = ''): string {
  const known = name.replace(/^mcp__paseo__/, '')
  if (Object.hasOwn(LABEL, known)) return LABEL[known]
  const mcp = name.match(/^mcp__(.+?)__(.+)$/)
  if (!mcp) return readable(words(name)) || 'Tool'
  const server = words(mcp[1])
  const action = words(mcp[2])
  // Many servers repeat their name in every tool: mcp__paseo__paseo_list_models.
  const own = action.length > server.length && server.every((w, i) => w === action[i])
  const title = server.join(' ') === 'agentbox ui' ? 'Agentbox' : readable(server.map(capital))
  return `${title}: ${(own ? action.slice(server.length) : action).join(' ').replace(/hermes/g, 'Ace')}`
}

/** A chat's live line with the tool's label (i18n key through `translate`): "🔧 terminal: ls" → "🔧 Befehl ausführen: ls". */
export const activityText = (activity: string, translate: (key: string) => string) =>
  activity.replace(/^(🔧|✓) ([\w.-]+)(?=:|$)/u, (_, mark, name) => `${mark} ${translate(toolLabel(name))}`)
