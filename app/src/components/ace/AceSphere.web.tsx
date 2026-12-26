// Ace as the introduction's sphere (shared/ace/sphere.ts) on the web and in the desktop app: a canvas.
import { useEffect, useRef } from 'react'
import { useColorScheme } from 'nativewind'
import { mountSphere } from '@shared/ace/sphere'
import type { AceSphereProps } from './AceSphere'

export function AceSphere({ size = 28, waiting = false, tone }: AceSphereProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { colorScheme } = useColorScheme()
  const shown = tone ?? (colorScheme === 'dark' ? 'dark' : 'light')
  useEffect(() => mountSphere(canvas.current!, { size, waiting, tone: shown }), [size, waiting, shown])
  return <canvas ref={canvas} aria-hidden data-testid="ace-sphere" style={{ width: size, height: size, flexShrink: 0, display: 'block' }} />
}
