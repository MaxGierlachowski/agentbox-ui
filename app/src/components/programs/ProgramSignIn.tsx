// The sign in of a program, without its terminal: the page to open, the code to enter there, and what it asks.
import { useState } from 'react'
import { View } from 'react-native'
import { ExternalLink } from 'lucide-react-native'
import { Folded } from '@/components/library/finder-parts'
import { BoxBrowser, useBoxBrowser } from '@/components/setup/BoxBrowser'
import { Loading, Problem } from '@/components/setup/kit'
import type { useSignIn } from '@/components/setup/use-sign-in'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import type { LoginFlow } from '@/lib/box-api'
import { copyText } from '@/lib/clipboard'
import { t } from '@/lib/i18n'
import { optionLabel } from '@/lib/programs'

type SignIn = ReturnType<typeof useSignIn>

/** `copyCode`: the page asks for the code; else the code is only there to compare. */
export function ProgramSignIn({ name, signIn, copyCode }: { name: string; signIn: SignIn; copyCode: boolean }) {
  const { flow } = signIn
  const canUseBoxBrowser = useBoxBrowser()
  if (!flow) return <Loading text={t('{name} wird vorbereitet …', { name })} />
  const { url, code, question, inBox } = flow
  const ask = question && <Question key={question.id} name={name} question={question} onAnswer={signIn.answer} />
  // Where the box's browser cannot be shown, what the page says at the end can still be pasted.
  const inBoxBrowser = !!inBox && (canUseBoxBrowser || !question)
  const isMain = copyCode || signIn.blocked || !!ask
  return (
    <View className="gap-4" testID="program-signing-in">
      {!url && (ask || <Loading text={t('{name} wird vorbereitet …', { name })} />)}
      {!!url && inBoxBrowser && <>
        <BoxBrowser />
        {ask && <Folded title={t('Zeigt die Seite am Ende einen Code?')} testID="program-paste">{ask}</Folded>}
      </>}
      {!!url && !inBoxBrowser && <>
        {!!code && <View className="gap-1.5">
          <Text className="text-sm">{copyCode ? t('{name} fragt dich gleich nach diesem Code:', { name }) : t('Auf der Seite muss dieser Code stehen:')}</Text>
          <Text selectable className="self-start rounded-lg bg-muted px-4 py-2.5 font-mono text-2xl font-semibold tracking-widest" testID="program-code">{code}</Text>
        </View>}
        <Button className="self-start" variant={isMain ? 'default' : 'outline'} onPress={() => { if (code && copyCode) copyText(code); signIn.openPage() }} testID="program-open">
          <Text>{code && copyCode ? t('Code kopieren und {name} öffnen', { name }) : t('Seite von {name} öffnen', { name })}</Text><Icon as={ExternalLink} size={15} tone={isMain ? 'primary-foreground' : 'foreground'} />
        </Button>
        {ask}
      </>}
      {!!url && !question && <Loading text={t('Ich warte, bis du dort zugestimmt hast.')} />}
    </View>
  )
}

function Question({ name, question, onAnswer }: { name: string; question: NonNullable<LoginFlow['question']>; onAnswer: SignIn['answer'] }) {
  const { text, options, more, secret } = question
  const [value, setValue] = useState('')
  const send = () => { if (value.trim()) onAnswer({ text: value.trim() }) }
  return (
    <View className="gap-2.5" testID="program-question">
      <View className="gap-0.5"><Text className="text-xs text-muted-foreground">{t('{name} fragt:', { name })}</Text><Text className="text-sm font-medium">{text}</Text></View>
      {options.length > 0 && (
        <View className="flex-row flex-wrap gap-2">
          {options.map((option, i) => <Button key={option} size="sm" variant="outline" onPress={() => onAnswer({ option: i })} testID={`program-option-${i}`}><Text>{optionLabel(option)}</Text></Button>)}
          {more && <Button size="sm" variant="ghost" onPress={() => onAnswer({ more: true })} testID="program-more"><Text className="text-muted-foreground">{t('Weitere zeigen')}</Text></Button>}
        </View>
      )}
      {!options.length && <>
        <View className="flex-row items-center gap-2">
          <Input className="min-w-0 flex-1" value={value} onChangeText={setValue} onSubmitEditing={send} secureTextEntry={secret} autoCapitalize="none" autoCorrect={false} autoComplete="off" accessibilityLabel={text} testID="program-answer" />
          <Button disabled={!value.trim()} onPress={send} testID="program-send"><Text>{t('Weiter@@tour')}</Text></Button>
        </View>
        {secret && <Text className="text-xs text-muted-foreground">{t('Geht nur an {name} auf deiner Agentbox und steht in keinem Chat.', { name })}</Text>}
      </>}
    </View>
  )
}

/** Why it did not work, in the program's own words behind a fold. */
export function SignInProblem({ signIn }: { signIn: SignIn }) {
  if (!signIn.problem) return null
  return (
    <View className="gap-2">
      <Problem text={signIn.problem} />
      {!!signIn.details && <Folded title={t('Details')}><Text selectable className="text-xs text-muted-foreground">{signIn.details}</Text></Folded>}
    </View>
  )
}
