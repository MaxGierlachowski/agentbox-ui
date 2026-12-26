// Settings → AI account: a key per provider. Keys go in only, the box shows the last four characters.
import { useState } from 'react'
import { View } from 'react-native'
import { ArrowUpRight } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { boxPost, errorText, tryBox, type AiStatus, type KeyProvider } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { openExternal } from '@/lib/desktop'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'

export const PROVIDERS: { id: KeyProvider; name: string; url: string; hint: string }[] = [
  { id: 'anthropic', name: 'Anthropic', url: 'https://platform.claude.com/settings/keys', hint: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', url: 'https://platform.openai.com/api-keys', hint: 'sk-…' },
  { id: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/settings/keys', hint: 'sk-or-…' },
]

function KeyForm({ provider, onSaved }: { provider: (typeof PROVIDERS)[number]; onSaved: (ai: AiStatus) => void }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = key.trim().length >= 8 && !busy
  const save = async () => {
    if (!ready) return
    setBusy(true); setError('')
    try { onSaved(await boxPost<AiStatus>('ai/setApiKey', { provider: provider.id, key: key.trim() }, 60_000)) } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-3 p-4">
      <Input value={key} onChangeText={setKey} onSubmitEditing={save} secureTextEntry autoCapitalize="none" autoComplete="off" placeholder={provider.hint} accessibilityLabel={t('{name} Schlüssel', { name: provider.name })} testID={`key-input-${provider.id}`} />
      {!!error && <Text className="text-xs text-destructive" accessibilityRole="alert">{error}</Text>}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" onPress={save} disabled={!ready} testID={`key-save-${provider.id}`}>{busy && <Spinner />}<Text>{busy ? t('Wird geprüft …') : t('Speichern')}</Text></Button>
        <Button size="sm" variant="ghost" accessibilityRole="link" onPress={() => openExternal(provider.url)}><Text>{t('Schlüssel holen')}</Text><Icon as={ArrowUpRight} size={14} /></Button>
      </View>
    </View>
  )
}

export function ApiKeysGroup({ ai, onChange }: { ai: AiStatus; onChange: (ai?: AiStatus) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const remove = async (id: string, name: string) => {
    if (!(await confirm(t('{name} Schlüssel entfernen?', { name }), t('Was damit läuft, hört auf zu arbeiten, bis du etwas anderes verbindest.'), t('Entfernen')))) return
    if (await tryBox(boxPost('ai/removeApiKey', { provider: id }))) onChange()
  }
  return (
    <SettingsGroup title={t('API Schlüssel')} description={t('Du zahlst, was Ace und deine Coding Agents verbrauchen. Schlüssel bleiben verschlüsselt auf dieser Box.')} testID="ai-keys">
      {PROVIDERS.flatMap((p) => {
        const saved = ai.apiKeys.find((k) => k.provider === p.id)
        const isOpen = open === p.id
        return [
          <SettingRow key={p.id} label={p.name} description={saved?.set ? t('Gespeichert, endet auf {last}', { last: saved.last4 ?? '' }) : t('Nicht verbunden')} testID={`key-${p.id}`}>
            <Button size="sm" variant="outline" accessibilityLabel={`${p.name}: ${isOpen ? t('Abbrechen') : saved?.set ? t('Ersetzen') : t('Hinzufügen')}`} onPress={() => setOpen(isOpen ? null : p.id)} testID={`key-open-${p.id}`}><Text>{isOpen ? t('Abbrechen') : saved?.set ? t('Ersetzen') : t('Hinzufügen')}</Text></Button>
            {saved?.set && !isOpen && <Button size="sm" variant="ghost" accessibilityLabel={t('{name} entfernen', { name: p.name })} onPress={() => remove(p.id, p.name)} testID={`key-remove-${p.id}`}><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
          </SettingRow>,
          isOpen && <KeyForm key={`${p.id}-form`} provider={p} onSaved={(next) => { setOpen(null); onChange(next) }} />,
        ]
      })}
    </SettingsGroup>
  )
}
