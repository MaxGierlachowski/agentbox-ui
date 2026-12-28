// A program Agentbox does not offer: its name or the line from its instructions, a look at what it is, and the owner's yes.
import { useState } from 'react'
import { View } from 'react-native'
import { Agree } from '@/components/library/finder-fields'
import { Fact } from '@/components/library/finder-parts'
import { Field } from '@/components/library/parts'
import { Loading, Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxGet, errorText } from '@/lib/box-api'
import { t } from '@/lib/i18n'
import type { FoundProgram } from '@/lib/programs'
import { ProgramDialog } from './ProgramDialog'

export function OwnProgram({ onClose, onAdd }: { onClose: () => void; onAdd: (found: FoundProgram) => Promise<void> }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<FoundProgram>()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(undefined)
    try { await work() } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  const look = () => run(async () => { setAgreed(false); setFound(await boxGet<FoundProgram>('programs/look', { text: text.trim() })) })
  return (
    <ProgramDialog onClose={onClose} onBack={found ? () => setFound(undefined) : onClose} title={t('Eigenes Programm')} testID="own-program">
      {!found && <>
        <Field label={t('Name oder Zeile zum Installieren')} hint={t('Kopier sie aus der Anleitung des Programms, zum Beispiel „npm install -g netlify-cli“. Es muss bei npm liegen.')}>
          <Input value={text} onChangeText={setText} onSubmitEditing={() => { if (text.trim()) look() }} maxLength={300} autoCapitalize="none" autoCorrect={false} testID="own-program-text" />
        </Field>
        {busy ? <Loading text={t('Das Programm wird gesucht …')} /> : <Button className="self-start" disabled={!text.trim()} onPress={look} testID="own-program-look"><Text>{t('Ansehen')}</Text></Button>}
      </>}
      {found && <>
        <View className="gap-1"><Text className="text-touch font-semibold">{found.name}</Text><Text className="text-sm">{found.summary}</Text></View>
        <View className="gap-1.5"><Fact label={t('Anbieter')} value={found.publisher} /><Fact label={t('Version')} value={found.version} /><Fact label={t('Adresse')} value={found.homepage} /></View>
        <Agree entry={{ kind: 'cli', runs: `${found.name}@${found.version}`, publisher: found.publisher }} agreed={agreed} onChange={setAgreed} />
        <Button className="self-start" disabled={!agreed || busy} onPress={() => run(() => onAdd(found))} testID="own-program-add"><Text>{t('Installieren')}</Text></Button>
      </>}
      {!!problem && <Problem text={problem} />}
    </ProgramDialog>
  )
}
