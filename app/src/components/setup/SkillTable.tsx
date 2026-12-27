// Which skills Ace has, and which the coding agents have in each repository (box: skills/table): repositories side by
// side where there is room, one after the other on a phone. The box suggests by what is in a repository; what the owner
// ticked stays, also while suggestions still arrive. In the setup and in the settings.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { Check, ChevronDown, Minus, Plus, ShieldAlert } from 'lucide-react-native'
import { AceSphere } from '@/components/ace/AceSphere'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Spinner } from '@/components/ui/spinner'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type Found, type SkillsTable, type SkillTarget } from '@/lib/box-api'
import { useClone } from '@/lib/clone-run'
import { haptic } from '@/lib/haptics'
import { t } from '@/lib/i18n'
import { openMenu } from '@/lib/menu'
import { cn } from '@/lib/utils'
import { Later, Loading, Problem, toggle } from './kit'
import { isBase } from './use-suggestion'

const ACE = 'ace'
/** Skills shown before "Alle anzeigen", besides the suggested and ticked ones. */
const SHOWN = 6
const NAME = 252, ALL = 84, COLUMN = 108, ROW = 56, HEAD = 76
const HEAD_BORDER = 'border-b border-border bg-muted/40'
/** From this window width on the repositories stand side by side. */
export const TABLE_FROM = 700
/** How wide the table is with all of its columns. */
export const tableWidth = (targets: number) => NAME + (targets > 2 ? ALL : 0) + targets * COLUMN + 2

const KINDS: Record<NonNullable<SkillTarget['kind']>, () => string> = {
  web: () => t('Web App'), app: () => t('App'), api: () => t('API'), infra: () => t('Infrastruktur'), data: () => t('Daten'), library: () => t('Bibliothek'), docs: () => t('Dokumentation'), other: () => t('Projekt'),
}
const about = (x: SkillTarget) => (x.id === ACE ? t('In deinen Chats') : [x.kind && KINDS[x.kind](), ...x.tech].filter(Boolean).slice(0, 3).join(', '))
const short = (name: string) => name.split('/').pop()!

type Props = {
  onSaved: () => void
  onLater?: () => void
  /** Opens the search for more skills. */
  onFindMore?: () => void
  /** Counts up when a skill came or went elsewhere; what is ticked stays. */
  changes?: number
  action?: string
  /** What has to be saved first. */
  before?: () => Promise<void>
  /** So many columns it has now. */
  onColumns?: (n: number) => void
  /** A box from before this table. */
  fallback?: ReactNode
}

export function SkillTable({ onSaved, onLater, onFindMore, changes = 0, action, before, onColumns, fallback = null }: Props) {
  const [reading, setReading] = useState(false)
  const { data, error, old, reload } = useBox<SkillsTable>('skills/table', undefined, reading ? 2000 : undefined)
  const [edits, setEdits] = useState<Record<string, string[]>>({})
  const [all, setAll] = useState(false)
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const wide = useWindowDimensions().width >= TABLE_FROM
  const cloning = !!useClone()?.running
  const waits = cloning || !!data?.targets.some((x) => x.reading)
  useEffect(() => { setReading(waits); reload() }, [waits, changes])
  const columns = data?.targets.length ?? 0
  useEffect(() => onColumns?.(columns), [columns])
  if (old) return fallback
  if (!data) return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading text={t('Ich suche heraus, was zu dir passt …')} />

  const { targets } = data
  const repos = targets.filter((x) => x.id !== ACE)
  const chosen = (x: SkillTarget) => edits[x.id] ?? (x.saved ? x.selected : x.suggested)
  const visible = data.skills.filter((s) => !isBase(s))
  const count = (x: SkillTarget) => chosen(x).filter((id) => visible.some((s) => s.id === id)).length
  const fits = (id: string) => targets.filter((x) => x.suggested.includes(id) || chosen(x).includes(id)).length
  // What the owner looked for and installed is in sight too.
  const first = visible.filter((s) => fits(s.id) || (s.installed && s.trust !== 'verified'))
  const rest = visible.filter((s) => !first.includes(s))
  const skills = [...first, ...(all ? rest : rest.slice(0, Math.max(0, SHOWN - first.length)))]
  const changed = targets.some((x) => [...chosen(x)].sort().join() !== [...x.suggested].sort().join())

  const set = (list: SkillTarget[], change: (ids: string[]) => string[]) => { haptic('select'); setEdits((now) => ({ ...now, ...Object.fromEntries(list.map((x) => [x.id, change(chosen(x))])) })) }
  const flip = (x: SkillTarget, id: string) => set([x], (ids) => toggle(ids, id))
  const inAll = (id: string) => { const n = repos.filter((x) => chosen(x).includes(id)).length; return n === repos.length ? true : n ? 'mixed' : false }
  const flipAll = (id: string) => { const on = inAll(id) !== true; set(repos, (ids) => (on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id))) }
  const only = (x: SkillTarget, what: string) => set([x], (ids) => (what === 'suggested' ? x.suggested : ids.filter((id) => !visible.some((s) => s.id === id))))

  const save = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await before?.()
      await boxPost('skills/saveTable', { targets: Object.fromEntries(targets.map((x) => [x.id, chosen(x)])) })
      onSaved()
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  const oneByOne = !wide || targets.length < 2
  const target = targets[Math.min(at, targets.length - 1)]
  const next = oneByOne ? targets[at + 1] : undefined
  const parts = { targets, repos, skills, chosen, count, flip, inAll, flipAll, only }
  const readingNames = targets.filter((x) => x.reading).map((x) => short(x.name)).join(', ')
  return (
    <View className="gap-3" testID="skill-table">
      {oneByOne ? <OneByOne {...parts} target={target} onTarget={(x) => setAt(targets.indexOf(x))} /> : <SideBySide {...parts} />}
      {!all && skills.length < visible.length && <Button size="sm" variant="ghost" className="self-start" onPress={() => setAll(true)} testID="skills-all"><Text className="text-muted-foreground">{t('Alle {n} anzeigen', { n: visible.length })}</Text></Button>}
      {!!readingNames && (
        <View className="flex-row items-center gap-2.5" role="status" testID="skills-reading"><AceSphere size={28} waiting /><Text className="flex-1 text-sm text-muted-foreground">{t('Ace liest {names} noch. Du kannst schon selbst Skills anhaken.', { names: readingNames })}</Text></View>
      )}
      <View className="gap-1">
        {!!repos.length && <View className="flex-row items-center gap-2"><Dot /><Text className="flex-1 text-xs text-muted-foreground">{t('Vorgeschlagen nach dem Inhalt des Repos')}</Text></View>}
        <Text className="text-xs text-muted-foreground">{repos.length ? t('Bleibt auf deiner Agentbox. In deinen Repos ändert sich nichts.') : t('Bleibt auf deiner Agentbox')}</Text>
      </View>
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        {next && <Button onPress={() => setAt(at + 1)} testID="skills-next"><Text>{t('Weiter: {name}', { name: short(next.name) })}</Text></Button>}
        <Button variant={next ? 'outline' : 'default'} disabled={busy} onPress={save} testID="step-action">{busy && <Spinner tone={next ? undefined : 'primary-foreground'} />}<Text>{action ?? t('Diese Skills nutzen')}</Text></Button>
        {onLater && <Later onPress={onLater} />}
        {changed && <Button variant="ghost" onPress={() => setEdits(Object.fromEntries(targets.map((x) => [x.id, x.suggested])))} testID="skills-reset"><Text className="text-muted-foreground">{t('Zurück zu den Vorschlägen')}</Text></Button>}
        {onFindMore && <Button variant="ghost" className="ml-auto" onPress={onFindMore} testID="skills-more"><Icon as={Plus} size={15} /><Text>{t('Weitere Skills suchen')}</Text></Button>}
      </View>
    </View>
  )
}

type Parts = {
  targets: SkillTarget[]; repos: SkillTarget[]; skills: Found[]
  chosen: (x: SkillTarget) => string[]; count: (x: SkillTarget) => number
  flip: (x: SkillTarget, id: string) => void; inAll: (id: string) => boolean | 'mixed'; flipAll: (id: string) => void
  only: (x: SkillTarget, what: string) => void
}

/** The first column stays, the repositories scroll sideways next to it. */
function SideBySide({ targets, repos, skills, chosen, count, flip, inAll, flipAll, only }: Parts) {
  const many = repos.length > 1
  const line = (i: number) => cn(i > 0 && 'border-t border-border')
  return (
    <View className="flex-row overflow-hidden rounded-[14px] border border-border bg-background">
      <View style={{ width: NAME }} className="border-r border-border">
        <View style={{ height: HEAD }} className={cn('justify-end px-3 pb-2.5', HEAD_BORDER)}><Text className="text-xs text-muted-foreground">{t('Skill')}</Text></View>
        {skills.map((s, i) => <View key={s.id} style={{ height: ROW }} className={cn('justify-center px-3', line(i))}><SkillName skill={s} lines={1} /></View>)}
      </View>
      {many && (
        <View style={{ width: ALL }} className="border-r border-border bg-muted/30">
          <View style={{ height: HEAD }} className={cn('items-center justify-end pb-2.5', HEAD_BORDER)}><Text className="text-xs font-medium">{t('Alle Repos')}</Text></View>
          {skills.map((s, i) => <Cell key={s.id} className={line(i)} on={inAll(s.id)} label={t('{skill} in allen Repos', { skill: s.name })} onPress={() => flipAll(s.id)} testID={`skill-all-${s.id.slice(6)}`} />)}
        </View>
      )}
      <ScrollView horizontal className="flex-1" contentContainerStyle={{ flexGrow: 1 }} testID="skill-columns">
        {targets.map((x, n) => (
          <View key={x.id} style={{ width: COLUMN, flexGrow: 1 }} className={cn(n > 0 && 'border-l border-border')} testID={`skill-target-${short(x.name)}`}>
            <Head target={x} count={count(x)} only={only} />
            {skills.map((s, i) => <Cell key={s.id} className={line(i)} on={chosen(x).includes(s.id)} hint={x.suggested.includes(s.id)} label={t('{skill} für {name}', { skill: s.name, name: short(x.name) })} onPress={() => flip(x, s.id)} testID={`skill-${short(x.name)}-${s.id.slice(6)}`} />)}
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

function Head({ target, count, only }: { target: SkillTarget; count: number; only: Parts['only'] }) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  const open = () => ref.current?.measureInWindow((x, y, w, h) => openMenu([{ id: 'suggested', text: t('Nur Vorschläge') }, { id: 'none', text: t('Keine') }], { x: x + w, y: y + h, align: 'right', width: 180 }, (what) => only(target, what)))
  return (
    <Pressable ref={ref} style={{ height: HEAD }} accessibilityRole="button" accessibilityLabel={t('Auswahl für {name}', { name: target.name })} onPress={open} className={cn('items-center justify-end px-2 pb-2 web:hover:bg-muted', HEAD_BORDER)} testID={`skill-head-${short(target.name)}`}>
      <Text className="text-dense font-semibold" numberOfLines={1}>{short(target.name)}</Text>
      <Text className="text-meta text-muted-foreground" numberOfLines={1}>{target.reading ? t('wird gelesen …') : about(target) || ' '}</Text>
      <View className="flex-row items-center gap-1"><Text className="text-meta font-medium text-primary">{t('{n} Skills', { n: count })}</Text><Icon as={ChevronDown} size={11} tone="primary" /></View>
    </Pressable>
  )
}

/** A phone, or Ace alone: one after the other, the suggested ones first. */
function OneByOne({ targets, repos, skills, chosen, count, flip, inAll, flipAll, only, target, onTarget }: Parts & { target: SkillTarget; onTarget: (x: SkillTarget) => void }) {
  const fits = (s: Found) => target.suggested.includes(s.id)
  const list = [...skills.filter(fits), ...skills.filter((s) => !fits(s))]
  return (
    <View className="gap-3">
      {targets.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2" accessibilityRole="tablist">
          {targets.map((x) => {
            const on = x.id === target.id
            return (
              <Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} onPress={() => onTarget(x)} className={cn('min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5', on ? 'border-primary bg-primary/15' : 'border-border bg-background')} testID={`skill-tab-${short(x.name)}`}>
                <Text className="text-sm font-medium">{short(x.name)}</Text><Text className="text-xs text-muted-foreground">{count(x)}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
      {targets.length > 1 && (
        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 text-sm text-muted-foreground" numberOfLines={2}>{[short(target.name), about(target)].filter(Boolean).join(' · ')}</Text>
          <Button size="sm" variant="ghost" onPress={() => only(target, 'none')} accessibilityLabel={t('Keine Skills für {name}', { name: short(target.name) })} testID="skills-none"><Text className="text-muted-foreground">{t('Keine')}</Text></Button>
        </View>
      )}
      <View className="overflow-hidden rounded-[14px] border border-border bg-background">
        {list.map((s, i) => {
          const on = chosen(target).includes(s.id)
          return (
            <View key={s.id} className={cn('flex-row items-center', i > 0 && 'border-t border-border')}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={s.name} onPress={() => flip(target, s.id)} className="min-h-14 min-w-0 flex-1 flex-row items-center gap-3 px-3 py-2.5 active:bg-muted/50" testID={`skill-${s.id.slice(6)}`}>
                <Box on={on} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <SkillName skill={s} lines={2} />
                  {fits(s) && target.id !== ACE && <View className="flex-row items-center gap-1.5"><Dot /><Text className="text-meta text-muted-foreground">{t('Vorgeschlagen')}</Text></View>}
                </View>
              </Pressable>
              {repos.length > 1 && target.id !== ACE && (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: inAll(s.id) }} aria-checked={inAll(s.id)} accessibilityLabel={t('{skill} in allen Repos', { skill: s.name })} onPress={() => flipAll(s.id)} className="min-h-14 items-center justify-center gap-1 border-l border-border bg-muted/30 px-2.5" testID={`skill-all-${s.id.slice(6)}`}>
                  <Box on={inAll(s.id)} small /><Text className="text-meta text-muted-foreground">{t('Alle Repos')}</Text>
                </Pressable>
              )}
            </View>
          )
        })}
      </View>
    </View>
  )
}

const SkillName = ({ skill, lines }: { skill: Found; lines: number }) => (
  <>
    <View className="flex-row items-center gap-1.5">
      <Text className="shrink text-sm font-medium" numberOfLines={1}>{skill.name}</Text>
      {skill.trust === 'community' && <View className="flex-row items-center gap-1" accessibilityLabel={t('Nicht von Agentbox geprüft')}><Icon as={ShieldAlert} size={12} tone="warning" /><Text className="text-meta text-warning-foreground">{t('Nicht geprüft')}</Text></View>}
    </View>
    <Text className="text-xs text-muted-foreground" numberOfLines={lines}>{skill.summary}</Text>
  </>
)
const Dot = () => <View className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
const Box = ({ on, small }: { on: boolean | 'mixed'; small?: boolean }) => (
  <View className={cn('items-center justify-center rounded-md border', small ? 'h-4 w-4' : 'h-5 w-5', on ? 'border-primary bg-primary' : 'border-muted-foreground/50')}>{!!on && <Icon as={on === 'mixed' ? Minus : Check} size={small ? 11 : 13} strokeWidth={3} tone="primary-foreground" />}</View>
)
function Cell({ on, hint, label, onPress, className, testID }: { on: boolean | 'mixed'; hint?: boolean; label: string; onPress: () => void; className?: string; testID: string }) {
  return (
    <Pressable style={{ height: ROW }} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={hint ? `${label}, ${t('Vorgeschlagen')}` : label} onPress={onPress} className={cn('items-center justify-center web:hover:bg-muted/50', className)} testID={testID}>
      <Box on={on} />
      {hint && <View className="absolute bottom-2"><Dot /></View>}
    </Pressable>
  )
}
