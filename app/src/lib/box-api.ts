// The settings of an agentbox box (agentbox: docs/plan/v1-interfaces.md, "Box API for agentbox-ui"), wrapped as {json: …}.
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './connection'
import { toast, useStore } from './store'

type Input = Record<string, unknown>
const url = (route: string, input?: Input) => `/api/box/${route}${input ? `?data=${encodeURIComponent(JSON.stringify({ json: input }))}` : ''}`

export const boxGet = <T>(route: string, input?: Input) => api<{ json: T }>(url(route, input)).then((r) => r.json)
export const boxPost = <T>(route: string, input?: Input, timeoutMs?: number) =>
  api<{ json: T }>(url(route), { method: 'POST', json: input ? { json: input } : {}, timeoutMs }).then((r) => r.json)

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** `data` stays undefined off a box; `old`: a box from before this route. */
export function useBox<T>(route: string) {
  const onBox = useStore((s) => s.backend?.install === 'agentbox')
  const [state, setState] = useState<{ data?: T; error?: string; old?: boolean }>({})
  const reload = useCallback(async () => {
    try {
      setState({ data: await boxGet<T>(route) })
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setState({ old: true })
      else setState((s) => ({ ...s, error: errorText(e) }))
    }
  }, [route])
  useEffect(() => { if (onBox) reload() }, [onBox, reload])
  const setData = (data: T) => setState({ data })
  return { ...state, reload, setData }
}

/** Runs a change; a failure shows as a toast. */
export async function tryBox<T>(change: Promise<T>): Promise<T | undefined> {
  try { return await change } catch (e) { toast(errorText(e), 'error') }
}
