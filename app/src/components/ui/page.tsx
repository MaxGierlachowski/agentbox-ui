// One layout for every tab (Board, Inbox, Skills & MCPs, plugin tabs): the area the tabs share measures its
// own width (the chat pane next to it takes space, so the window's width says little) and tells each tab
// which size it has. Same outer padding, toolbar and breakpoints everywhere; docs/design.md "Layout".
import { useCarMode } from '@/lib/car-mode'
import { Activity, createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { View, useWindowDimensions, type ViewStyle } from 'react-native'
import { isWebDesktop as D } from '@/lib/web-input'
import { cn } from '@/lib/utils'
import { perfFirst, perfShown } from '@/lib/perf'
import { SPACE } from '@/lib/type-scale'

/** compact < 720 px (phones, a narrow window, a window with a wide chat pane) · medium 720–1199 · wide ≥ 1200. */
export type PageSize = 'compact' | 'medium' | 'wide'
export const PAGE_MEDIUM = 720
export const PAGE_WIDE = 1200
/**
 * The side margin of a phone (touch, compact): the header's title, chat rows, composer, toolbars, lists, board
 * cards and the people bar all start here. A number on purpose: NativeWind inlines rem as 14 on native and the
 * web as 16, so a class (`px-4`) would put them 2 px apart on a phone's browser.
 */
export const PHONE_EDGE = 14
/** Outer padding of a tab (toolbar, lists, board): 20 px (a narrow window: PHONE_EDGE on touch, 16 with a mouse). */
export const PAGE_PAD: Record<PageSize, number> = { compact: D ? 16 : PHONE_EDGE, medium: 20, wide: 20 }
/**
 * Height of the phone's and tablet's bottom bar without the home indicator's inset: 64 dp on touch (clear room
 * above the icon and its badge, also at font scale 1.3), 56 px with a mouse. Things floating above it follow it.
 */
export const BOTTOM_BAR = D ? 56 : 64
/** The bar's top line above the screen's bottom (without the inset): BOTTOM_BAR and its 1 px border; what floats above
 * the bar keeps its distance from this line (touch; with a mouse the old offsets stay). */
export const BAR_TOP = BOTTOM_BAR + (D ? 0 : 1)
/** A header button on touch screens: 44 dp wide and high (a number, see PHONE_EDGE), its 20 dp glyph in the middle. */
export const HEADER_BUTTON = 44
/** Padding that puts the glyph of a header button (HEADER_BUTTON, 20 dp icon) on the page's edge. */
export const glyphEdge = (pad: number, icon = 20) => Math.max(0, pad - (HEADER_BUTTON - icon) / 2)
/**
 * Side margin of a chat (ThreadList): a phone's or tablet's full-screen chat on the page's edge like its header
 * (PHONE_EDGE, the tablet's 20); with a mouse and in the pane next to the board (window ≥ 1024, layoutFor's
 * desktop) SPACE.chatPad as before.
 */
export function useChatPad(embedded = false) {
  const { width } = useWindowDimensions()
  return D || embedded || width >= 1024 ? SPACE.chatPad : pageFor(width).pad
}
/** Style of a header's icon button on touch (with `size="icon"`; its class would be 42 dp on native, 48 on the web). */
export const HEADER_ICON = { width: HEADER_BUTTON, height: HEADER_BUTTON }
/** A small text button's side padding in a touch header, as a number (its px-3 differs between native and the web). */
export const TEXT_BUTTON_X = 12
/**
 * A feed row that lights up when pressed or open (Chat tab, box chat): on touch its own padding (ROW_PAD) plus its
 * 1 px border reach out past the page edge (ROW_BLEED), so the avatar and the text sit on the edge and the light
 * reaches a little beyond. The list pads by pad - ROW_BLEED; with a mouse nothing changes (the row's px-2).
 */
export const ROW_PAD = 8
export const ROW_BLEED = D ? 0 : ROW_PAD + 1
export const ROW_X: ViewStyle | undefined = D ? undefined : { paddingHorizontal: ROW_PAD }
/** Touch: the page's side padding as a number (rem differs between native and the web); with a mouse undefined. */
export function useEdge(on = true): ViewStyle | undefined {
  const { pad } = usePage()
  return on && !D ? { paddingHorizontal: pad } : undefined
}
/** A board column side by side is at least this wide (touch: cards have larger text); more columns than fit scroll sideways. */
export const BOARD_COLUMN_MIN = D ? 208 : 236
/** The gap between board columns. */
export const PAGE_GAP = D ? 14 : 16
/** Between the sections of a page (Settings, Heute): 28 with a mouse, 32 on a phone. */
export const SECTION_GAP = D ? 'gap-7' : 'gap-8'
/** A readable line: text inside a row or card stops here, the row itself stays as wide as the tab. */
export const MEASURE = 700

export type Page = { size: PageSize; width: number; pad: number }
export const pageSize = (width: number): PageSize => (width >= PAGE_WIDE ? 'wide' : width >= PAGE_MEDIUM ? 'medium' : 'compact')
export const pageFor = (width: number): Page => { const size = pageSize(width); return { size, width, pad: PAGE_PAD[size] } }

/** Columns of a card grid (Skills & MCPs): 1 compact, 2 medium, 3 wide, 4 from 1600 px. */
export const gridColumns = ({ size, width }: Page) => (size === 'compact' ? 1 : size === 'medium' ? 2 : width >= 1600 ? 4 : 3)

/**
 * Width of a board column: undefined while `n` columns fit side by side with BOARD_COLUMN_MIN each (they
 * share the width, flex-1), else a fixed width and the row scrolls. `perScreen` (tablet): that many per screen.
 */
export function boardColumnWidth({ width, pad }: Page, n: number, perScreen?: number) {
  const space = width - 2 * pad
  if (perScreen) return Math.max(BOARD_COLUMN_MIN, (space - PAGE_GAP * (perScreen - 1)) / perScreen)
  return (space - PAGE_GAP * (n - 1)) / n >= BOARD_COLUMN_MIN ? undefined : BOARD_COLUMN_MIN
}

const PageContext = createContext<Page | null>(null)

/** The page the tab is on; outside a TabArea, from the window (a tab rendered alone). */
export function usePage(): Page {
  const page = useContext(PageContext)
  const { width } = useWindowDimensions()
  const car = useCarMode()
  return useMemo<Page>(() => {
    const measured = page ?? pageFor(width)
    if (!car) return measured
    // Dense tabs use one column until two comfortable panes fit.
    return { ...measured, size: measured.width >= PAGE_WIDE ? 'medium' : 'compact' }
  }, [car, page, width])
}

/**
 * The area the tabs share (next to the chat pane, under the header): measures itself (onLayout) and gives
 * every tab in it that width. Measured once for all tabs, so a hidden tab already has the right size when
 * it is shown (it does not lay out for a stale width first).
 */
export function TabArea({ children }: { children: ReactNode }) {
  const { width: win } = useWindowDimensions()
  const [width, setWidth] = useState(0)
  // One object per width: a new one on every render would re-render every tab reading it.
  const w = width || win
  const page = useMemo(() => pageFor(w), [w])
  return (
    <PageContext.Provider value={page}>
      <View className="min-w-0 flex-1" onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w > 0) setWidth(w) }}>
        {children}
      </View>
    </PageContext.Provider>
  )
}

/**
 * One tab in a TabArea. `hidden`: it stays mounted (state, scroll position) but is not shown, and inside a
 * React <Activity mode="hidden"> it does no work: no re-render on store updates (its effects, with their
 * store subscriptions, are paused until it is shown again), so a switch only renders the tab shown
 * (docs/performance.md). Pass children that do not change on every render of the parent (a memo'd root).
 */
export function TabPage({ id, children, hidden, testID }: { id: string; children: ReactNode; hidden?: boolean; testID?: string }) {
  const { size } = usePage()
  // Measurements only (lib/perf.ts): the tab is on screen.
  useLayoutEffect(() => { if (!hidden) { perfShown(`tab:${id}`); perfFirst(`tab:${id}`) } }, [hidden, id])
  return (
    <View className="min-w-0 flex-1" style={hidden ? HIDDEN : undefined} testID={testID} {...({ dataSet: { hkPage: size } } as object)}>
      <Activity mode={hidden ? 'hidden' : 'visible'}>{children}</Activity>
    </View>
  )
}
const HIDDEN: ViewStyle = { display: 'none' }

/** A tab's toolbar: the bordered bar above its content (filters, search, actions), padded like the page. */
export function TabBar({ children, className }: { children: ReactNode; className?: string }) {
  const { pad } = usePage()
  return <View className={cn('gap-2 border-b border-border py-2', className)} style={{ paddingHorizontal: pad }}>{children}</View>
}
