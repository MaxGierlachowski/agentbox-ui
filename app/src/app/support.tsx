// Support chat with the developer (lib/support.ts): from Settings → About, from the pairing screen (whoever cannot
// connect needs it most) and from the support page on GitHub Pages. Works without a backend.
import { useEffect, useRef, useState } from 'react'
import { Linking, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { Redirect, router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Send } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { BackLink, PageHeader } from '@/components/PageHeader'
import { dayLabel, hm, t } from '@/lib/i18n'
import { toast } from '@/lib/store'
import { loadSupport, markSupportRead, sendSupport, setSupportOpen, SUPPORT_PRIVACY_URL, supportEnabled } from '@/lib/support'
import type { ChatMessage } from '@mxgi/app-kit/chatwoot'
import { cn } from '@/lib/utils'
import { isWebDesktop } from '@/lib/web-input'

const POLL_MS = 6000
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'))

function Bubble({ text, fromTeam, author, at }: Pick<ChatMessage, 'text' | 'fromTeam'> & Partial<ChatMessage>) {
  const meta = [author, at && `${dayLabel(at / 1000)}, ${hm(at / 1000)}`].filter(Boolean).join(' · ')
  return (
    <View className={cn('max-w-[85%] gap-1', fromTeam ? 'self-start' : 'self-end')} testID={fromTeam ? 'support-reply' : 'support-own'}>
      <View className={cn('rounded-xl px-3.5 py-2.5', fromTeam ? 'bg-muted' : 'bg-primary')}>
        <Text selectable className={cn('text-touch', !fromTeam && 'text-primary-foreground')}>{text}</Text>
      </View>
      {!!meta && <Text className={cn('px-1 text-xs text-muted-foreground', !fromTeam && 'text-right')}>{meta}</Text>}
    </View>
  )
}

export default function SupportScreen() {
  const insets = useSafeAreaInsets()
  const scroll = useRef<ScrollViewInstance>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [offline, setOffline] = useState(false)

  const load = async () => {
    try {
      const next = await loadSupport()
      setMessages(next)
      setOffline(false)
      await markSupportRead(next)
    } catch { setOffline(true) }
  }

  useEffect(() => {
    if (!supportEnabled) return
    setSupportOpen(true)
    load()
    const id = setInterval(load, POLL_MS)
    return () => { clearInterval(id); setSupportOpen(false) }
  }, [])

  const send = async () => {
    const message = text.trim()
    if (!message || sending) return
    setSending(true)
    try {
      await sendSupport(message)
      setText('')
      await load()
    } catch {
      toast(t('Nachricht ist nicht angekommen. Versuch es gleich noch einmal.'), 'error')
    } finally { setSending(false) }
  }

  if (!supportEnabled) return <Redirect href="/" />

  return (
    <View className="flex-1 bg-background" testID="support-screen">
      <PageHeader title={t('Support')} onBack={goBack} />
      <KeyboardAvoider className="flex-1" restInset={insets.bottom}>
        <ScrollView ref={scroll} className="flex-1" contentContainerClassName="mx-auto w-full max-w-content gap-3 p-4" keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          <BackLink onBack={goBack} />
          <Bubble fromTeam text={t('Hallo! Wobei können wir helfen? Hier antwortet ein Mensch, meist innerhalb eines Tages.')} />
          {messages.map((m) => <Bubble key={m.id} {...m} />)}
        </ScrollView>
        <View className="border-t border-border">
          <View className="mx-auto w-full max-w-content gap-2 p-3">
            {offline && <Text className="text-xs text-destructive">{t('Der Support ist gerade nicht erreichbar.')}</Text>}
            <View className="flex-row items-end gap-2">
              <Input
                multiline
                className="max-h-32 flex-1 py-2"
                value={text}
                onChangeText={setText}
                maxLength={4000}
                placeholder={t('Nachricht an den Support …')}
                accessibilityLabel={t('Nachricht an den Support …')}
                testID="support-input"
                onKeyPress={(e) => {
                  const { key, shiftKey, isComposing } = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean }
                  if (isWebDesktop && key === 'Enter' && !shiftKey && !isComposing) { e.preventDefault(); send() }
                }}
              />
              <Button size="icon" disabled={sending || !text.trim()} onPress={send} accessibilityLabel={t('Senden')} testID="support-send"><Icon as={Send} size={18} tone="primary-foreground" /></Button>
            </View>
            <Text className="text-xs text-muted-foreground">
              {t('Deine Nachrichten gehen mit App-Version und Plattform an den Entwickler, nicht an dein Backend. Bitte keine Kopplungslinks oder Tokens schicken.')}{' '}
              <Text className="text-xs text-primary" accessibilityRole="link" onPress={() => Linking.openURL(SUPPORT_PRIVACY_URL)}>{t('Datenschutz')}</Text>
            </Text>
          </View>
        </View>
      </KeyboardAvoider>
    </View>
  )
}
