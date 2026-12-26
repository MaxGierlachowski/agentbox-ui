// Settings → Code: the name and mail address in the changes the owner's agents make.
import { useState } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { toast } from '@/lib/store'
import { t } from '@/lib/i18n'
import { SettingsGroup } from '../parts'

type Identity = { name: string; email: string }

export function GitIdentityGroup() {
  const saved = useBox<Identity | null>('git/identity')
  const me = useBox<{ name: string | null; login: string }>('auth/me').data
  const [draft, setDraft] = useState<Partial<Identity>>({})
  if (saved.data === undefined) return null
  const name = draft.name ?? saved.data?.name ?? me?.name ?? ''
  const email = draft.email ?? saved.data?.email ?? (me?.login.includes('@') ? me.login : '')
  const changed = name !== saved.data?.name || email !== saved.data?.email
  const save = async () => {
    const next = await tryBox(boxPost<Identity>('git/setIdentity', { name: name.trim(), email: email.trim() }))
    if (!next) return
    saved.setData(next)
    setDraft({})
    toast(t('Gespeichert'), 'success')
  }
  return (
    <SettingsGroup title={t('Name in deinen Änderungen')} description={t('Steht in jedem Commit, den deine Agents machen.')} testID="git-identity">
      <View className="gap-3 p-4">
        <Input value={name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder={t('Name')} accessibilityLabel={t('Name')} testID="git-name" />
        <Input value={email} onChangeText={(v) => setDraft({ ...draft, email: v })} inputMode="email" autoCapitalize="none" placeholder={t('E-Mail')} accessibilityLabel={t('E-Mail')} testID="git-email" />
        <Button size="sm" className="self-start" onPress={save} disabled={!changed || !name.trim() || !email.includes('@')} testID="git-save"><Text>{t('Speichern')}</Text></Button>
      </View>
    </SettingsGroup>
  )
}
