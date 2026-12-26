import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PluginServerContext } from '@getpaseo/plugin/server'
import { z } from 'zod'
import { createCard } from './shared/card.ts'

const config = z.object({ url: z.string().url(), token: z.string().min(1) })

export default function contribute(server: PluginServerContext) {
  const shutdown = new AbortController()
  server.handle(createCard, async ({ workspaceId }) => {
    const file = join(homedir(), '.config', 'agentbox-card.json')
    const { url, token } = config.parse(JSON.parse(await readFile(file, 'utf8')))
    const endpoint = new URL(url.replace(/\/$/, '') + '/api/agent-workspaces')
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) {
      throw new Error('Use HTTPS for remote Agentbox servers')
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'paseo', workspaceId }),
      redirect: 'error',
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(15000)]),
    })
    if (!response.ok) throw new Error('Agentbox refused card creation (' + response.status + ')')
    const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(await response.json())
    return { id: session.id }
  })
  return () => shutdown.abort()
}
