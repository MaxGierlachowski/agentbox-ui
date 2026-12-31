// Incoming URLs before Expo Router sees them:
//   https://<ui host>/…/#iroh=…&relay=…&pair=…  (pairing link as a web URL) → /pair?link=…
//   …the same with &invite=…&key=…              → /join, the link itself stays in memory
//   https://<ui host>/…/#box=…&at=…&key=…       → /, the link of another box stays in memory (BoxLinkHost)
//   …one of a kind this version does not know   → /pair, which says so
//   https://<ui host>/#server=<host>             → sign in there
//   https://<ui host>/…/car/#car=…&s=…, <scheme>://car?car=…&s=…  (a car's QR code, ADR 0057) → /car, held in memory
//   <scheme>://pair?iroh=…                      → handled by the /pair route itself
//   <scheme>://demo[?tab=inbox&thread=<id>]      → the demo mode (demo.tsx)
//   expo-share-intent's hermesui://dataUrl=…    → / (the root layout reads the share intent)
import { parsePairingLink } from '@shared/pairing'
import { holdBoxLink } from '@/lib/box-link'
import { holdCarLink } from '@/lib/car-hold'
import { holdInvitation } from '@/lib/join'

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (holdInvitation(path)) return '/join'
    if (holdCarLink(path)) return '/car'
    if (holdBoxLink(path)) return '/'
    if (parsePairingLink(path)?.unknown) return '/pair?unknown=1'
    const server = path.match(/^https:[^#]*#server=([^&]+)/)?.[1]
    if (server) return `/signin?add=1&server=${server}`
    if (/[#?&]iroh=[0-9a-f]{64}/i.test(path) && !/^[a-z][\w+.-]*:\/\/pair/i.test(path)) return `/pair?link=${encodeURIComponent(path)}`
    if (/dataUrl=/.test(path)) return '/'
    return path
  } catch {
    return '/'
  }
}
