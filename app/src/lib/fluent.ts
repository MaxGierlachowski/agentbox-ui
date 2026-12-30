// Recognizers deliver several words at once, then nothing for a second. Shown word by word, the text flows into the
// field, and the field is drawn at most every TICK_MS. No platform imports: unit-tested (test/fluent.test.ts).
const TICK_MS = 60
/** A burst is on screen after about this many steps, however long it is. */
const STEPS = 6

const words = (text: string) => text.match(/\S+\s*/g) ?? []

export function fluent(onText: (text: string) => void) {
  let target: string[] = []
  let shown = 0
  let last = ''
  let timer: ReturnType<typeof setTimeout> | undefined

  const show = (count: number) => {
    shown = count
    const text = target.slice(0, count).join('').trimEnd()
    if (text !== last) onText(last = text)
  }
  const tick = () => {
    const before = last
    show(shown + Math.ceil((target.length - shown) / STEPS))
    timer = last === before ? undefined : setTimeout(tick, TICK_MS)
  }
  const stop = () => { clearTimeout(timer); timer = undefined }

  return {
    /** Everything said so far. Words on screen that changed are corrected with the next step. */
    push(text: string) {
      target = words(text)
      shown = Math.min(shown, target.length)
      if (timer === undefined) tick()
    },
    /** Shows the rest now. */
    flush() { stop(); show(target.length) },
    drop: stop,
  }
}
