// Work the box does step by step (bringing projects over): followed until it has ended.
import { useEffect, useRef } from 'react'
import { boxGet, type Run } from '@/lib/box-api'

export function useRun(id: string | null, onEnd: (run: Run) => void) {
  const end = useRef(onEnd)
  end.current = onEnd
  useEffect(() => {
    if (!id) return
    let gone = false
    const timer = setInterval(async () => {
      const run = await boxGet<Run>('runs/get', { id }).catch(() => null)
      if (!run || run.status === 'running' || gone) return
      gone = true
      clearInterval(timer)
      end.current(run)
    }, 1000)
    return () => { gone = true; clearInterval(timer) }
  }, [id])
}
