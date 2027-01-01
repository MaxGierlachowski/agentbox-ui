// A program Agentbox does not offer: its name, the line from its instructions or the address of its download, a look at
// what exactly would be fetched (checksum, warning), and the owner's yes. Nothing runs before that yes (ADR 0031).
import { useState } from 'react'
import { View } from 'react-native'
import { TriangleAlert } from 'lucide-react-native'
import { Agree } from '@/components/library/finder-fields'
import { Fact } from '@/components/library/finder-parts'
import { Field } from '@/components/library/parts'
import { Loading, Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { boxGet, errorText } from '@/lib/box-api'
import { boxText } from '@/lib/box-text'
import { lang, t } from '@/lib/i18n'
import { guessesCommand, isCommandName, otherWarning, pageAddress } from '@/lib/program-setup'
import { sourceLabel, type FoundProgram } from '@/lib/programs'
import { ProgramDialog } from './ProgramDialog'

/** `anySource`: the box takes more than npm (ADR 0031); an older one only finds npm packages. */
export function OwnProgram({ anySource, onClose, onAdd }: { anySource: boolean; onClose: () => void; onAdd: (found: FoundProgram) => Promise<void> }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<FoundProgram>()
  const [command, setCommand] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(undefined)
    try { await work() } catch (e) { setProblem(errorText(e)) }
    setBusy(false)
  }
  // Another command is another program to confirm: the box answers with a new id and `accept`.
  const look = (name?: string) => run(async () => {
    const next = await boxGet<FoundProgram>('programs/look', { text: text.trim(), ...(name && { command: name }) })
    setAgreed(false)
    setFound(next)
    setCommand(next.command)
  })
  const renamed = !!found && command.trim() !== found.command
  return (
    <ProgramDialog onClose={onClose} onBack={found ? () => { setFound(undefined); setProblem(undefined) } : onClose} title={t('Eigenes Programm')} testID="own-program">
      {!found && <>
        <Field label={anySource ? t('Was steht in der Anleitung?') : t('Name oder Zeile zum Installieren')}
          hint={anySource
            ? t('Kopier die Zeile zum Installieren, den Namen oder die Adresse, zum Beispiel „npm install -g netlify-cli“, „pipx install llm“, „curl -fsSL https://… | bash“ oder eine Seite auf GitHub.')
            : t('Kopier sie aus der Anleitung des Programms, zum Beispiel „npm install -g netlify-cli“. Es muss bei npm liegen.')}>
          <Input value={text} onChangeText={setText} onSubmitEditing={() => { if (text.trim()) look() }} maxLength={anySource ? 500 : 300} autoCapitalize="none" autoCorrect={false} testID="own-program-text" />
        </Field>
        {busy ? <Loading text={t('Das Programm wird gesucht …')} /> : <Button className="self-start" disabled={!text.trim()} onPress={() => look()} testID="own-program-look"><Text>{t('Ansehen')}</Text></Button>}
      </>}
      {found && <>
        <View className="gap-1"><Text className="text-touch font-semibold">{found.name}</Text>{!!found.summary && <Text className="text-sm">{found.summary}</Text>}</View>
        <View className="gap-1.5" testID="own-program-facts">
          <Fact label={t('Quelle')} value={sourceLabel(found.source)} />
          <Fact label={t('Anbieter')} value={found.publisher} />
          <Fact label={t('Version')} value={found.version ?? (found.source ? t('Nicht angegeben') : null)} />
          <Fact label={t('Adresse')} value={pageAddress(found)} long />
          <Fact label={t('Wird geladen')} value={found.runs ?? `${found.name}@${found.version}`} long />
          {!!found.sha256 && <Fact label={t('Prüfsumme')} value={`SHA-256 ${found.sha256}`} long />}
        </View>
        {found.pinned === false ? (
          <Notice tone="warning" icon={TriangleAlert} title={t('Nicht festgelegt')} testID="own-program-unpinned">
            <Text className="text-sm">{t('Agentbox prüft nur, ob das Skript noch genau dieses ist, nicht was es herunterlädt. Es läuft als derselbe Benutzer wie Ace und deine Agents und könnte ihre Dateien, Anmeldungen und Schlüssel lesen oder ändern. Root Rechte bekommt es nicht.')}</Text>
          </Notice>
        ) : found.source === 'download' ? (
          <Notice tone="warning" icon={TriangleAlert} title={t('Bevor du zustimmst')} testID="own-program-download">
            <Text className="text-sm">{t('Agentbox installiert genau die Datei mit dieser Prüfsumme. Das Programm läuft als derselbe Benutzer wie Ace und deine Agents.')}</Text>
          </Notice>
        ) : null}
        {!!otherWarning(found) && <Notice tone="warning" icon={TriangleAlert} title={t('Bevor du zustimmst')} testID="own-program-warning"><Text selectable className="text-sm">{boxText(otherWarning(found)!, lang)}</Text></Notice>}
        {guessesCommand(found) && (
          <Field label={t('Befehl')} hint={t('So rufen Ace und deine Agents das Programm auf. Agentbox hat ihn geraten. Steht in der Anleitung ein anderer, trag ihn hier ein.')}>
            <View className="flex-row items-center gap-2">
              <Input className="min-w-0 flex-1" value={command} onChangeText={setCommand} maxLength={64} autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => { if (renamed && isCommandName(command.trim())) look(command.trim()) }} testID="own-program-command" />
              {renamed && <Button variant="outline" disabled={busy || !isCommandName(command.trim())} onPress={() => look(command.trim())} testID="own-program-relook"><Text>{t('Nochmal ansehen')}</Text></Button>}
            </View>
          </Field>
        )}
        {!guessesCommand(found) && <Fact label={t('Befehl')} value={found.command} />}
        <Agree entry={{ kind: 'cli', runs: found.runs ?? `${found.name}@${found.version}`, publisher: found.publisher }} agreed={agreed} onChange={setAgreed} />
        {busy && renamed ? <Loading text={t('Das Programm wird gesucht …')} /> : <Button className="self-start" disabled={!agreed || busy || renamed} onPress={() => run(() => onAdd(found))} testID="own-program-add"><Text>{t('Installieren')}</Text></Button>}
      </>}
      {!!problem && <Problem text={problem} />}
    </ProgramDialog>
  )
}
