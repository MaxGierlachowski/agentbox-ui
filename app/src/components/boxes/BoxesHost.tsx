// Loads the connected boxes while the app is connected, and says when one of them asks or answers. Mounted once.
import { useEffect } from 'react'
import { getBoxes, lastFromThere, noticeOf, onBoxNews } from '@/lib/box-questions'
import { loadBoxes } from '@/lib/box-actions'
import { t } from '@/lib/i18n'
import { getNav, showQuestion } from '@/lib/nav'
import { appInBackground, notify } from '@/lib/notify'
import { questionUrl } from '@/lib/notify-target'
import { getState, toastAction, useStore } from '@/lib/store'
import { sentenceOf } from './parts'

export function BoxesHost() {
  const ready = useStore((s) => s.auth === 'ok' && s.live && s.boxes)
  const account = useStore((s) => s.account)
  useEffect(() => { if (ready) loadBoxes() }, [ready, account])
  useEffect(() => onBoxNews(({ question: q }, before) => {
    const box = q && getBoxes().boxes.find((b) => b.id === q.box)
    const notice = q && noticeOf(q, before)
    if (!box || !notice) return
    const person = box.person ?? box.name
    const last = lastFromThere(q)
    const by = last?.from
    const text = notice.kind === 'answered' && last ? sentenceOf(last) : notice.text
    const title = notice.kind === 'asks' ? (by ?? q.from).kind === 'ace' ? t('Ace auf {box} fragt', { box: box.name }) : t('{name} auf {box} fragt', { name: (by ?? q.from).name, box: box.name })
      : notice.kind === 'back' ? t('{person} fragt zurück', { person })
        : t(q.state === 'declined' ? '{name} hat abgelehnt' : '{name} hat geantwortet', { name: by?.kind === 'person' ? by.name : `Ace, ${box.name}` })
    if (appInBackground()) { notify(title, text, questionUrl(box.id, q.id), q.id); return }
    const { pane } = getNav()
    if (getState().tab === 'chat' && pane.kind === 'question' && pane.id === q.id) return
    toastAction(title, notice.kind === 'answered' && q.state !== 'declined' ? 'success' : 'info', { label: t('Öffnen'), run: () => showQuestion(box.id, q.id) }, text)
  }), [])
  return null
}
