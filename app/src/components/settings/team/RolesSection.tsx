// Settings → Team → Roles: what the four fixed roles may do, and own ones as a copy of one of them.
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check, ChevronRight, Minus, Plus } from 'lucide-react-native'
import { can, RIGHT_GROUPS, type FixedRole, type Right, type RightGroup } from '@shared/rights'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { SectionLabel } from '@/components/ui/section-label'
import { Segmented } from '@/components/ui/segmented'
import { boxPost, tryBox, useBox } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { useStore } from '@/lib/store'
import { useMe } from '@/lib/me'
import { closeSettings, showSettings } from '@/lib/nav'
import { toast } from '@/lib/store'
import type { TeamRole } from '@/lib/team'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { SettingRow, SettingsGroup } from '../parts'
import { useBotName } from '../SystemBotSection'
import { Waiting } from '../work/SetupWidget'
import { BackTo, RightsForm, RoleChoice, rolesToGive } from './parts'
import { GROUP_LABEL, RIGHT_TEXT, rightsIn, ROLE_TEXT, roleLabel } from './texts'

const usedText = (n: number) => (n === 0 ? t('Hat noch niemand') : n === 1 ? t('1 Person') : t('{n} Personen', { n }))

/** Yes, no, or only for one's own cards. */
function Mark({ role, right }: { role: TeamRole; right: Right }) {
  const has = can(role, right)
  if (has && right === 'approvals.answer' && !can(role, 'cards.all')) return <Text className="text-center text-meta text-foreground">{t('nur eigene')}</Text>
  return (
    <View accessibilityRole="image" accessibilityLabel={has ? t('Ja') : t('Nein')}>
      <Icon as={has ? Check : Minus} size={15} tone={has ? 'success-foreground' : 'muted-foreground'} style={has ? undefined : { opacity: 0.5 }} />
    </View>
  )
}

/** Desktop: all four side by side. Touch: one at a time. */
function FixedRoles({ roles }: { roles: TeamRole[] }) {
  const bot = useBotName()
  const boxes = useStore((s) => s.boxes)
  const [shown, setShown] = useState('member')
  const columns = D ? roles : roles.filter((r) => r.id === shown)
  const cell = D ? 'w-[76px] items-center' : 'w-20 items-center'
  return (
    <View className="gap-2" testID="fixed-roles">
      <View className="gap-0.5 px-1">
        <SectionLabel>{t('Feste Rollen')}</SectionLabel>
        <Text className="text-xs text-muted-foreground">{t('Sie bleiben, wie sie sind. Für alles andere legst du eine eigene Rolle an.')}</Text>
      </View>
      {!D && <Segmented fit value={shown} options={roles.map((r) => ({ id: r.id, label: roleLabel(r.id, r.name) }))} onChange={setShown} />}
      {!D && <Text className="px-1 text-sm text-muted-foreground">{t(ROLE_TEXT[shown as FixedRole].hint)}</Text>}
      <Card className="overflow-hidden">
        {D && (
          <View className="flex-row items-center border-b border-border px-4 py-2.5">
            <View className="flex-1" />
            {columns.map((r) => <View key={r.id} className={cell}><Text className="text-xs font-medium">{roleLabel(r.id, r.name)}</Text></View>)}
          </View>
        )}
        {(Object.keys(RIGHT_GROUPS) as RightGroup[]).map((group) => (
          <View key={group}>
            <Text className="bg-muted/50 px-4 py-1.5 text-meta font-medium text-muted-foreground">{t(GROUP_LABEL[group], { name: bot })}</Text>
            {rightsIn(group, boxes).map((right) => (
              <View key={right} className={cn('flex-row items-center border-t border-border px-4', D ? 'min-h-8 py-1' : 'min-h-11 py-2')}>
                <Text className={cn('min-w-0 flex-1 pr-3', D ? 'text-dense' : 'text-sm')}>{t(RIGHT_TEXT[right].label, { name: bot })}</Text>
                {columns.map((r) => <View key={r.id} className={cell}><Mark role={r} right={right} /></View>)}
              </View>
            ))}
          </View>
        ))}
      </Card>
    </View>
  )
}

export function RolesSection() {
  const roles = useBox<TeamRole[]>('members/roles')
  if (!roles.data) return <Waiting error={roles.error} reload={roles.reload} />
  const own = roles.data.filter((r) => !r.fixed)
  return (
    <>
      <SettingsGroup title={t('Eigene Rollen')} testID="own-roles">
        <SettingRow label={t('Neue Rolle')} description={t('Geht von einer Rolle aus, die es schon gibt')}>
          <Button size="sm" onPress={() => showSettings('roles', 'new')} testID="role-new"><Icon as={Plus} size={16} tone="primary-foreground" /><Text>{t('Anlegen')}</Text></Button>
        </SettingRow>
        {own.map((r) => (
          <Pressable key={r.id} onPress={() => showSettings('roles', r.id)} accessibilityRole="button" testID={`role-${r.id}`} className={cn('flex-row items-center gap-3 px-4 py-2.5 active:bg-accent web:hover:bg-accent/50', D ? 'min-h-12' : 'min-h-14')}>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{r.name}</Text>
              <Text className="text-xs text-muted-foreground">{usedText(r.used)}</Text>
            </View>
            <Icon as={ChevronRight} size={16} tone="muted-foreground" />
          </Pressable>
        ))}
      </SettingsGroup>
      <FixedRoles roles={roles.data.filter((r) => r.fixed)} />
    </>
  )
}

/** One own role, or a new one (`id` = new). */
export function RolePage({ id }: { id: string }) {
  const me = useMe()!
  const roles = useBox<TeamRole[]>('members/roles')
  const saved = roles.data?.find((r) => r.id === id && !r.fixed)
  const [typed, setTyped] = useState<string>()
  const [base, setBase] = useState('member')
  const [replacing, setReplacing] = useState(false)
  const [instead, setInstead] = useState('member')
  if (!roles.data) return <Waiting error={roles.error} reload={roles.reload} />
  const fresh = id === 'new'
  if (!fresh && !saved) return <><BackTo label={t('Rollen')} /><Text className="text-sm text-muted-foreground">{t('Diese Rolle gibt es nicht mehr.')}</Text></>
  const offered = rolesToGive(me, roles.data)
  const start = saved ?? offered.find((r) => r.id === base) ?? offered[0]
  const name = (typed ?? saved?.name ?? '').trim()

  const save = async (rights: Right[]) => {
    if (await tryBox(boxPost('members/saveRole', { ...(saved ? { id } : {}), name, rights }))) { toast(t('Rolle gespeichert'), 'success'); closeSettings() }
  }
  const remove = async (replacement?: string) => {
    const done = await tryBox(boxPost('members/removeRole', { id, ...(replacement ? { instead: replacement } : {}) }).then(() => true))
    if (done) { setReplacing(false); closeSettings() }
  }
  const askRemove = async () => {
    if (saved!.used) { setReplacing(true); return }
    if (await confirm(t('Rolle löschen?'), t('„{name}“ hat gerade niemand.', { name: saved!.name! }), t('Löschen'))) await remove()
  }
  const above = (
    <SettingsGroup>
      <SettingRow label={t('Name')} stack>
        <Input value={typed ?? saved?.name ?? ''} onChangeText={setTyped} maxLength={40} autoFocus={fresh} placeholder={t('z. B. Support')} className={D ? 'w-56' : undefined} testID="role-name" />
      </SettingRow>
      {fresh && (
        <SettingRow label={t('Ausgehen von')} description={t('Danach schaltest du einzelne Rechte an oder aus.')} stack>
          <Segmented fit value={start.id} options={offered.filter((r) => r.fixed).map((r) => ({ id: r.id, label: roleLabel(r.id, r.name), testID: `role-base-${r.id}` }))} onChange={setBase} />
        </SettingRow>
      )}
    </SettingsGroup>
  )
  return (
    <>
      <BackTo label={t('Rollen')} />
      <View className="gap-1">
        <Text className="text-lg font-semibold tracking-tight">{fresh ? t('Neue Rolle') : saved!.name}</Text>
        {!fresh && saved!.used > 0 && <Text className="text-sm text-muted-foreground">{t('{people}. Änderungen gelten sofort für alle mit dieser Rolle.', { people: usedText(saved!.used) })}</Text>}
      </View>
      <RightsForm
        key={start.id}
        saved={start.rights}
        above={above}
        ready={!!name}
        dirty={fresh || name !== saved!.name}
        onSave={save}
        onCancel={closeSettings}
        extra={!fresh && <Button variant="destructive" onPress={askRemove} testID="role-remove"><Text>{t('Rolle löschen')}</Text></Button>}
      />
      <DeviceDialog open={replacing} onClose={() => setReplacing(false)} title={t('Rolle löschen')} testID="role-replace">
        <Text className="text-sm">{t('{people} mit dieser Rolle. Welche Rolle gilt stattdessen?', { people: usedText(saved?.used ?? 0) })}</Text>
        <RoleChoice roles={offered.filter((r) => r.id !== id)} value={instead} onChange={setInstead} />
        <Button variant="destructive" className="self-start" onPress={() => remove(instead)} testID="role-replace-yes"><Text>{t('Löschen')}</Text></Button>
      </DeviceDialog>
    </>
  )
}
