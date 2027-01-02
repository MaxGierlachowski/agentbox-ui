// Desktop input on the web build (web-input.web.ts): keyboard sending and files by paste / drop in
// the composer, drag & drop of cards, right-click menus. Native: no-ops, except the split view's handle.
import { useRef, type RefObject } from 'react'
import { PanResponder, type GestureResponderHandlers } from 'react-native'
import type { Upload } from '@shared/types'
import type { Attached } from './attachments'

export type DroppedImage = { uri: string; upload: Upload }
export function useComposerKeys(_ref: RefObject<unknown>, _opts: { onSend?: () => void; onAttach: (read: Promise<Attached>) => void; onMenuKey: (key: string) => boolean }) {}
/** A long dictation: the field shows its last line. */
export function useFollowText(_ref: RefObject<unknown>, _on: boolean, _text: string) {}
export function useCardDrag(_ref: RefObject<unknown>, _id: string, _onContextMenu?: (at: { x: number; y: number }) => void, _mime?: string, _draggable?: boolean) {}
export function useColumnDrop(_ref: RefObject<unknown>, _onDrop: (id: string) => void, _mime?: string): boolean { return false }
/** The split view's handle on a tablet: a finger drags it. Returns the handlers for the handle's view. */
export function useSplitResize(_ref: RefObject<unknown>, onResize: (dx: number) => void, onEnd?: () => void): GestureResponderHandlers {
  const latest = useRef({ onResize, onEnd })
  latest.current = { onResize, onEnd }
  const lastX = useRef(0)
  return useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { lastX.current = 0 },
    onPanResponderMove: (_e, g) => { latest.current.onResize(g.dx - lastX.current); lastX.current = g.dx },
    onPanResponderRelease: () => latest.current.onEnd?.(),
    onPanResponderTerminate: () => latest.current.onEnd?.(),
  })).current.panHandlers
}
export const isWebDesktop = false
/** Window-wide key handler (web); return true when the key was handled. */
export function useKeydown(_fn: (e: { key: string; meta: boolean; shift: boolean; alt: boolean; typing: boolean; prevented: boolean; preventDefault(): void }) => boolean | void) {}
export function useKeyboardInside(_ref: RefObject<unknown>, _open: boolean) {}
export function useFileDrop(_ref: RefObject<unknown>, _onFile: (f: File) => void): boolean { return false }
export const pickFile = async (_accept: string): Promise<File | null> => null
