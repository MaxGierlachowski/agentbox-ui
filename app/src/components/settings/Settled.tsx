// A section whose groups load on their own shows placeholders of a fixed height until all of them have their data,
// so nothing on the page moves afterwards. A group says so with useSettled().
import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { SECTION_GAP } from '@/components/ui/page'

const Report = createContext<(id: string, ready: boolean) => void>(() => {})
/** A group that never answers must not hide the others. */
const LONGEST_MS = 8000

export function useSettled(ready: boolean) {
  const id = useId()
  const report = useContext(Report)
  useEffect(() => { report(id, ready) }, [id, ready, report])
}

/** Grey cards in the place of settings that are still loading. */
export const Placeholder = ({ heights = [160, 280, 200] }: { heights?: number[] }) => (
  <View className={SECTION_GAP} aria-busy testID="settings-placeholder">
    {heights.map((height, i) => <View key={i} style={{ height }} className="rounded-xl border border-border bg-muted/40 web:animate-pulse" />)}
  </View>
)

export function Settled({ children }: { children: ReactNode }) {
  const [groups, setGroups] = useState<Record<string, boolean>>({})
  const [shown, setShown] = useState(false)
  const report = useCallback((id: string, ready: boolean) => setGroups((all) => ({ ...all, [id]: ready })), [])
  const list = Object.values(groups)
  const ready = list.length > 0 && list.every(Boolean)
  useEffect(() => { if (ready) setShown(true) }, [ready])
  useEffect(() => { const timer = setTimeout(() => setShown(true), LONGEST_MS); return () => clearTimeout(timer) }, [])
  return (
    <Report.Provider value={report}>
      {!shown && <Placeholder />}
      <View className={SECTION_GAP} style={shown ? undefined : { display: 'none' }}>{children}</View>
    </Report.Provider>
  )
}
