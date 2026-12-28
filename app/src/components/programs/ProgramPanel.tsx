// One installed program: how it is doing, signing in and out, a newer version, and removing it.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { SquareTerminal } from 'lucide-react-native'
import { EntryMark, Fact, Folded, TrustMark } from '@/components/library/finder-parts'
import { Field } from '@/components/library/parts'
import { useSignIn } from '@/components/setup/use-sign-in'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, tryBox, type LoginFlow } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import type { Program } from '@/lib/programs'
import { ProgramDialog } from './ProgramDialog'
import { ProgramSignIn, SignInProblem } from './ProgramSignIn'
import { ProgramState } from './ProgramState'

export function ProgramPanel({ program, onClose, onChange, onUpdate, onRemove }: { program: Program; onClose: () => void; onChange: () => Promise<void>; onUpdate: () => void; onRemove: () => Promise<void> }) {
  const { id, name, summary, trust, version, newVersion, signIn: account } = program
  const [command, setCommand] = useState(account?.command ?? '')
  const signIn = useSignIn(id, () => boxPost<LoginFlow>('programs/signIn', { id, ...(account?.command && { command }) }), onChange)
  useEffect(() => { if (program.flow) signIn.resume(program.flow) }, [program.flow?.flowId])
  const running = signIn.busy || !!signIn.flow
  const signOut = async () => {
    if (!(await confirm(t('Von {name} abmelden?', { name }), t('Ace und deine Agents können {name} dann nicht mehr benutzen, bis du dich wieder anmeldest.', { name }), t('Abmelden')))) return
    if (await tryBox(boxPost('programs/signOut', { id }))) await onChange()
  }
  return (
    <ProgramDialog onClose={onClose} title={name} testID={`program-${id}`}>
      <View className="flex-row items-center gap-3">
        <EntryMark id={id} icon={SquareTerminal} />
        <View className="min-w-0 flex-1 gap-1"><Text className="text-sm">{summary}</Text><View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5"><TrustMark trust={trust} /><ProgramState program={program} /></View></View>
      </View>
      {account?.state === 'out' && !running && <Text className="text-sm text-muted-foreground">{t('Du meldest dich einmal an. Danach können Ace und deine Coding Agents {name} auf dieser Agentbox benutzen.', { name })}</Text>}
      {account?.state === 'out' && !running && account.command !== null && (
        <Field label={t('Befehl zum Anmelden')} hint={t('Er steht in der Anleitung des Programms. Einen Schlüssel gibst du erst im nächsten Schritt ein.')}>
          <Input value={command} onChangeText={setCommand} autoCapitalize="none" autoCorrect={false} testID="program-command" />
        </Field>
      )}
      {running && <ProgramSignIn name={name} signIn={signIn} copyCode={!!account?.startsHere} />}
      <SignInProblem signIn={signIn} />
      <View className="flex-row flex-wrap items-center gap-2">
        {running && <Button variant="ghost" onPress={signIn.cancel} testID="program-cancel"><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>}
        {!running && account && account.state !== 'in' && <Button disabled={account.state === 'checking'} onPress={() => signIn.begin(!account.startsHere)} testID="program-sign-in"><Text>{t('Anmelden')}</Text></Button>}
        {!running && !!newVersion && <Button variant="outline" onPress={onUpdate} testID="program-update"><Text>{t('Neue Version nehmen')}</Text></Button>}
        {!running && account?.state === 'in' && account.canSignOut && <Button variant="outline" onPress={signOut} testID="program-sign-out"><Text>{t('Abmelden')}</Text></Button>}
        {!running && <Button variant="ghost" accessibilityLabel={t('{name} entfernen', { name })} onPress={onRemove} testID="tool-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
      </View>
      {!!version && <Folded title={t('Details')}><View className="gap-1.5"><Fact label={t('Version')} value={version} /><Fact label={t('Neue Version')} value={newVersion} /></View></Folded>}
    </ProgramDialog>
  )
}
