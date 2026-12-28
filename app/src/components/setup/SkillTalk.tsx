// The skills in the talk with Ace: a message for each repository, as soon as he has looked at it, with the skills he
// chose for it. Without a repository it is one card with his own. The box installs them while the owner goes on.
import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { boxGet, type SkillsTable } from '@/lib/box-api'
import { saveSetup } from '@/lib/box-setup'
import { cloning } from '@/lib/clone-run'
import { t } from '@/lib/i18n'
import { runStep } from '@/lib/step-run'
import { AceSays, Announce, Say } from './ChatParts'
import { Foot, Loading, Problem, RISE } from './kit'
import { saveSkills, shortName, SkillList, useSkills } from './SkillCards'

export const CARD = 'overflow-hidden rounded-2xl border border-border bg-card'
const LOOK_MS = 2000
/** How often it is asked for repositories that are late: ten minutes. */
const LOOKS = 300

/** Repositories that arrive after the owner went on get what the box suggests for them. */
async function saveLate(saved: Set<string>) {
  for (let i = 0; i < LOOKS; i++) {
    const table = await boxGet<SkillsTable>('skills/table').catch(() => null)
    const late = table?.targets.filter((x) => !x.saved && !x.reading && !saved.has(x.id)) ?? []
    if (late.length) await saveSkills(Object.fromEntries(late.map((x) => [x.id, x.suggested])))
    late.forEach((x) => saved.add(x.id))
    if (table && !cloning().length && !table.targets.some((x) => x.reading)) return
    await new Promise((r) => setTimeout(r, LOOK_MS))
  }
}

type Props = { onDone: () => void; onLater?: () => void; before: () => Promise<void>; /** A box from before this. */ fallback: ReactNode }

export function SkillTalk({ onDone, onLater, before, fallback }: Props) {
  const skills = useSkills()
  const { data, error, old, reload, ace, repos, coming } = skills
  // In the order they arrive, so nothing moves in between what is there.
  const [order, setOrder] = useState<string[]>([])
  const ready = repos.filter((x) => !x.reading).map((x) => x.id).filter((id) => !order.includes(id))
  useEffect(() => { if (ready.length) setOrder((now) => [...now, ...ready.filter((id) => !now.includes(id))]) }, [ready.join()])

  if (old) return <Beside><View className={`${CARD} p-4`}>{fallback}</View></Beside>
  if (!data) return <Beside>{error ? <Problem text={error} action={t('Nochmal versuchen')} onPress={reload} /> : <Loading text={t('Ich suche heraus, was zu dir passt …')} />}</Beside>

  const save = () => {
    const targets = skills.selection()
    runStep('toolkit', async () => {
      await before()
      await saveSkills(targets)
      await saveSetup({ completed: ['toolkit'] })
      await saveLate(new Set(Object.keys(targets)))
    })
    onDone()
  }
  const shown = order.flatMap((id) => repos.find((x) => x.id === id) ?? [])
  const fits = (id: string) => { const x = repos.find((r) => r.id === id); return !!x && (skills.count(x) > 0 || x.suggested.length > 0) }
  const textOf = (id: string, name: string) => (fits(id) ? t('**{repo}** ist da. Ich habe die Skills dafür ausgewählt.', { repo: shortName(name) }) : t('**{repo}** ist da. Besondere Skills braucht es dafür nicht.', { repo: shortName(name) }))
  const last = shown.at(-1)
  const alone = !repos.length && !coming.length
  return (
    <View className="gap-6" testID="skill-talk">
      <Announce text={last ? textOf(last.id, last.name) : ''} />
      {shown.map((x) => (
        <View key={x.id} className={RISE} testID={`skill-message-${shortName(x.name)}`}>
          <AceSays>
            <Say text={textOf(x.id, x.name)} />
            {fits(x.id) && <View className={CARD}><SkillList target={x} skills={skills} /></View>}
          </AceSays>
        </View>
      ))}
      {alone && ace && <Beside><View className={CARD}><SkillList target={ace} skills={skills} /></View></Beside>}
      <AceSays waiting={!!coming.length}>
        {coming.length ? (
          <View role="status" testID="skills-reading"><Text className="text-touch text-muted-foreground">{t('Ich sehe mir {names} noch an. Du kannst schon weitergehen, dann nehme ich, was passt.', { names: coming.join(', ') })}</Text></View>
        ) : <Say text={t('Mehr Skills findest du jederzeit in den Einstellungen. Dort kannst du auch alles wieder ändern.')} />}
        <Foot action={t('Weiter@@setup')} onPress={save} onLater={onLater} />
      </AceSays>
    </View>
  )
}

/** Under the message before, without a sphere of its own. */
const Beside = ({ children }: { children: ReactNode }) => <View className="pl-10">{children}</View>
