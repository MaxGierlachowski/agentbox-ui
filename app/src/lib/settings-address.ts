// Keeps the address of the home screen and the open part of Settings the same (web, wide layout). The hash is a route
// parameter: it changes with the browser's back and forward without the screen starting over.
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { router, useIsFocused, useLocalSearchParams } from 'expo-router'
import { parseSettingsHash, setSettingsNav, settingsHash, useNav } from './nav'

/** A new entry in the browser's history. The router's own navigation only replaces the entry when just the hash changes. */
function pushHash(hash: string) {
  window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${hash && `#${hash}`}`)
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
}

/** The address last followed; kept while the home screen is gone (another account opens), or it would open again. */
let seen = ''
/** The address last written here: it reaches the route a moment later, when something else may be open already. */
let written: string | null = null

export function useSettingsAddress() {
  const focused = useIsFocused()
  const address = settingsHash(parseSettingsHash(useLocalSearchParams()['#']))
  const open = useNav((n) => settingsHash(n.settings))
  const started = useRef(false)
  useEffect(() => {
    if (Platform.OS !== 'web' || !focused) return
    const first = !started.current
    started.current = true
    // A screen that starts without an address did not get there by the browser's back: what is open stays open.
    const moved = seen !== address && address !== written && !(first && !address)
    seen = address
    if (address === open) return
    written = moved ? null : open
    if (moved) setSettingsNav(parseSettingsHash(address))
    // A screen that just started: the browser may still show the address of the one before it, so the router writes.
    else if (first) router.setParams({ '#': open || undefined })
    else pushHash(open)
  }, [address, open, focused])
}
