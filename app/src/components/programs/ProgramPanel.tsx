// One installed program: how it is doing, signing in and out (with its terminal where the questions are misread), the setup
// of the owner's own program, a newer version, and removing it.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { SquareTerminal, TerminalSquare } from 'lucide-react-native'
import { EntryMark, Fact, Folded, TrustMark } from '@/components/library/finder-parts'
import { Field } from '@/components/library/parts'
import { useSignIn } from '@/components/setup/use-sign-in'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, tryBox, type LoginFlow } from '@/lib/box-api'
import { confirm } from '@/lib/confirm'
import { t } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { isOwner } from '@/lib/program-setup'
import type { Program } from '@/lib/programs'
import { ProgramDialog } from './ProgramDialog'
import { ProgramSignIn, SignInProblem } from './ProgramSignIn'
import { ProgramSetup } from './ProgramSetup'
import { ProgramState } from './ProgramState'
import { ProgramTerminal } from './ProgramTerminal'

export function ProgramPanel({ program, onClose, onChange, onUpdate, onRemove }: { program: Program; onClose: () => void; onChange: () => Promise<void>; onUpdate: () => void; onRemove: () => Promise<void> }) {
  const { id, name, summary, trust, version, newVersion, signIn: account, setup } = program
  const owner = isOwner(useMe())
  // A box from before ADR 0030 leaves `setup` out: the sign in command is typed here, and there is no terminal.
  const older = setup === undefined
  const [command, setCommand] = useState(account?.command ?? '')
  const [terminal, setTerminal] = useState(false)
  const signIn = useSignIn(id, () => boxPost<LoginFlow>('programs/signIn', { id, ...(older && account?.command && { command }) }), onChange)
  useEffect(() => { if (program.flow) signIn.resume(program.flow) }, [program.flow?.flowId])
  const running = signIn.busy || !!signIn.flow
  // The owner's own program is signed in and set up by the owner alone.
  const mine = !setup || owner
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
      {account?.state === 'out' && !running && mine && <Text className="text-sm text-muted-foreground">{t('Du meldest dich einmal an. Danach können Ace und deine Coding Agents {name} auf dieser Agentbox benutzen.', { name })}</Text>}
      {account?.state === 'out' && !running && older && account.command !== null && (
        <Field label={t('Befehl zum Anmelden')} hint={t('Er steht in der Anleitung des Programms. Einen Schlüssel gibst du erst im nächsten Schritt ein.')}>
          <Input value={command} onChangeText={setCommand} autoCapitalize="none" autoCorrect={false} testID="program-command" />
        </Field>
      )}
      {account?.state !== 'in' && !mine && <Text className="text-sm text-muted-foreground" testID="program-owner-only">{t('Nur wer die Agentbox besitzt, meldet {name} an und richtet es ein.', { name })}</Text>}
      {running && <ProgramSignIn name={name} signIn={signIn} copyCode={!!account?.startsHere} />}
      {running && !!signIn.flow && terminal && <ProgramTerminal flowId={signIn.flow.flowId} name={name} />}
      <SignInProblem signIn={signIn} />
      <View className="flex-row flex-wrap items-center gap-2">
        {running && !!signIn.flow && owner && !older && <Button variant="outline" onPress={() => setTerminal(!terminal)} testID="program-terminal-toggle"><Icon as={TerminalSquare} size={15} /><Text>{terminal ? t('Terminal ausblenden') : t('Terminal zeigen')}</Text></Button>}
        {running && <Button variant="ghost" onPress={signIn.cancel} testID="program-cancel"><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>}
        {!running && account && account.state !== 'in' && mine && <Button disabled={account.state === 'checking'} onPress={() => { setTerminal(false); signIn.begin(!account.startsHere) }} testID="program-sign-in"><Text>{t('Anmelden')}</Text></Button>}
        {!running && !!newVersion && <Button variant="outline" onPress={onUpdate} testID="program-update"><Text>{t('Neue Version nehmen')}</Text></Button>}
        {!running && account?.state === 'in' && account.canSignOut && <Button variant="outline" onPress={signOut} testID="program-sign-out"><Text>{t('Abmelden')}</Text></Button>}
        {!running && <Button variant="ghost" accessibilityLabel={t('{name} entfernen', { name })} onPress={onRemove} testID="tool-remove"><Text className="text-destructive">{t('Entfernen')}</Text></Button>}
      </View>
      {!running && owner && !!setup && <ProgramSetup key={JSON.stringify(setup)} id={id} name={name} setup={setup} onSaved={onChange} />}
      {!!version && <Folded title={t('Details')}><View className="gap-1.5"><Fact label={t('Version')} value={version} /><Fact label={t('Neue Version')} value={newVersion} /></View></Folded>}
    </ProgramDialog>
  )
}
