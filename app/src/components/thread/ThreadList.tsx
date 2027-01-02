// The messages of a thread, newest at the bottom. Native: an inverted FlashList (recycled cells, starts
// at the newest message, the composer sits right below). Web: ThreadList.web.tsx.
//
// Older pages (`older`): reaching the top loads the next page, once the list has settled at the newest
// message or the user dragged it. Inverted, the older rows are added at the end of the data, i.e. above
// the view: the offset (measured from the bottom) and so what the user looks at stay put.
import { useEffect, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react'
import { View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import type { BoxQuestion } from '@shared/boxes'
import type { CardHistory, ThreadMessage } from '@shared/types'
import { Spinner } from '@/components/ui/spinner'
import { SPACE } from '@/lib/type-scale'
import { useChatPad } from '@/components/ui/page'

// replies: the Chat tab's line under the first message ("3 Antworten", ADR 0022).
export type Row = { key: string; kind: 'msg'; m: ThreadMessage } | { key: string; kind: 'tools'; ms: ThreadMessage[] } | { key: string; kind: 'stream'; text: string } | { key: string; kind: 'prompts' } | { key: string; kind: 'replies'; n: number } | { key: string; kind: 'answer'; entry: CardHistory } | { key: string; kind: 'question'; q: BoxQuestion }

/** Paging back through a long thread (store.loadOlderMessages). `load` gets a hook that runs right before the page lands. */
export type OlderPages = { more: boolean; loading: boolean; load: (beforePrepend: () => void) => void }
/** `scrollToNewest`: back to the newest row, right above the composer (the keyboard came up). */
export type ThreadListHandle = { scrollToNewest: () => void }

// The gap between rows is part of every row: half above, half below (SPACE.chatGap between two rows), and the
// list's ends are 16 as before. Not FlashList's ItemSeparatorComponent: that one sits in the cell of the row
// below and exists only while data[index + 1] does, so it is missing from a row's first measured height when
// that row was the oldest (the cache, before an older page or the full history arrived) and depends on the
// cell being measured again; on a phone a message then touched the card above it. Here the row's height never
// depends on its neighbours or on when they load.
const HALF_GAP = SPACE.chatGap / 2
const END = Math.max(0, 16 - HALF_GAP)
const ROW = { paddingVertical: HALF_GAP }
const noop = () => {}

/** `rows` come newest first (row 0 sits at the bottom of the screen). */
export function ThreadList<R extends { key: string; kind: string }>({ ref, rows, renderRow, footer, bottomInset = 0, padX, older, focusKey }: { ref?: Ref<ThreadListHandle>; rows: R[]; renderRow: (r: R) => ReactElement; footer?: ReactElement; /** Room below the newest row (e.g. for a pill floating above the composer). */ bottomInset?: number; /** Side padding (default: the chat's, useChatPad()). */ padX?: number; older?: OlderPages; /** A row to scroll into view (a search hit). */ focusKey?: string | null }) {
  const list = useRef<FlashListRef<R>>(null)
  const chatPad = useChatPad()
  const [armed, setArmed] = useState(false)
  const focusIndex = focusKey ? rows.findIndex((r) => r.key === focusKey) : -1
  // Inverted: offset 0 is the newest row at the bottom.
  useImperativeHandle(ref, () => ({ scrollToNewest: () => list.current?.scrollToOffset({ offset: 0, animated: true }) }), [])

  useEffect(() => {
    if (focusIndex < 0) return
    const t = setTimeout(() => list.current?.scrollToIndex({ index: focusIndex, viewPosition: 0.5, animated: false }), 50)
    return () => clearTimeout(t)
  }, [focusKey, focusIndex >= 0])

  const loadOlder = () => { if (armed && older?.more && !older.loading) older.load(noop) }
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    if (!armed) { if (!focusKey && contentOffset.y <= 2) setArmed(true); return }
    // Armed while already near the top (onEndReached fired before): load from here.
    if (contentSize.height - layoutMeasurement.height - contentOffset.y < layoutMeasurement.height * 0.5) loadOlder()
  }
  return (
    <FlashList
      ref={list}
      inverted
      data={rows}
      keyExtractor={(r) => r.key}
      getItemType={(r) => (r.kind === 'msg' && 'm' in r ? (r as unknown as { m: { role: string } }).m.role : r.kind)}
      // Inverted: the content's top edge is the bottom of the screen.
      contentContainerStyle={{ paddingHorizontal: padX ?? chatPad, paddingTop: END + bottomInset, paddingBottom: END }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      renderItem={({ item }) => <View style={ROW}>{renderRow(item)}</View>}
      onScroll={onScroll}
      onScrollBeginDrag={() => setArmed(true)}
      onEndReached={loadOlder}
      onEndReachedThreshold={0.5}
      ListFooterComponent={(
        <>
          {footer}
          {older?.more && <View className="items-center py-2" testID="load-older"><Spinner /></View>}
        </>
      )}
    />
  )
}
