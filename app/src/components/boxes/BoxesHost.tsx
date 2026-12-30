// Loads the connected boxes while the app is connected, and says when one of them asks or answers. Mounted once.
import { useEffect } from 'react'
import { getBoxes, noticeOf, onBoxNews } from '@/lib/box-questions'
import { loadBoxes } from '@/lib/box-actions'
import { t } from '@/lib/i18n'
import { getNav, showQuestion } from '@/lib/nav'
import { appInBackground, notify } from '@/lib/notify'
import { questionUrl } from '@/lib/notify-target'
import { getState, toastAction, useStore } from '@/lib/store'

export function BoxesHost() {
  const ready = useStore((s) => s.auth === 'ok' && s.live && s.boxes)
  const account = useStore((s) => s.account)
  useEffect(() => { if (ready) loadBoxes() }, [ready, account])
  useEffect(() => onBoxNews(({ question: q }, before) => {
    const box = q && getBoxes().boxes.find((b) => b.id === q.box)
    const notice = q && noticeOf(q, before)
    if (!box || !notice) return
    const person = box.person ?? box.name
    const by = q.messages.at(-1)?.from
    const title = notice.kind === 'asks' ? t('Ace auf {box} fragt', { box: box.name })
      : notice.kind === 'back' ? t('{person} fragt zurück', { person })
        : t('{name} hat geantwortet', { name: by?.kind === 'person' ? by.name : `Ace, ${box.name}` })
    if (appInBackground()) { notify(title, notice.text, questionUrl(box.id, q.id), q.id); return }
    const { pane } = getNav()
    if (getState().tab === 'chat' && pane.kind === 'question' && pane.id === q.id) return
    toastAction(title, notice.kind === 'answered' ? 'success' : 'info', { label: t('Öffnen'), run: () => showQuestion(box.id, q.id) }, notice.text)
  }), [])
  return null
}
