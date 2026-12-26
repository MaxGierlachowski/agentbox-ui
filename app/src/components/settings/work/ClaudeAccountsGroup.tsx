// Settings → AI account: the owner's Claude accounts. The default one is what the coding agents use.
import { useState } from 'react'
import { View } from 'react-native'
import { useSignIn } from '@/components/setup/use-sign-in'
import { PasteCode } from '@/components/setup/StepAi'
import { Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, tryBox, type AiStatus, type LoginFlow } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'

export function ClaudeAccountsGroup({ ai, onChange }: { ai: AiStatus; onChange: () => void }) {
  const suggested = ai.accounts.length ? t('Konto {n}', { n: ai.accounts.length + 1 }) : 'Claude'
  const [adding, setAdding] = useState(false)
  const [typed, setTyped] = useState<string>()
  const [busy, setBusy] = useState(false)
  const label = typed ?? suggested
  const signIn = useSignIn('claude-more', () => boxPost<LoginFlow>('ai/accountLoginStart', { label: label.trim() }), () => { setAdding(false); setTyped(undefined); onChange() })
  const signingIn = !!signIn.flow || signIn.busy
  // An unfinished sign in shows as the form below, not as an account.
  const accounts = signingIn ? ai.accounts.filter((a) => a.status === 'ready') : ai.accounts

  const change = async (route: string, slug: string) => {
    setBusy(true)
    if (await tryBox(boxPost(route, { slug }))) onChange()
    setBusy(false)
  }
  const remove = async (slug: string, name: string) => {
    if (await confirm(t('{name} trennen?', { name }), t('Was damit läuft, hört auf zu arbeiten, bis du etwas anderes verbindest.'), t('Trennen'))) change('ai/accountRemove', slug)
  }
  const state = (a: AiStatus['accounts'][number]) => (a.status === 'ready' ? a.email ?? t('Angemeldet') : a.status === 'error' ? t('Die Anmeldung gilt nicht mehr. Trenne das Konto und füge es neu hinzu.') : t('Noch nicht angemeldet'))
  return (
    <SettingsGroup title={t('Claude Konten')} description={ai.planForAce === 'shared' ? t('Für Ace und deine Coding Agents.') : t('Für deine Coding Agents.')} testID="ai-accounts">
      {accounts.map((a) => (
        <SettingRow key={a.slug} label={a.label} description={[state(a), a.isDefault && accounts.length > 1 && t('Standard')].filter(Boolean).join(' · ')} stack testID={`account-${a.slug}`}>
          <View className="flex-row flex-wrap gap-2">
            {!a.isDefault && a.status === 'ready' && <Button size="sm" variant="outline" disabled={busy} accessibilityLabel={t('{name} als Standard', { name: a.label })} onPress={() => change('ai/accountSetDefault', a.slug)} testID={`account-default-${a.slug}`}><Text>{t('Als Standard')}</Text></Button>}
            <Button size="sm" variant="ghost" disabled={busy} accessibilityLabel={t('{name} trennen', { name: a.label })} onPress={() => remove(a.slug, a.label)} testID={`account-remove-${a.slug}`}><Text className="text-destructive">{t('Trennen')}</Text></Button>
          </View>
        </SettingRow>
      ))}
      {signingIn ? <View className="p-4"><PasteCode signIn={signIn} /></View> : adding ? (
        <View className="gap-3 p-4">
          <Text className="text-sm font-medium">{t('Name für dieses Konto')}</Text>
          <Input value={label} onChangeText={setTyped} maxLength={40} accessibilityLabel={t('Name für dieses Konto')} testID="account-label" />
          {!!signIn.problem && <Problem text={signIn.problem} />}
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" disabled={!label.trim()} onPress={() => signIn.begin()} testID="account-sign-in"><Text>{t('Mit Claude anmelden')}</Text></Button>
            <Button size="sm" variant="ghost" onPress={() => setAdding(false)}><Text>{t('Abbrechen')}</Text></Button>
          </View>
        </View>
      ) : (
        <SettingRow label={ai.accounts.length ? t('Weiteres Konto') : t('Claude Konto')} description={ai.accounts.length ? t('Zum Beispiel eins für die Arbeit und eins privat.') : t('Nutzt das Abo, das du schon hast')}>
          <Button size="sm" variant="outline" onPress={() => setAdding(true)} testID="account-add"><Text>{t('Hinzufügen')}</Text></Button>
        </SettingRow>
      )}
    </SettingsGroup>
  )
}
