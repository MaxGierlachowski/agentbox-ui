// Which of the picked repositories belong together: they share one project (ADR 0051), every other one gets its own.
import { useState } from 'react'
import { View } from 'react-native'
import { X } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { repoName, type RepoGroup } from '@/lib/clone-run'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Foot, Pick, Problem, RISE, toggle } from './kit'

const shortName = (url: string) => repoName(url).split('/').pop()!
/** "agentbox" for agentbox and agentbox-ui. */
const nameFor = (repos: string[]) => repos.map(shortName).sort((a, b) => a.length - b.length)[0]

export function RepoGroups({ repos, busy, problem, onBring, onBack }: { repos: string[]; busy: boolean; problem: string | null; onBring: (groups: RepoGroup[]) => void; onBack: () => void }) {
  const [groups, setGroups] = useState<RepoGroup[]>([])
  const [ticked, setTicked] = useState<string[]>([])
  const single = repos.filter((url) => !groups.some((g) => g.repos.includes(url)))
  const total = groups.length + single.length
  const join = () => {
    const together = repos.filter((url) => ticked.includes(url))
    setGroups([...groups, { name: nameFor(together), repos: together }])
    setTicked([])
  }
  const rename = (group: RepoGroup, name: string) => setGroups(groups.map((g) => (g === group ? { ...g, name } : g)))
  const bring = () => onBring(groups.map((g) => ({ ...g, name: g.name.trim() || nameFor(g.repos) })))
  return (
    <View className={cn('gap-2.5', RISE)} testID="git-groups">
      <Text className="text-sm font-medium">{t('Welche Repos gehören zusammen?')}</Text>
      <Text className="text-sm text-muted-foreground">{t('Zum Beispiel App und Server. Sie teilen sich dann ein Projekt mit einem Board. Jedes andere Repo bekommt sein eigenes.')}</Text>
      {groups.map((g) => (
        <View key={g.repos[0]} className="gap-1.5 rounded-xl border border-primary/60 bg-primary/10 px-3 py-2.5" testID={`git-group-${nameFor(g.repos)}`}>
          <View className="flex-row items-center gap-2">
            <Input className="min-w-0 flex-1" value={g.name} onChangeText={(name) => rename(g, name)} maxLength={60} accessibilityLabel={t('Name des Projekts')} testID="git-group-name" />
            <Button variant="ghost" size="icon" onPress={() => setGroups(groups.filter((x) => x !== g))} accessibilityLabel={t('Wieder trennen')} testID="git-group-undo"><Icon as={X} size={16} tone="muted-foreground" /></Button>
          </View>
          <Text className="text-xs text-muted-foreground">{g.repos.map(repoName).join(', ')}</Text>
        </View>
      ))}
      {single.map((url) => <Pick key={url} on={ticked.includes(url)} onPress={() => setTicked(toggle(ticked, url))} title={repoName(url)} testID={`group-${shortName(url)}`} />)}
      {!!problem && <Problem text={problem} />}
      <View className="flex-row flex-wrap items-center gap-2">
        {ticked.length > 1
          ? <Foot action={t('{n} Repos zusammenlegen', { n: ticked.length })} onPress={join} testID="git-group-join" />
          : <Foot action={total === 1 ? t('Dieses Projekt holen') : t('{n} Projekte holen', { n: total })} busy={busy} onPress={bring} />}
        <Button variant="ghost" onPress={onBack}><Text className="text-muted-foreground">{t('Zurück')}</Text></Button>
      </View>
    </View>
  )
}
