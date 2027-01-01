// A car's QR code (ADR 0057) that was opened while signed out, or while another screen was in front: once an account
// is open, app/car.tsx asks what to do with it. Leaving that screen drops the code, so it does not come back.
import { useEffect, useRef } from 'react'
import { router, usePathname } from 'expo-router'
import { useHeldCar } from '@/lib/car-hold'
import { useStore } from '@/lib/store'

export function CarLinkHost() {
  const car = useHeldCar()
  const auth = useStore((s) => s.auth)
  const path = usePathname()
  // Once per code: the address changes only after the push, and the effect may run again before it does. The
  // scanner opens the screen itself.
  const shown = useRef<object | null>(null)
  useEffect(() => {
    if (!car || auth !== 'ok' || path === '/car' || path === '/scan' || shown.current === car) return
    shown.current = car
    router.push('/car')
  }, [car, auth, path])
  return null
}
