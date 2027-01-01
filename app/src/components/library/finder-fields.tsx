// What the Finder asks for: keys, who may use something, and the yes to what nobody checked.
import { Pressable, View } from 'react-native'
import { ShieldAlert } from 'lucide-react-native'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { useBox } from '@/lib/box-api'
import { openExternal } from '@/lib/desktop'
import { keyLabel, targetName, type Found, type Key, type Target } from '@/lib/finder'
import { t } from '@/lib/i18n'
import { Group } from './finder-parts'

export function Tick({ on, onChange, label, disabled, testID }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; testID?: string }) {
  return (
    <View className="min-h-9 flex-row items-center gap-2.5">
      <Checkbox checked={on} onCheckedChange={onChange} accessibilityLabel={label} disabled={disabled} testID={testID} />
      <Pressable className="shrink" disabled={disabled} onPress={() => onChange(!on)} accessible={false} tabIndex={-1}><Text className="text-sm">{label}</Text></Pressable>
    </View>
  )
}

type Someone = { id: Target; name: string }
/** Everybody who can use something. Wait for `loaded` before showing the form: the choice arriving late would push the
 *  buttons below it away from under a finger, and the press would be lost. */
export function useEverybody() {
  const { data, error, old } = useBox<Someone[]>('toolkit/targets')
  return { everybody: data, loaded: !!data || !!error || !!old }
}

/** Ace, the other assistants and the coding agents: everybody at first, and each of them can be left out. */
export function UsedBy({ everybody, value, onChange, disabled }: { everybody?: Someone[]; value?: Target[]; onChange: (targets: Target[]) => void; disabled?: boolean }) {
  if (!everybody) return null
  const chosen = value ?? everybody.map((x) => x.id)
  return (
    <Group title={t('Wer es benutzen darf')} testID="used-by">
      <View className="flex-row flex-wrap gap-x-5">
        {everybody.map((x) => <Tick key={x.id} label={targetName(x)} on={chosen.includes(x.id)} disabled={disabled} testID={`used-by-${x.id}`} onChange={(on) => onChange(on ? [...chosen, x.id] : chosen.filter((y) => y !== x.id))} />)}
      </View>
    </Group>
  )
}

export const filled = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))

export function KeyFields({ keys, values, onChange }: { keys: Key[]; values: Record<string, string>; onChange: (values: Record<string, string>) => void }) {
  return (
    <View className="gap-3" testID="entry-keys">
      {keys.map((k) => (
        <View key={k.name} className="gap-1.5">
          <View className="flex-row items-baseline gap-2">
            <Text className="flex-1 text-sm font-medium">{keyLabel(k.name)}{k.required ? '' : ` ${t('(freiwillig)')}`}</Text>
            {!!k.helpUrl && <Pressable accessibilityRole="link" hitSlop={8} onPress={() => openExternal(k.helpUrl!)}><Text className="text-xs text-primary">{t('Wo finde ich das?')}</Text></Pressable>}
          </View>
          <Input value={values[k.name] ?? ''} onChangeText={(text) => onChange({ ...values, [k.name]: text })} secureTextEntry={k.secret} autoCapitalize="none" autoCorrect={false} autoComplete="off" accessibilityLabel={keyLabel(k.name)} testID={`key-${k.name}`} />
          {!!k.about && <Text className="text-xs text-muted-foreground">{k.about}</Text>}
        </View>
      ))}
      <Text className="text-xs text-muted-foreground">{t('Bleibt auf deiner Agentbox und wird nicht wieder angezeigt.')}</Text>
    </View>
  )
}

const risk = (kind: Found['kind'], runs: string | null) =>
  kind === 'skill' ? t('Eine Fähigkeit sagt Ace, was er tun soll. Lies sie oben, bevor du sie nimmst: Eine böswillige könnte ihn dazu bringen, Daten weiterzugeben.')
    : kind !== 'cli' && /^https?:/.test(runs ?? '') ? t('Was Ace und deine Agents damit nachschlagen oder schreiben, geht an diesen Anbieter.')
      : t('Hier läuft ein fremdes Programm auf deiner Agentbox und kann lesen, was dort liegt.')

export function Agree({ entry, agreed, onChange }: { entry: { kind: Found['kind']; runs: string | null; publisher: string | null }; agreed: boolean; onChange: (yes: boolean) => void }) {
  return (
    <Notice tone="warning" icon={ShieldAlert} title={t('Agentbox hat das nicht geprüft')} testID="entry-warning">
      <Text className="text-sm">{risk(entry.kind, entry.runs)}</Text>
      {!!entry.runs && <Text selectable className="text-xs text-muted-foreground">{entry.runs}</Text>}
      <Tick on={agreed} onChange={onChange} label={t('Ich kenne die Quelle und will es benutzen')} testID="entry-agree" />
    </Notice>
  )
}
