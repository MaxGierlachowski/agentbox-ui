// Questions and notices inside the page (Ask in Proto.tsx shows them).
export type Question = { title: string; message: string; action: string; cancel: boolean }
type Open = Question & { answer: (yes: boolean) => void }

let open: Open | null = null
const subs = new Set<() => void>()
const set = (next: Open | null) => { open = next; subs.forEach((f) => f()) }

export const ask = (q: Question) => new Promise<boolean>((resolve) => {
  open?.answer(false)
  set({ ...q, answer: (yes) => { set(null); resolve(yes) } })
})
export const question = () => open
export const onQuestion = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
