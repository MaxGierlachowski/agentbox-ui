// The terminal of a running sign in (agentbox: programs/screen and programs/type, ADR 0031), for when the box reads the
// program's questions wrong. Only the owner sees it; what was typed as secret shows as •••.
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CornerDownLeft, Eye, EyeOff } from 'lucide-react-native'
import { Loading } from '@/components/setup/kit'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxGet, boxPost, errorText } from '@/lib/box-api'
import { ApiError } from '@/lib/connection'
import { t } from '@/lib/i18n'
import type { ProgramKey, ProgramScreen } from '@/lib/programs'
import { toast } from '@/lib/store'

const KEYS: { key: ProgramKey; label: () => string; icon?: typeof ArrowUp }[] = [
  { key: 'enter', label: () => 'Enter', icon: CornerDownLeft },
  { key: 'up', label: () => t('Pfeil hoch'), icon: ArrowUp },
  { key: 'down', label: () => t('Pfeil runter'), icon: ArrowDown },
  { key: 'left', label: () => t('Pfeil links'), icon: ArrowLeft },
  { key: 'right', label: () => t('Pfeil rechts'), icon: ArrowRight },
  { key: 'space', label: () => t('Leertaste') },
  { key: 'tab', label: () => 'Tab' },
  { key: 'backspace', label: () => t('Löschen') },
  { key: 'escape', label: () => 'Esc' },
  { key: 'ctrl-c', label: () => t('Strg+C') },
]

export function ProgramTerminal({ flowId, name }: { flowId: string; name: string }) {
  const [screen, setScreen] = useState<ProgramScreen>()
  const [text, setText] = useState('')
  const [secret, setSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  // A box that cannot show it answers 404; the guided view stays.
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let over = false
    const look = () => boxGet<ProgramScreen>('programs/screen', { flowId }).then((s) => { if (!over) setScreen(s) }, (e) => {
      if (!over && e instanceof ApiError && e.status === 404) { setMissing(true); clearInterval(timer) }
    })
    const timer = setInterval(look, 1000)
    look()
    return () => { over = true; clearInterval(timer) }
  }, [flowId])
  const type = async (input: { text?: string; secret?: boolean; keys?: ProgramKey[] }) => {
    setBusy(true)
    try { setScreen(await boxPost<ProgramScreen>('programs/type', { flowId, ...input })) } catch (e) { toast(errorText(e), 'error') }
    setBusy(false)
  }
  const send = async () => {
    if (!text) return
    await type({ text, ...(secret && { secret: true }), keys: ['enter'] })
    setText('')
  }
  if (missing) return <Text className="text-sm text-muted-foreground" testID="program-terminal-missing">{t('Diese Agentbox kann das Terminal noch nicht zeigen. Aktualisiere sie, dann geht es.')}</Text>
  return (
    <View className="gap-2.5" testID="program-terminal">
      <Text className="text-xs text-muted-foreground">{t('Das zeigt {name} gerade. Antworte hier, wenn die Fragen oben nicht passen.', { name })}</Text>
      {!screen ? <Loading text={t('Das Terminal wird geladen …')} /> : (
        <ScrollView horizontal className="rounded-lg border border-border bg-muted" contentContainerClassName="min-w-full p-3" testID="program-screen">
          <View>
            {(screen.lines.length ? screen.lines : ['']).map((line, row) => (
              <Text key={row} selectable className="font-mono text-xs leading-5">
                {row === screen.cursor.row ? <>{line.slice(0, screen.cursor.col)}<Text className="bg-foreground font-mono text-xs text-background">{line[screen.cursor.col] ?? ' '}</Text>{line.slice(screen.cursor.col + 1)}</> : line || ' '}
              </Text>
            ))}
          </View>
        </ScrollView>
      )}
      <View className="flex-row items-center gap-2">
        <Input className="min-w-0 flex-1 font-mono" value={text} onChangeText={setText} onSubmitEditing={send} secureTextEntry={secret} autoCapitalize="none" autoCorrect={false} autoComplete="off" maxLength={20_000} placeholder={secret ? t('Geheime Eingabe') : t('Eingabe')} accessibilityLabel={t('Eingabe für {name}', { name })} testID="terminal-text" />
        <Button size="icon" variant="ghost" accessibilityLabel={secret ? t('Eingabe zeigen') : t('Eingabe verbergen')} accessibilityState={{ selected: secret }} onPress={() => setSecret(!secret)} testID="terminal-secret"><Icon as={secret ? EyeOff : Eye} size={16} /></Button>
        <Button disabled={!text || busy} onPress={send} testID="terminal-send"><Text>{t('Senden')}</Text></Button>
      </View>
      {secret && <Text className="text-xs text-muted-foreground">{t('Wird verdeckt und steht danach auch hier nur als •••.')}</Text>}
      <View className="flex-row flex-wrap gap-1.5">
        {KEYS.map(({ key, label, icon }) => (
          <Button key={key} size="sm" variant="outline" disabled={busy} accessibilityLabel={label()} onPress={() => type({ keys: [key] })} testID={`terminal-key-${key}`}>
            {icon ? <Icon as={icon} size={14} /> : <Text className="font-mono text-xs">{label()}</Text>}
          </Button>
        ))}
      </View>
    </View>
  )
}
