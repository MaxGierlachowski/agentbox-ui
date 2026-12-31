// A link of another box that was opened, scanned or pasted anywhere: brings up Settings → Connected boxes, which asks
// what to do with it. Signed out it waits; an account that cannot take it leaves it for the next one that is opened.
import { useEffect, useRef } from 'react'
import { heldBoxLink, useHeldBoxLink } from '@/lib/box-link'
import { t } from '@/lib/i18n'
import { showSettings } from '@/lib/nav'
import { toast, useStore } from '@/lib/store'

export function BoxLinkHost() {
  const link = useHeldBoxLink()
  const auth = useStore((s) => s.auth)
  const account = useStore((s) => s.account)
  const shown = useRef('')
  useEffect(() => {
    if (!link) shown.current = '' // the same link again asks again
    if (!link || !heldBoxLink() || (auth !== 'ok' && auth !== 'unpaired')) return
    const now = `${auth} ${account} ${link}`
    if (shown.current === now) return
    shown.current = now
    if (auth === 'ok') showSettings('boxes')
    else toast(t('Melde dich zuerst bei deiner Agentbox an, dann geht es mit der Einladung weiter.'))
  }, [link, auth, account])
  return null
}
