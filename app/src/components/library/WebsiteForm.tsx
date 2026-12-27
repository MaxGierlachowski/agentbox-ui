// For what has no connection: the owner signs in in the box's own browser, and Ace uses the website there.
import { useState } from 'react'
import { View } from 'react-native'
import { BoxBrowser, openBoxBrowser, useBoxBrowser } from '@/components/setup/BoxBrowser'
import { Problem } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, errorText } from '@/lib/box-api'
import { saveSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { Field } from './parts'

const addressOf = (text: string) => {
  const url = /^https?:\/\//.test(text.trim()) ? text.trim() : `https://${text.trim()}`
  return /^https?:\/\/[^\s/.]+\.[^\s]+$/.test(url) ? url : null
}

export function WebsiteForm({ url = '', onDone }: { url?: string; onDone: () => void }) {
  const [text, setText] = useState(url)
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const usable = useBoxBrowser()
  const address = addressOf(text)
  const visit = () => {
    setProblem(null)
    setOpen(true)
    openBoxBrowser()
    boxPost<{ ok: boolean }>('browser/open', { url: address }).then((r) => { if (!r.ok) setProblem(t('Die Seite ließ sich im Browser deiner Agentbox nicht öffnen.')) }, (e) => setProblem(errorText(e)))
  }
  const done = () => saveSetup({ completed: ['browser'] }).then(onDone, (e) => setProblem(errorText(e)))
  return (
    <View className="gap-4" testID="website-form">
      <Text className="text-sm text-muted-foreground">{t('Deine Agentbox hat einen eigenen Browser. Melde dich dort einmal an, dann kann Ace die Website für dich benutzen. Dein Passwort sieht er nicht.')}</Text>
      {open && usable ? <BoxBrowser /> : <Field label={t('Welche Website?')}><Input value={text} onChangeText={setText} placeholder="example.com" autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('Welche Website?')} testID="website-url" /></Field>}
      {!usable && <BoxBrowser />}
      {!!problem && <Problem text={problem} />}
      {usable && (open
        ? <View className="flex-row flex-wrap gap-2"><Button onPress={done} testID="website-done"><Text>{t('Ich bin angemeldet')}</Text></Button><Button variant="ghost" onPress={() => setOpen(false)}><Text className="text-muted-foreground">{t('Andere Website')}</Text></Button></View>
        : <Button className="self-start" disabled={!address} onPress={visit} testID="website-open"><Text>{t('Browser öffnen')}</Text></Button>)}
    </View>
  )
}
