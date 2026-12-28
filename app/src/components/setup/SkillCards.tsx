// Which skills Ace has, and which the coding agents have in each repository (box: skills/table): one card for each, to
// open one by one. The box suggests by what is in a repository; what the owner ticked stays, also while suggestions
// still arrive. In the settings and on the step's own page; in the talk with Ace each repository is a message (SkillTalk.tsx).
import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { Check, ChevronDown, Plus, ShieldAlert } from 'lucide-react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type Found, type SkillsTable, type SkillTarget } from '@/lib/box-api'
import { cloning, useClone } from '@/lib/clone-run'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Later, Loading, Problem, toggle } from './kit'
import { isBase } from './use-suggestion'

const ACE = 'ace'
/** Skills shown before "Alle anzeigen", besides the suggested and ticked ones. */
const SHOWN = 6

const KINDS: Record<NonNullable<SkillTarget['kind']>, () => string> = {
  web: () => t('Web App'), app: () => t('App'), api: () => t('API'), infra: () => t('Infrastruktur'), data: () => t('Daten'), library: () => t('Bibliothek'), docs: () => t('Dokumentation'), other: () => t('Projekt'),
}
const about = (x: SkillTarget) => (x.id === ACE ? t('In deinen Chats') : [x.kind && KINDS[x.kind](), ...x.tech].filter(Boolean).slice(0, 3).join(', '))
export const shortName = (name: string) => name.split('/').pop()!

/** The box's table with what the owner ticked. `changes` counts up when a skill came or went elsewhere. */
export function useSkills(changes = 0) {
  const [reading, setReading] = useState(false)
  const { data, error, old, reload } = useBox<SkillsTable>('skills/table', undefined, reading ? 2000 : undefined)
  const [edits, setEdits] = useState<Record<string, string[]>>({})
  useClone()
  const coming = [...new Set([...cloning(), ...(data?.targets ?? []).filter((x) => x.reading).map((x) => x.name)].map(shortName))]
  const waits = coming.length > 0
  useEffect(() => { setReading(waits); reload() }, [waits, changes])

  const targets = data?.targets ?? []
  const skills = data?.skills.filter((s) => !isBase(s)) ?? []
  const chosen = (x: SkillTarget) => edits[x.id] ?? (x.saved ? x.selected : x.suggested)
  return {
    data, error, old, reload, skills, chosen,
    ace: targets.find((x) => x.id === ACE),
    repos: targets.filter((x) => x.id !== ACE),
    /** Repositories that still arrive or are looked at. */
    coming,
    count: (x: SkillTarget) => skills.filter((s) => chosen(x).includes(s.id)).length,
    flip: (x: SkillTarget, id: string) => { haptic('select'); setEdits((now) => ({ ...now, [x.id]: toggle(chosen(x), id) })) },
    changed: targets.some((x) => [...chosen(x)].sort().join() !== [...x.suggested].sort().join()),
    reset: () => setEdits(Object.fromEntries(targets.filter((x) => !x.reading).map((x) => [x.id, x.suggested]))),
    /** What to save. A repository nobody has looked at yet has no suggestions, so it is left alone until it was. */
    selection: () => Object.fromEntries(targets.filter((x) => !x.reading || edits[x.id]).map((x) => [x.id, chosen(x)])),
  }
}
export type Skills = ReturnType<typeof useSkills>
export const saveSkills = (targets: Record<string, string[]>) => boxPost('skills/saveTable', { targets })

/** The skills that fit first; the others only where there is `more` to add. */
export function SkillList({ target, skills, more }: { target: SkillTarget; skills: Skills; more?: boolean }) {
  const [all, setAll] = useState(false)
  // Taken once, so a row does not move away when it is unticked.
  const [start] = useState(() => skills.chosen(target))
  const ticked = skills.chosen(target)
  const first = skills.skills.filter((s) => target.suggested.includes(s.id) || start.includes(s.id) || ticked.includes(s.id) || (more && s.installed && s.trust !== 'verified'))
  const rest = more ? skills.skills.filter((s) => !first.includes(s)) : []
  const list = [...first, ...(all ? rest : rest.slice(0, Math.max(0, SHOWN - first.length)))]
  const name = shortName(target.name)
  return (
    <View testID={`skills-of-${name}`}>
      {list.map((s, i) => {
        const on = ticked.includes(s.id)
        return (
          <Pressable key={s.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={t('{skill} für {name}', { skill: s.name, name })} onPress={() => skills.flip(target, s.id)} className={cn('min-h-14 flex-row items-center gap-3 px-3.5 py-2.5 active:bg-muted/50 web:hover:bg-muted/50', i > 0 && 'border-t border-border')} testID={`skill-${name}-${s.id.slice(6)}`}>
            <View className={cn('h-5 w-5 items-center justify-center rounded-md border', on ? 'border-primary bg-primary' : 'border-muted-foreground/50')}>{on && <Icon as={Check} size={13} strokeWidth={3} tone="primary-foreground" />}</View>
            <SkillName skill={s} />
          </Pressable>
        )
      })}
      {list.length < first.length + rest.length && <Button size="sm" variant="ghost" className="m-1.5 self-start" onPress={() => setAll(true)} testID={`skills-all-${name}`}><Text className="text-muted-foreground">{t('Alle {n} anzeigen', { n: first.length + rest.length })}</Text></Button>}
    </View>
  )
}

const SkillName = ({ skill }: { skill: Found }) => (
  <View className="min-w-0 flex-1 gap-0.5">
    <View className="flex-row items-center gap-1.5">
      <Text className="shrink text-sm font-medium" numberOfLines={1}>{skill.name}</Text>
      {skill.trust === 'community' && <View className="flex-row items-center gap-1" accessibilityLabel={t('Nicht von Agentbox geprüft')}><Icon as={ShieldAlert} size={12} tone="warning" /><Text className="text-meta text-warning-foreground">{t('Nicht geprüft')}</Text></View>}
    </View>
    <Text className="text-xs text-muted-foreground" numberOfLines={2}>{skill.summary}</Text>
  </View>
)

type Props = {
  onSaved: () => void
  onLater?: () => void
  /** Opens the search for more skills. */
  onFindMore?: () => void
  changes?: number
  action?: string
  /** What has to be saved first. */
  before?: () => Promise<void>
  /** A box from before this table. */
  fallback?: ReactNode
}

export function SkillCards({ onSaved, onLater, onFindMore, changes, action, before, fallback = null }: Props) {
  const skills = useSkills(changes)
  const [open, setOpen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { data, error, old, reload, ace, repos, coming } = skills
  if (old) return fallback
  if (!data) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading text={t('Ich suche heraus, was zu dir passt …')} />

  const save = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await before?.()
      await saveSkills(skills.selection())
      onSaved()
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  return (
    <View className="gap-3" testID="skill-cards">
      {[...repos, ...(ace ? [ace] : [])].map((x) => <TargetCard key={x.id} target={x} skills={skills} open={!repos.length || open.includes(x.id)} onToggle={repos.length ? () => setOpen(toggle(open, x.id)) : undefined} />)}
      {!!coming.length && (
        <View className="flex-row items-center gap-2.5" role="status" testID="skills-reading"><AceSphere size={28} waiting /><Text className="flex-1 text-sm text-muted-foreground">{t('Ace sieht sich {names} noch an.', { names: coming.join(', ') })}</Text></View>
      )}
      <Text className="text-xs text-muted-foreground">{repos.length ? t('Bleibt auf deiner Agentbox. In deinen Repos ändert sich nichts.') : t('Bleibt auf deiner Agentbox')}</Text>
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        <Button disabled={busy} onPress={save} testID="step-action">{busy && <Spinner tone="primary-foreground" />}<Text>{action ?? t('Diese Skills nutzen')}</Text></Button>
        {onLater && <Later onPress={onLater} />}
        {skills.changed && <Button variant="ghost" onPress={skills.reset} testID="skills-reset"><Text className="text-muted-foreground">{t('Zurück zu den Vorschlägen')}</Text></Button>}
        {onFindMore && <Button variant="ghost" className="ml-auto" onPress={onFindMore} testID="skills-more"><Icon as={Plus} size={15} /><Text>{t('Weitere Skills suchen')}</Text></Button>}
      </View>
    </View>
  )
}

function TargetCard({ target, skills, open, onToggle }: { target: SkillTarget; skills: Skills; open: boolean; onToggle?: () => void }) {
  const name = shortName(target.name)
  return (
    <View className="overflow-hidden rounded-[14px] border border-border bg-background" testID={`skill-target-${name}`}>
      {onToggle && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={onToggle} className="min-h-14 flex-row items-center gap-3 px-3.5 py-2.5 web:hover:bg-muted/50" testID={`skill-head-${name}`}>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-sm font-semibold" numberOfLines={1}>{name}</Text>
            {!!about(target) && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{about(target)}</Text>}
          </View>
          <Text className="text-xs text-muted-foreground">{target.reading ? t('wird gelesen …') : skills.count(target) === 1 ? t('1 Skill') : t('{n} Skills', { n: skills.count(target) })}</Text>
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon as={ChevronDown} size={16} tone="muted-foreground" /></View>
        </Pressable>
      )}
      {open && <View className={cn(onToggle && 'border-t border-border')}><SkillList target={target} skills={skills} more /></View>}
    </View>
  )
}
