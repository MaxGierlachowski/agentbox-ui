// Settings → Code: the projects on this box. Removing one says first what would be lost.
import { useState } from 'react'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { tryBox } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { toast } from '@/lib/store'
import { t } from '@/lib/i18n'
import { SettingRow, SettingsGroup } from '../parts'
import { twoCalls } from './two-calls'

export type Project = { path: string; fullName: string; host: string }
type Removal = {
  done: boolean; confirm: string | null
  changedFiles: number; unpushedCommits: number; stashes: number; ignored: string[]; worktrees: string[]
  /** Coding agents at work in it; null: the box could not find out. */
  agents: string[] | null
}

function atStake(r: Removal) {
  const lost = [
    r.changedFiles && t('Geänderte Dateien: {n}', { n: r.changedFiles }),
    r.unpushedCommits && t('Nicht hochgeladene Commits: {n}', { n: r.unpushedCommits }),
    r.stashes && t('Zur Seite gelegte Änderungen (Stash): {n}', { n: r.stashes }),
    r.ignored.length && t('Dateien, die nur hier liegen: {names}', { names: r.ignored.join(', ') }),
    r.worktrees.length && t('Weitere Arbeitskopien: {names}', { names: r.worktrees.join(', ') }),
  ].filter(Boolean)
  return [
    lost.length ? [t('Das gibt es nur auf dieser Box und ist danach weg:'), ...lost].join('\n') : t('Alles ist hochgeladen, es geht nichts verloren.'),
    r.agents === null
      ? t('Ob gerade ein Coding Agent darin arbeitet, war nicht herauszufinden.')
      : r.agents.length && t('Hier arbeitet gerade: {names}', { names: r.agents.join(', ') }),
    t('Die Chats zu dem Projekt bleiben.'),
  ].filter(Boolean).join('\n\n')
}

export function ProjectsGroup({ projects, onChange }: { projects: Project[]; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const remove = async ({ path, fullName }: Project) => {
    setBusy(path)
    const done = await tryBox(twoCalls<Removal>('repos/remove', { path }, (r) => confirm(t('{name} von dieser Box entfernen?', { name: fullName }), atStake(r), t('Entfernen'))))
    setBusy(null)
    if (!done) return
    toast(t('{name} ist entfernt.', { name: fullName }))
    onChange()
  }
  return (
    <SettingsGroup title={t('Projekte auf dieser Box')} testID="code-projects">
      {projects.length
        ? projects.map((p) => (
            <SettingRow key={p.path} label={p.fullName} description={p.host} testID={`project-${p.fullName}`}>
              <Button size="sm" variant="ghost" disabled={!!busy} accessibilityLabel={t('{name} entfernen', { name: p.fullName })} onPress={() => remove(p)}>{busy === p.path && <Spinner />}<Text className="text-muted-foreground">{t('Entfernen')}</Text></Button>
            </SettingRow>
          ))
        : <Text className="p-4 text-sm text-muted-foreground">{t('Noch keine Projekte.')}</Text>}
    </SettingsGroup>
  )
}
