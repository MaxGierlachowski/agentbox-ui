// The skills in a repository somebody names; each is looked at before it is installed.
import { useState } from 'react'
import { View } from 'react-native'
import { Loading, Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxGet, errorText } from '@/lib/box-api'
import type { Found } from '@/lib/finder'
import { t } from '@/lib/i18n'
import type { FinderView } from './Finder'
import { HitRow } from './FinderList'
import { Field } from './parts'

export function RepoSkills({ go }: { go: (view: FinderView) => void }) {
  const [url, setUrl] = useState('')
  const [skills, setSkills] = useState<Found[]>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const search = async () => {
    setBusy(true)
    setProblem(null)
    setSkills(undefined)
    try { setSkills(await boxGet<Found[]>('catalog/repoSkills', { url: url.trim() })) } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  const ready = /^https:\/\/\S+\.\S+/.test(url.trim()) && !busy
  return (
    <View className="gap-3" testID="repo-skills">
      <Field label={t('Adresse des Repositorys')} hint={t('Es muss öffentlich sein. Ich zeige dir, welche Fähigkeiten darin liegen.')}>
        <View className="flex-row items-center gap-2">
          <Input value={url} onChangeText={setUrl} onSubmitEditing={() => ready && search()} placeholder="https://github.com/…" autoCapitalize="none" autoCorrect={false} className="min-w-0 flex-1" accessibilityLabel={t('Adresse des Repositorys')} testID="repo-url" />
          <Button variant="outline" disabled={!ready} onPress={search} testID="repo-search"><Text>{t('Ansehen')}</Text></Button>
        </View>
      </Field>
      {busy && <Loading text={t('Das Repository wird gelesen …')} />}
      {!!problem && <Problem text={problem} />}
      {skills?.map((s) => <HitRow key={s.id} hit={s} open={() => go({ at: 'entry', id: s.id, name: s.name })} />)}
      {skills && !skills.length && <Text className="text-sm text-muted-foreground">{t('Darin liegt keine Fähigkeit.')}</Text>}
    </View>
  )
}
