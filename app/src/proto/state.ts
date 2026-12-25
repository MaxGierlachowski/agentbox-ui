// The prototype's state (proto/core.js), shared with its dashboard part.
import { useSyncExternalStore } from 'react'

export type StepId = 'ai' | 'you' | 'code' | 'apps' | 'skills' | 'routines' | 'phone' | 'rules' | 'browser'
export type Role = 'software' | 'finance' | 'founder' | 'support' | 'marketing' | 'personal'
export type Box = { id: string; name: string; location: string; buildAt: number; restartAt?: number; stopped?: boolean; setup?: boolean; trial: boolean; createdAt: number }
export type First = { title: string; prompt: string; at: number; doneAt?: number }
export type Data = {
  ai?: { via: 'plan' | 'key'; second?: boolean }
  you?: { text?: string }
  code?: { providers: string[]; repos: string[] }
  apps?: { ids: string[] }
  skills?: { ids: string[] }
  routines?: { ids: string[]; times: Record<string, string> }
  phone?: { name: string }
  rules?: { ids: string[]; own: string[] }
  browser?: { ids: string[] }
}
export type ProtoState = {
  stage: string
  page: string
  user: { name: string; email: string; via: string }
  box: string | null
  boxes: Box[]
  role: Role | null
  open: Partial<Record<StepId, 'done' | 'later' | 'hidden'>>
  data: Data
  chatAt: number
  setup: StepId | null
  settings?: string | null
  first: First | null
  sample: boolean
  run: number
}
type Store = { get(): ProtoState; set(p: Partial<ProtoState> | ((s: ProtoState) => Partial<ProtoState>)): void; sub(f: () => void): () => void; newName(): string }

export const proto: Store | undefined = typeof window === 'undefined' ? undefined : (window as unknown as { __proto?: Store }).__proto
const none = () => () => {}
export function useProto<T>(select: (s: ProtoState) => T): T {
  return useSyncExternalStore(proto ? proto.sub : none, () => select(proto!.get()))
}
export const currentBox = (s: ProtoState) => s.boxes.find((b) => b.id === s.box)
export const boxName = () => currentBox(proto!.get())?.name ?? 'your Agentbox'
export const BUILD_MS = 75_000
export const progressOf = (box?: Box, now = Date.now()) => (box ? Math.min(1, Math.max(0, (now - (box.restartAt ?? box.buildAt)) / (box.restartAt ? 6000 : BUILD_MS))) : 1)
export const account = (page: 'boxes' | 'access' | 'billing' | 'account') => proto!.set({ stage: 'saas', page })

/** A step is finished, with what the person picked. */
export function finish<K extends StepId>(id: K, data: K extends keyof Data ? Data[K] : never) {
  proto!.set((s) => ({ open: { ...s.open, [id]: 'done' }, data: { ...s.data, [id]: data } }))
}
export const patchData = <K extends keyof Data>(id: K, data: Data[K]) => proto!.set((s) => ({ data: { ...s.data, [id]: data } }))
export const setOpen = (id: StepId, v: 'done' | 'later' | 'hidden') => proto!.set((s) => ({ open: { ...s.open, [id]: v } }))
export const showSetup = (id: StepId | null) => proto!.set({ setup: id })
