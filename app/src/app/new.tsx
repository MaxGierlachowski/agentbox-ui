import { NewChatLayout } from '@/components/chat/CarNewChat'
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { ChatPlace, useChatPlace } from '@/components/chat/ChatPlace'
import { Ideas } from '@/components/chat/Ideas'
import { Composer, fileUpload, type Picked } from '@/components/Composer'
import { KeyboardAvoider } from '@/components/KeyboardAvoider'
import { WorkspacePicker } from '@/components/WorkspacePicker'
import { ModelPicker, useModelOptions } from '@/components/ModelPicker'
import { LabelPicker } from '@/components/places/Places'
import { toast } from '@/lib/store'
import { DEFAULT_MODEL, decodeChoice } from '@/lib/models'
import { showThread } from '@/lib/nav'
import { takeSharedDraft } from '@/lib/share'
import { t } from '@/lib/i18n'
import { useCan } from '@/lib/me'
import { NotAllowed } from '@/components/people/Watching'

/** New chat. Also the target of "Share → Agentbox" (text and/or image prefilled). */
export default function NewChat() {
  return <NewChatLayout close={() => router.back()} replace><NewChatScreen /></NewChatLayout>
}

function NewChatScreen() {
  const insets = useSafeAreaInsets()
  const [initial, setInitial] = useState<{ text?: string; images?: Picked[] } | undefined>()
  // The screen unmounts when it closes: a choice made without sending is gone the next time (default again).
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [text, setText] = useState('')
  const place = useChatPlace()
  const models = useModelOptions()
  const create = useCan('cards.create')
  useEffect(() => {
    const d = takeSharedDraft()
    if (!d) return
    ;(async () => {
      const images: Picked[] = []
      if (d.imageUri) {
        try { images.push({ uri: d.imageUri, upload: await fileUpload(d.imageUri, d.mimeType || 'image/jpeg', 'shared-image') }) } catch { toast(t('Bild nicht verfügbar'), 'error') }
      }
      setInitial({ text: d.text, images })
    })()
  }, [])
  return (
    // The home indicator's inset only while the keyboard is closed (no double gap above the keyboard).
    <KeyboardAvoider className="flex-1 bg-background" restInset={insets.bottom}>
      <View className="flex-row items-center gap-2 border-b border-border px-2 pb-1" style={{ paddingTop: insets.top + 2 }}>
        <Button variant="ghost" size="icon" onPress={() => router.back()} accessibilityLabel={t('Schließen')}><Icon as={X} /></Button>
        <Text className="flex-1 text-[17px] font-semibold">{t('Neuer Chat')}</Text>
      </View>
      {!create ? <NotAllowed who={t('wer Karten anlegen darf')} /> : <><ScrollView className="flex-1" contentContainerClassName="gap-3 p-4" keyboardShouldPersistTaps="handled">
        <ChatPlace place={place} wide={false} />
        <WorkspacePicker project={place.project} edited={!!text || !!initial || !!place.label || !!place.bot || model !== DEFAULT_MODEL} />
        {models && <ModelPicker wide={false} options={models} value={model} onChange={setModel} />}
        <LabelPicker project={place.project} value={place.label} onChange={place.pickLabel} />
      </ScrollView>
      <Ideas row text={text} onPick={(idea) => { setInitial({ text: idea.text }); place.pickIdea(idea.project) }} />
      <View>
        <Composer
          autoFocus={!initial}
          onText={setText}
          initial={initial}
          placeholder={t('Worum geht es?')}
          onSend={async (msg) => {
            const s = await place.start({ ...msg, ...decodeChoice(model) }).catch((e) => { toast(e instanceof Error ? e.message : String(e), 'error'); return null })
            if (!s) return false
            showThread(s.id, { replace: true })
          }}
        />
      </View></>}
    </KeyboardAvoider>
  )
}
