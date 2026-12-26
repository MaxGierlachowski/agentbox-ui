// What the box answers about its AI accounts (agentbox: ai/status).
export type Provider = 'anthropic' | 'openai' | 'openrouter'
export type ClaudeAccount = { slug: string; label: string; status: 'pending' | 'ready' | 'error'; email: string | null; message: string | null; isDefault: boolean }
export type AiStatus = {
  accounts: ClaudeAccount[]
  apiKeys: { provider: Provider; set: boolean; last4: string | null }[]
  hermes: { source: 'claude-account' | 'api-key' | 'none'; provider: string | null; model: string | null; ready: boolean; message: string | null }
  models: Record<string, string[]>
  defaultModels: Record<string, string>
  planForAce: 'shared' | 'settings' | 'never'
}
export const PROVIDERS: { id: Provider; name: string; url: string; hint: string }[] = [
  { id: 'anthropic', name: 'Anthropic', url: 'https://console.anthropic.com/settings/keys', hint: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', url: 'https://platform.openai.com/api-keys', hint: 'sk-…' },
  { id: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/settings/keys', hint: 'sk-or-…' },
]
