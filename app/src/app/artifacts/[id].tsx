import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArtifactsView } from '@/components/artifacts/Artifacts'
import { openThread, sessionOf, setTab, useStore } from '@/lib/store'
import { showArtifactSource } from '@/lib/nav'

/**
 * A chat's artifacts as a screen (phone, ADR 0044). The wide layout shows the same view in the pane next to the
 * board. "Open in chat" for this chat goes back to it (scrolled to the message); "All artifacts" to the tab.
 */
export default function ArtifactsScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>()
  const id = decodeURIComponent(raw)
  const title = useStore((s) => sessionOf(s, id)?.title || '')
  const insets = useSafeAreaInsets()
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <ArtifactsView
        session={id}
        embedded
        title={title}
        onBack={() => router.back()}
        onAll={() => { setTab('artifacts'); router.dismissTo('/') }}
        onSource={(c) => {
          if (c.id !== id) { showArtifactSource(c.id, c.msgId); return }
          router.back()
          openThread(id, { highlight: c.msgId })
        }}
      />
    </View>
  )
}
