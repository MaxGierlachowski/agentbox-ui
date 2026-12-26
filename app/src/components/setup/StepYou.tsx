// Who the owner is and what they use Ace for: everything after it is picked for that.
import { useState } from 'react'
import { View } from 'react-native'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { errorText, useBox } from '@/lib/box-api'
import { saveSetup, useSetup } from '@/lib/box-setup'
import { deviceLocale, t } from '@/lib/i18n'
import { roleOf, ROLES, type Role } from '@/lib/setup-roles'
import { Chip, Foot, Problem, RISE, type StepProps } from './kit'

/** The device's language as the box saves it, in English ("de-AT" → "German"). */
function language() {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(deviceLocale.split('-')[0]) || 'English' } catch { return deviceLocale.startsWith('de') ? 'German' : 'English' }
}
const timezone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }

type Place = { language: string; timezone: string }
/** The box keeps a language and a time zone it already has; its catalog and Ace speak that language. */
export const placeOf = (known: Place | null): Place => ({ language: known?.language || language(), timezone: known?.timezone || timezone() })

export const saveYou = (you: { name?: string; role?: Role; about?: string }, known: Place | null) => saveSetup({
  ...(you.name ? { name: you.name } : {}),
  roles: [you.role ?? 'custom'],
  ...(you.about !== undefined ? { about: you.about } : {}),
  ...placeOf(known),
  completed: ['role'],
})

export function StepYou({ onDone, onLater, action }: StepProps) {
  const saved = useSetup()?.onboarding ?? null
  const { data: me } = useBox<{ name: string | null }>('auth/me')
  const [typed, setName] = useState<string>()
  const [picked, setRole] = useState<Role | 'own' | undefined>(() => roleOf(saved) ?? (saved?.roles.includes('custom') ? 'own' : undefined))
  const [about, setAbout] = useState(saved?.about ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const name = typed ?? (saved?.name || me?.name?.split(' ')[0] || '')
  const own = picked === 'own'
  const ready = own ? !!about.trim() : !!picked
  const save = async () => {
    if (!ready) return
    setBusy(true)
    setProblem(null)
    try { await saveYou({ name: name.trim(), role: own ? undefined : (picked as Role), about: own ? about.trim() : saved?.about }, saved); onDone() } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return (
    <View className="gap-4">
      <View className="gap-1.5">
        <Text className="text-sm font-medium">{t('Dein Vorname')}</Text>
        <Input value={name} onChangeText={setName} maxLength={80} placeholder={t('Wie Ace dich nennen soll')} accessibilityLabel={t('Dein Vorname')} autoComplete="given-name" testID="you-name" />
      </View>
      <View className="gap-2">
        <Text className="text-sm font-medium">{t('Wofür nutzt du Ace am meisten?')}</Text>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={t('Wofür nutzt du Ace am meisten?')}>
          {ROLES.map((r) => <Chip key={r.id} on={picked === r.id} label={t(`${r.label}@@role`)} onPress={() => setRole(r.id)} testID={`role-${r.id}`} />)}
          <Chip on={own} label={t('Etwas anderes')} onPress={() => setRole('own')} testID="role-own" />
        </View>
        {own && <View className={RISE}><Input value={about} onChangeText={setAbout} onSubmitEditing={save} maxLength={2000} autoFocus placeholder={t('In deinen eigenen Worten')} accessibilityLabel={t('In deinen eigenen Worten')} testID="you-about" /></View>}
      </View>
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('Weiter@@setup')} busy={busy} disabled={!ready} onPress={save} onLater={onLater} />
    </View>
  )
}
