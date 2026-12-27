// Which skills Ace and the coding agents get: a table with one column per repository (SkillTable.tsx). What every box has
// comes along. The box installs them while the owner goes on.
import { useEffect, useRef, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { FinderDialog } from '@/components/library/Finder'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { boxPost, errorText, useBox, type Selection, type ToolkitState } from '@/lib/box-api'
import { loadSetup, saveSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { Foot, Loading, Pick, Problem, Progress, toggle, type StepProps } from './kit'
import { SkillTable, TABLE_FROM, tableWidth } from './SkillTable'
import { isBase, useSuggestion, type Suggestion } from './use-suggestion'

/** The talk's own column, and the sphere in front of a message. */
const TALK = 720 - 32, AVATAR = 40

export function StepSkills(props: StepProps) {
  const { onDone, onLater, action, inChat } = props
  const { width } = useWindowDimensions()
  const suggested = useSuggestion().data
  const known = useBox<ToolkitState>('toolkit/get').data
  const [columns, setColumns] = useState(0)
  const [finding, setFinding] = useState(false)
  const [changes, setChanges] = useState(0)
  const before = async () => {
    if (!suggested || !known) return
    const base = baseOf(suggested)
    const merge = (list: keyof Selection, kind: string) => [...new Set([...known.selection[list], ...base.filter((id) => id.startsWith(`${kind}.`))])]
    await saveSetup({ selection: { skills: merge('skills', 'skill'), mcps: merge('mcps', 'mcp'), clis: merge('clis', 'cli') } })
    const add = base.filter((id) => !Object.values(known.installed).flat().includes(id))
    if (add.length) await boxPost('toolkit/apply', { add })
  }
  const saved = async () => { await saveSetup({ completed: ['toolkit'] }).catch(() => {}); onDone() }
  const content = (
    <>
      <SkillTable onSaved={saved} onLater={onLater} onFindMore={() => setFinding(true)} changes={changes} action={action} before={before} onColumns={setColumns} fallback={<SkillList {...props} />} />
      {finding && <FinderDialog kind="skills" onChanged={() => setChanges((n) => n + 1)} onClose={() => setFinding(false)} />}
    </>
  )
  if (!inChat) return content
  // The table may be wider than the talk, and stands in the middle of the window then.
  const talk = Math.min(TALK, width - 32) - AVATAR
  const wide = width < TABLE_FROM || columns < 2 ? talk : Math.min(960, width - 48, Math.max(talk, tableWidth(columns) + 34))
  return <View className="rounded-2xl border border-border bg-card p-4" style={wide > talk ? { width: wide, marginLeft: (talk - AVATAR - wide) / 2 } : undefined}>{content}</View>
}
/** What every box gets, without the things that need a sign in. */
const baseOf = ({ items, selection }: Suggestion) => items.filter((i) => isBase(i) && !i.needsAuth && [...selection.skills, ...selection.mcps, ...selection.clis].includes(i.id)).map((i) => i.id)

/** One list for the whole box, where it does not know the table. The owner may wait and watch, or go on. */
function SkillList({ onDone, onLater, action }: StepProps) {
  const saved = useSetup()?.onboarding
  const suggested = useSuggestion()
  const [adding, setAdding] = useState<string[] | null>(null)
  const toolkit = useBox<ToolkitState>('toolkit/get', undefined, adding ? 1500 : undefined)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { data } = toolkit
  const has = (id: string) => !!data && [...data.installed.skills, ...data.installed.mcps, ...data.installed.clis].includes(id)
  const failed = (adding ?? []).filter((id) => data?.issues.some((i) => i.id === id && i.state === 'failed'))
  const settled = !!adding && !!data && !data.run && adding.every((id) => has(id) || failed.includes(id))

  const finish = async () => { try { await saveSetup({ completed: ['toolkit'] }); onDone() } catch (e) { setProblem(errorText(e)); setBusy(false) } }
  const ended = useRef(false)
  useEffect(() => {
    if (!settled || failed.length || ended.current) return
    ended.current = true
    finish()
  }, [settled, failed.length])

  if (!suggested.data || !data) {
    const error = suggested.error || toolkit.error
    return error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={() => { suggested.reload(); toolkit.reload() }} /> : <Loading text={t('Ich suche heraus, was zu dir passt …')} />
  }
  const { items, selection } = suggested.data
  const skills = items.filter((i) => i.kind === 'skill' && !isBase(i))
  const nameOf = (id: string) => items.find((i) => i.id === id)?.name ?? id
  // The first time the box's recommendation is ticked, later what the owner has.
  const start = saved?.completed.includes('toolkit') ? data.installed.skills : [...new Set([...selection.skills, ...data.installed.skills])]
  const ids = picked ?? skills.map((s) => s.id).filter((id) => start.includes(id))

  const install = async (add: string[], remove: string[] = []) => {
    setProblem(null)
    if (!add.length && !remove.length) { setBusy(true); finish(); return }
    setBusy(true)
    try {
      await boxPost('toolkit/apply', { add, remove })
      await toolkit.reload()
      setAdding(add)
      loadSetup()
    } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  const save = async () => {
    // What every box gets comes along where it is missing.
    const base = baseOf(suggested.data!)
    const wanted = [...new Set([...base, ...ids])]
    const kind = (k: string) => wanted.filter((id) => id.startsWith(`${k}.`))
    const old = data.selection
    const drop = skills.map((s) => s.id).filter((id) => !ids.includes(id))
    const merge = (known: string[], now: string[]) => [...new Set([...known.filter((id) => !drop.includes(id)), ...now])]
    try { await boxPost('onboarding/save', { selection: { skills: merge(old.skills, kind('skill')), mcps: merge(old.mcps, kind('mcp')), clis: merge(old.clis, kind('cli')) } }) } catch (e) { setProblem(errorText(e)); return }
    install(wanted.filter((id) => !has(id)), drop.filter(has))
  }

  if (adding && !(settled && !failed.length)) {
    const names = adding.filter((id) => ids.includes(id))
    return (
      <View className="gap-3" testID="skills-installing">
        <Progress lines={[
          ...names.filter((id) => !failed.includes(id)).map((id) => ({ text: nameOf(id), done: has(id) })),
          ...(adding.length > names.length ? [{ text: t('Grundausstattung für Ace'), done: adding.every((id) => names.includes(id) || has(id) || failed.includes(id)) }] : []),
        ]} />
        {settled ? (
          <>
            <Problem text={t('{names} ließ sich nicht einrichten. Der Rest ist da.', { names: failed.map(nameOf).join(', ') })} action={t('Nochmal versuchen')} onPress={() => install(failed)} />
            {!!problem && <Problem text={problem} />}
            <Foot action={t('Ohne weiter')} busy={busy} onPress={() => { setBusy(true); finish() }} />
          </>
        ) : <Button variant="ghost" className="self-start" onPress={finish} testID="skills-background"><Text className="text-muted-foreground">{t('Weiter, das läuft im Hintergrund')}</Text></Button>}
      </View>
    )
  }
  return (
    <View className="gap-2.5">
      {skills.map((s) => <Pick key={s.id} on={ids.includes(s.id)} onPress={() => setPicked(toggle(ids, s.id))} title={s.name} note={s.summary} testID={`skill-${s.id.slice(6)}`} />)}
      {!skills.length && <Text className="text-sm text-muted-foreground">{t('Die Grundausstattung passt schon. Weitere Fähigkeiten findest du in den Einstellungen.')}</Text>}
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('Diese Fähigkeiten nutzen')} busy={busy || settled} onPress={save} onLater={onLater} />
    </View>
  )
}
