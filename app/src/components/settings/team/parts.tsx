// What the pages of the team share: choosing a role, projects and rights, and the way back to the list.
import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowLeft, Check, Lock, ShieldAlert } from 'lucide-react-native'
import { can, completeRights, mayGive, RIGHT_GROUPS, switchRight, TRUST_RIGHTS, type Right, type RightGroup } from '@shared/rights'
import { DEFAULT_PROJECT } from '@shared/types'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { t } from '@/lib/i18n'
import { useMe, type Me } from '@/lib/me'
import { closeSettings } from '@/lib/nav'
import { useStore } from '@/lib/store'
import type { TeamRole } from '@/lib/team'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'
import { useBotName } from '../SystemBotSection'
import { SettingRow, SettingsGroup } from '../parts'
import { GROUP_LABEL, onlyFor, RIGHT_TEXT, rightsIn, ROLE_TEXT, roleLabel } from './texts'

/** Back to the section's list; a phone has the arrow of its screen. */
export function BackTo({ label }: { label: string }) {
  if (!D) return null
  return (
    <Button variant="ghost" size="sm" className="-ml-2 self-start" onPress={closeSettings} testID="team-back">
      <Icon as={ArrowLeft} size={14} tone="muted-foreground" /><Text className="text-muted-foreground">{label}</Text>
    </Button>
  )
}

/** For a page somebody opened by its address. */
export function NoAccess({ right }: { right: Right }) {
  return <Notice icon={Lock} title={onlyFor(right)} testID="no-access" />
}

/** Whoever may give Ace tasks reaches nearly everything through him: said wherever such a right is given. */
export const trustText = (name: string) => t('Wer {name} Aufgaben geben darf, kann über {name} fast alles auf der Box erreichen. Gib das nur Leuten, denen du vertraust.', { name })
export const needsTrust = (rights: readonly Right[]) => TRUST_RIGHTS.some((r) => rights.includes(r))
export function TrustNote({ rights }: { rights: readonly Right[] }) {
  const name = useBotName()
  return needsTrust(rights) ? <Notice tone="warning" icon={ShieldAlert} title={trustText(name)} testID="trust-note" /> : null
}

/** The roles one may give: never the owner's, never more than one has. */
export const rolesToGive = (me: Me, roles: TeamRole[]) => roles.filter((r) => r.id !== 'owner' && r.rights.every((right) => can(me, right)))
export const roleHint = (r: TeamRole) => (r.fixed ? t(ROLE_TEXT[r.id as keyof typeof ROLE_TEXT].hint) : t('Eigene Rolle mit {n} Rechten', { n: r.rights.length }))

/** The roles as a list to choose from, each with what it means. */
export function RoleChoice({ roles, value, onChange }: { roles: TeamRole[]; value: string; onChange: (id: string) => void }) {
  return (
    <View className="overflow-hidden rounded-lg border border-border" accessibilityRole="radiogroup" accessibilityLabel={t('Rolle')}>
      {roles.map((r, i) => {
        const on = r.id === value
        return (
          <Pressable key={r.id} accessibilityRole="radio" aria-checked={on} onPress={() => onChange(r.id)} testID={`role-choice-${r.id}`}
            className={cn('flex-row items-center gap-3 px-3', D ? 'min-h-11 py-1.5' : 'min-h-14 py-2', i > 0 && 'border-t border-border', on ? 'bg-primary/10' : 'active:bg-muted web:hover:bg-muted/50')}>
            <View className="min-w-0 flex-1">
              <Text className={cn('font-medium', D ? 'text-dense' : 'text-touch')}>{roleLabel(r.id, r.name)}</Text>
              <Text className="text-xs text-muted-foreground">{roleHint(r)}</Text>
            </View>
            {on && <Icon as={Check} size={16} tone="primary" />}
          </Pressable>
        )
      })}
    </View>
  )
}

/** All projects, also later ones (null), or chosen ones. Whoever sees only some can give only those. */
export function ProjectsChoice({ value, onChange }: { value: string[] | null; onChange: (projects: string[] | null) => void }) {
  const mine = useMe()?.projects ?? null
  const projects = (useStore((s) => s.places?.projects) ?? []).filter((p) => !mine || mine.includes(p.id))
  const toggle = (id: string, on: boolean) => onChange(on ? [...value ?? [], id] : (value ?? []).filter((x) => x !== id))
  return (
    <View className="gap-3">
      {!mine && (
        <Segmented
          fit
          value={value ? 'some' : 'all'}
          options={[{ id: 'all', label: t('Alle Projekte'), testID: 'projects-all' }, { id: 'some', label: t('Nur ausgewählte'), testID: 'projects-some' }]}
          onChange={(v) => onChange(v === 'all' ? null : [])}
        />
      )}
      {value && projects.map((p) => {
        const name = p.id === DEFAULT_PROJECT ? t('Standard') : p.name
        const on = value.includes(p.id)
        return (
          <Pressable key={p.id} onPress={() => toggle(p.id, !on)} accessibilityRole="none" className={cn('flex-row items-center gap-3', !D && 'min-h-10')}>
            <Checkbox checked={on} onCheckedChange={(v) => toggle(p.id, v)} accessibilityLabel={name} testID={`project-${p.id}`} />
            <Text className={cn('flex-1', D ? 'text-dense' : 'text-touch')}>{name}</Text>
          </Pressable>
        )
      })}
      {value?.length === 0 && <Text className="text-xs text-muted-foreground">{t('Wähle mindestens ein Projekt.')}</Text>}
    </View>
  )
}

/** Every right with a switch, in its groups, and buttons to save. `above`: more fields of the form, `extra`: another button. */
export function RightsForm({ saved, ready = true, dirty, onSave, onCancel, above, extra }: { saved: readonly Right[]; ready?: boolean; dirty?: boolean; onSave: (rights: Right[]) => Promise<unknown>; onCancel: () => void; above?: ReactNode; extra?: ReactNode }) {
  const me = useMe()
  const bot = useBotName()
  const boxes = useStore((s) => s.boxes)
  const [rights, setRights] = useState<Right[]>(() => completeRights(saved))
  const [busy, setBusy] = useState(false)
  const changed = dirty || rights.length !== saved.length || rights.some((r) => !saved.includes(r))
  const added = rights.filter((r) => !saved.includes(r))
  const save = async () => { setBusy(true); try { await onSave(rights) } finally { setBusy(false) } }
  return (
    <>
      {above}
      {(Object.keys(RIGHT_GROUPS) as RightGroup[]).map((group) => (
        <SettingsGroup key={group} title={t(GROUP_LABEL[group], { name: bot })} testID={`rights-${group}`}>
          {rightsIn(group, boxes).map((right) => {
            const mine = !me || can(me, right)
            const { label, hint } = RIGHT_TEXT[right]
            return (
              <SettingRow key={right} label={t(label, { name: bot })} description={mine ? hint && t(hint) : t('Das darfst du selbst nicht, also auch nicht vergeben.')}>
                <Switch value={rights.includes(right)} disabled={!mine} onValueChange={(on) => setRights(switchRight(rights, right, on))} testID={`right-${right}`} />
              </SettingRow>
            )
          })}
        </SettingsGroup>
      ))}
      <TrustNote rights={added} />
      <View className="flex-row flex-wrap items-center gap-2">
        <Button onPress={save} disabled={!changed || !ready || busy || (me ? !mayGive(me, { rights, projects: me.projects }) : false)} testID="rights-save"><Text>{t('Speichern')}</Text></Button>
        <Button variant="outline" onPress={onCancel} disabled={busy} testID="rights-cancel"><Text>{t('Abbrechen')}</Text></Button>
        <View className="flex-1" />
        {extra}
      </View>
    </>
  )
}
