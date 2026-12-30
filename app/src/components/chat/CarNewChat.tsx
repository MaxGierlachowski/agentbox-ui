import { useCan } from '@/lib/me'
import { usePresentation } from '../ui/presentation'
import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { Ellipsis, X } from 'lucide-react-native'
import { DEFAULT_MODEL, decodeChoice } from '@/lib/models'
import { showThread } from '@/lib/nav'
import { toast } from '@/lib/store'
import { takeSharedDraft } from '@/lib/share'
import { t } from '@/lib/i18n'
import { Button } from '../ui/button'
import { Text } from '../ui/text'
import { Icon } from '../ui/icon'
import { Switch } from '../ui/switch'
import { OfflineBanner } from '../SyncBar'
import { Composer } from '../Composer'
import { ModelPicker, useModelOptions } from '../ModelPicker'
import { LabelPicker } from '../places/Places'
import { ChatPlace, useChatPlace } from './ChatPlace'
import { Ideas } from './Ideas'

type NewChatProps = { close: () => void; replace?: boolean }

export function NewChatLayout({ children, ...props }: NewChatProps & { children: ReactNode }) {
  const create = useCan('cards.create')
  return usePresentation().voiceFirst && create ? <CarNewChat {...props} /> : <>{children}</>
}

function CarNewChat({ close, replace = false }: NewChatProps) {
  const [initial, setInitial] = useState(() => ({ text: takeSharedDraft()?.text }))
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [draft, setDraft] = useState(false)
  const [locked, setLocked] = useState(false)
  const [more, setMore] = useState(false)
  const [text, setText] = useState('')
  const models = useModelOptions()
  const place = useChatPlace()
  const changes = Number(model !== DEFAULT_MODEL) + Number(!!place.label) + Number(draft)
  return (
    <View className="w-full max-w-[880px] flex-1 self-center bg-background">
      <View className="flex-row items-center gap-3 border-b border-border px-4 py-2.5">
        <Text className="min-w-0 flex-1 text-2xl font-semibold tracking-tight">{t('Neuer Chat')}</Text>
        <Button variant="outline" disabled={locked} onPress={() => setMore(!more)}>
          {!more && <Icon as={Ellipsis} />}
          <Text>{more ? t('Fertig') : t('Mehr') + (changes ? ' · ' + changes : '')}</Text>
        </Button>
        <Button variant="outline" size="icon" onPress={close} accessibilityLabel={t('Schließen')}><Icon as={X} /></Button>
      </View>
      <OfflineBanner />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-3 p-4">
        {more && <>
          {models && <ModelPicker wide={false} options={models} value={model} onChange={setModel} />}
          <LabelPicker project={place.project} value={place.label} onChange={place.pickLabel} />
          <View className="flex-row items-center gap-3">
            <Text className="flex-1">{t('Anlegen, ohne zu starten')}</Text>
            <Switch value={draft} onValueChange={setDraft} accessibilityLabel={t('Anlegen, ohne zu starten')} />
          </View>
          {!text.trim() && <Ideas text={text} onPick={(idea) => { setInitial({ text: idea.text }); place.pickIdea(idea.project); setMore(false) }} />}
        </>}
        {/* Keep the composer mounted while choosing options, including file and image picks. */}
        <View className="gap-3" style={more ? { display: 'none' } : undefined}>
          <ChatPlace place={place} wide={false} disabled={locked} />
          <Composer
            newChat={{ draft, setLocked }}
            initial={initial}
            draftKey={place.draftKey}
            onText={setText}
            placeholder={t('Worum geht es?')}
            onSend={async (message) => {
              const session = await place.start({ ...message, draft, ...decodeChoice(model) }).catch((error) => { toast(String(error), 'error'); return null })
              if (!session) return false
              showThread(session.id, { replace })
            }}
          />
        </View>
      </ScrollView>
    </View>
  )
}
