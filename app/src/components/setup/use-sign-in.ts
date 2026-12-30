// A sign in that runs on the box (Claude, GitHub, GitLab, a connector): started here, finished on another page,
// followed until the box confirms it. It is remembered, so a reload (phones drop background tabs) comes back to it.
import { useEffect, useRef, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { errorText, boxGet, boxPost, type LoginFlow } from '@/lib/box-api'
import { boxText } from '@/lib/box-text'
import { ApiError } from '@/lib/connection'
import { servedByBox } from '@/lib/box-setup'
import { openExternal } from '@/lib/desktop'
import { openLater, type LaterTab } from '@/lib/open-later'
import { lang, t } from '@/lib/i18n'
import { toast } from '@/lib/store'

/** What Google refused, where the owner can do something about it. */
const HELPFUL = /^(Google needs every permission|The administrator of this Google)/
const running = (f: LoginFlow | null) => f?.state === 'starting' || f?.state === 'waiting'

export function useSignIn(name: string, start: () => Promise<LoginFlow>, onDone: (flow: LoginFlow) => void) {
  const key = `hk_sign_in_${name}`
  const [flow, setFlow] = useState<LoginFlow | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [details, setDetails] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const tab = useRef<LaterTab | null>(null)
  // The question that was just answered: its page may still open by itself, if the browser lets it. A look at the box
  // from before the answer still has the question and changes nothing.
  const answered = useRef<string | null>(null)
  // Counts up when a sign in ends, so an answer that arrives later cannot bring it back.
  const round = useRef(0)
  const done = useRef(onDone)
  done.current = onDone

  const end = (text: string | null) => {
    round.current++
    AsyncStorage.removeItem(key).catch(() => {})
    tab.current?.close()
    tab.current = null
    setFlow(null)
    setBusy(false)
    setProblem(text)
  }
  const follow = (f: LoginFlow) => {
    const page = f.inBox ? (servedByBox() ? '/browser/' : null) : f.url
    if (page && answered.current) tab.current = openLater()
    if (f.url || (f.question && f.question.id !== answered.current)) answered.current = null
    if (page && tab.current) { tab.current.go(page); tab.current = null }
    else if (f.url || f.question) { tab.current?.close(); tab.current = null }
    if (f.state === 'done') { end(null); done.current(f) }
    else if (f.state === 'cancelled') end(null)
    else if (f.state === 'error') { setDetails(f.message); end(HELPFUL.test(f.message ?? '') ? boxText(f.message!, lang) : /expired|timed? ?out/i.test(f.message ?? '') ? t('Die Zeit für die Anmeldung ist abgelaufen. Fang einfach neu an.') : f.needsPaste ? t('Der Code hat nicht funktioniert. Er gilt nur einmal und nur kurz. Hol dir einen neuen.') : t('Die Anmeldung wurde nicht abgeschlossen. Versuch es noch einmal.')) }
    else setFlow(f)
  }
  const followRef = useRef(follow)
  followRef.current = follow

  useEffect(() => {
    let gone = false
    AsyncStorage.getItem(key).then((flowId) => (flowId ? boxGet<LoginFlow>('flows/get', { flowId }) : null)).then(
      (f) => { if (f && !gone) followRef.current(f) },
      () => AsyncStorage.removeItem(key),
    ).catch(() => {})
    return () => { gone = true }
  }, [key])

  const flowId = running(flow) ? flow!.flowId : null
  useEffect(() => {
    if (!flowId) return
    let gone = false
    const timer = setInterval(() => {
      boxGet<LoginFlow>('flows/get', { flowId }).then((f) => { if (!gone) followRef.current(f) }, (e) => {
        // The box forgets a sign in that took too long; a lost connection is only waited out.
        if (!gone && e instanceof ApiError && e.status < 500) end(t('Die Zeit für die Anmeldung ist abgelaufen. Fang einfach neu an.'))
      })
    }, 1000)
    return () => { gone = true; clearInterval(timer) }
  }, [flowId])

  return {
    flow, busy, problem, details, blocked,
    /** `open`: the page opens at once; without it the caller shows the code first and calls openPage(). */
    async begin(open = true) {
      setProblem(null)
      setDetails(null)
      setBusy(true)
      tab.current = open ? openLater() : null
      setBlocked(open && !tab.current)
      const mine = round.current
      try {
        const f = await start()
        if (mine !== round.current) { boxPost('flows/cancel', { flowId: f.flowId }).catch(() => {}); return }
        AsyncStorage.setItem(key, f.flowId).catch(() => {})
        setBusy(false)
        follow(f)
      } catch (e) { if (mine === round.current) end(errorText(e)) }
    },
    /** Goes on with a sign in the box still knows. */
    resume: (f: LoginFlow) => { if (!flow) follow(f) },
    openPage: () => { if (flow?.url) openExternal(flow.url) },
    async submit(code: string) {
      if (!flow) return
      setBusy(true)
      const mine = round.current
      try {
        const f = await boxPost<LoginFlow>('ai/accountLoginFinish', { flowId: flow.flowId, code: code.trim() })
        if (mine === round.current) { setBusy(false); follow(f) }
      } catch (e) { if (mine === round.current) { setBusy(false); setProblem(errorText(e)) } }
    },
    /** Answers the question of a program. */
    async answer(input: { option?: number; text?: string; more?: boolean }) {
      if (!flow?.question) return
      const mine = round.current
      answered.current = flow.url ? null : flow.question.id
      try {
        const f = await boxPost<LoginFlow>('programs/answer', { flowId: flow.flowId, question: flow.question.id, ...input })
        if (mine === round.current) follow(f)
      } catch (e) { if (mine === round.current) toast(errorText(e), 'error') }
    },
    cancel() {
      if (flow) boxPost('flows/cancel', { flowId: flow.flowId }).catch(() => {})
      end(null)
    },
  }
}
