// A connection somebody copied from a README: read into the fields of the form, with its keys apart from the rest, so
// that they reach the box as secrets and never as part of an address or a command.
export type OwnServer = { transport: 'http'; url: string } | { transport: 'stdio'; command: string; args: string[] }
export type Pasted = { name: string; server: OwnServer; secrets: Record<string, string> }

const SECRET = /key|token|secret|passw|auth|credential/i
/** `<your key>`, `YOUR_API_KEY`, `${API_KEY}`: the reader has to put something in. */
const PLACEHOLDER = /^(<.*>|\$\{.*\}|\$?[A-Z]+(_[A-Z]+)+|[yY]our[-_ ].*|[xX]{3,}|\.{3}|…)$/
const valueOf = (raw: unknown) => { const value = String(raw ?? '').trim(); return PLACEHOLDER.test(value) ? '' : value }
const variable = (name: string) => name.replace(/^-+/, '').replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()

/** Words of a command line; quotes keep spaces together. */
export const splitCommand = (line: string) => (line.match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? []).map((w) => w.replace(/^(["'])(.*)\1$/, '$2'))

/** Takes keys out of an address or a command and leaves their names there. */
export function withoutSecrets(server: OwnServer): { server: OwnServer; secrets: Record<string, string> } {
  const secrets: Record<string, string> = {}
  const keep = (name: string, value: string) => { secrets[name] = valueOf(value); return `\${${name}}` }
  if (server.transport === 'http') {
    const url = server.url.trim().replace(/([?&])([^=&#]+)=([^&#]*)/g, (all, sep, name, value) =>
      SECRET.test(name) ? `${sep}${name}=${keep(variable(name), decodeURIComponent(value))}` : all)
    return { server: { transport: 'http', url }, secrets }
  }
  const args = server.args.map((arg, i) => {
    const [, name, value] = arg.match(/^(--?[\w-]+)=(.+)$/) ?? []
    if (name && SECRET.test(name)) return `${name}=${keep(variable(name), value)}`
    const before = server.args[i - 1] ?? ''
    if (/^--?[\w-]+$/.test(before) && SECRET.test(before) && !arg.startsWith('-')) return keep(variable(before), arg)
    // `--header "Authorization: Bearer …"`
    const [, header, content] = arg.match(/^([\w-]+):\s*(.+)$/) ?? []
    return header && SECRET.test(header) ? `${header}:${keep(variable(header), content)}` : arg
  })
  return { server: { ...server, args }, secrets }
}

type Entry = Record<string, unknown>
const isEntry = (v: unknown): v is Entry => !!v && typeof v === 'object' && !Array.isArray(v)
const isServer = (v: Entry) => ['url', 'serverUrl', 'httpUrl', 'command'].some((k) => typeof v[k] === 'string')
const texts = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])

function read(name: string, entry: Entry): Pasted {
  const url = entry.url ?? entry.serverUrl ?? entry.httpUrl
  const { server, secrets } = withoutSecrets(url ? { transport: 'http', url: String(url) } : { transport: 'stdio', command: String(entry.command), args: texts(entry.args) })
  const given = isEntry(url ? entry.headers : entry.env) ? (url ? entry.headers : entry.env) as Entry : {}
  return { name, server, secrets: { ...secrets, ...Object.fromEntries(Object.entries(given).map(([k, v]) => [k, valueOf(v)])) } }
}

function parseJson(text: string): unknown {
  // A piece out of the middle of a file has no braces around it, and often a comma behind it.
  const piece = text.replace(/,\s*$/, '')
  for (const json of [piece, `{${piece}}`]) try { return JSON.parse(json) } catch { /* the next way */ }
  return null
}

/** The connections in a pasted text; none when it holds nothing of that kind. */
export function parsePasted(text: string): Pasted[] {
  const trimmed = text.trim()
  if (/^https?:\/\/\S+$/.test(trimmed)) return [{ name: '', ...withoutSecrets({ transport: 'http', url: trimmed }) }]
  const json = parseJson(trimmed)
  if (!isEntry(json)) return []
  if (isServer(json)) return [read(typeof json.name === 'string' ? json.name : '', json)]
  const mcp = isEntry(json.mcp) ? json.mcp : json
  const list = [mcp.mcpServers, mcp.servers, mcp.context_servers].find(isEntry) ?? mcp
  return Object.entries(list).flatMap(([name, entry]) => (isEntry(entry) && isServer(entry) ? [read(name, entry)] : []))
}
