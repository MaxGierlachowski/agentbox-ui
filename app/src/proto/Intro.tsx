// "Meet Ace": the real onboarding animation while the box is being built. It says so all the time, and ends in a
// waiting screen that goes on by itself.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { Check, LoaderCircle } from 'lucide-react-native'
import { SceneHost, type SceneControl } from '@/components/onboarding/SceneHost'
import type { SceneEvent, SceneInit, SceneStep } from '@/components/onboarding/scene'
import { sceneTexts } from '@/app/onboarding'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'
import { anim, Bar, Orb, useNow } from './kit'
import { BUILD_MS, currentBox, progressOf, proto, useProto } from './state'

const STEPS: SceneStep[] = ['welcome', 'how', 'ace', 'labels', 'notifications']
const leave = () => proto!.set((s) => ({ stage: progressOf(currentBox(s)) >= 1 ? 'chat' : 'waiting' }))

export function Intro() {
  const [reduced, setReduced] = useState<boolean>()
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => setReduced(false)) }, [])
  const control = useRef<SceneControl>(null)
  // Room at the top for the notice about the build.
  const init = useMemo<SceneInit | null>(() => (reduced === undefined ? null : { steps: STEPS, level: 'normal', text: sceneTexts('Ace'), reduced, insets: { top: 58, bottom: 0, left: 0 } }), [reduced])
  const onEvent = (e: SceneEvent) => {
    if (e.type === 'pick') return
    if (e.type === 'skip' || (e.type === 'next' && e.step === 'notifications')) { leave(); return }
    control.current?.advance()
  }
  return (
    <View className="absolute inset-0 bg-onb-stage" {...anim('fade')} testID="proto-intro">
      {init && <SceneHost init={init} onEvent={onEvent} control={control} />}
      <Building />
    </View>
  )
}

function Building() {
  const box = useProto(currentBox)
  const p = progressOf(box, useNow())
  const ready = p >= 1
  return (
    <View className="absolute left-0 right-0 top-2.5 items-center" pointerEvents="none" accessibilityLiveRegion="polite">
      <View className={cn('w-[330px] max-w-[62%] gap-1.5 rounded-2xl border px-3.5 py-2', ready ? 'border-success/40' : 'border-white/15')} style={{ backgroundColor: 'rgba(20,20,28,.88)' }} testID="intro-building">
        <View className="flex-row items-center gap-2">
          {ready ? <View {...anim('check')}><Icon as={Check} size={14} color="#34d399" /></View> : <View {...anim('spin')}><Icon as={LoaderCircle} size={14} color="#a3a1ff" /></View>}
          <Text className="flex-1 text-xs font-medium text-white" numberOfLines={1}>{ready ? 'Your Agentbox is ready' : 'Setting up your Agentbox'}</Text>
          {!ready && <Text className="text-xs tabular-nums text-white/70">{Math.floor(p * 100)} %</Text>}
        </View>
        {!ready && <Bar value={p} />}
      </View>
    </View>
  )
}

const TASKS: [end: number, running: string, done: string][] = [
  [0.14, 'Getting your own private computer', 'Your private computer is reserved'],
  [0.28, 'Switching it on', 'It is switched on'],
  [0.82, 'Setting up Ace, your coding agents and your browser', 'Ace, your coding agents and your browser are set up'],
  [1, 'Connecting it to your account', 'Connected to your account'],
]

export function Waiting() {
  const box = useProto(currentBox)
  const p = progressOf(box, useNow(250))
  const ready = p >= 1
  useEffect(() => { if (ready) { const t = setTimeout(() => proto!.set({ stage: 'chat' }), 1400); return () => clearTimeout(t) } }, [ready])
  const left = Math.ceil(((1 - p) * BUILD_MS) / 1000)
  return (
    <View className="absolute inset-0 items-center justify-center bg-onb-stage p-6" {...anim('fade')} testID="proto-waiting">
      <View className="absolute" style={{ width: 620, height: 620, backgroundImage: 'radial-gradient(closest-side, rgba(124,122,255,.3), transparent)' } as object} />
      <View className="w-full max-w-[440px] items-center gap-6">
        <Orb size={120} busy />
        <View className="items-center gap-2">
          <Text className="text-center text-[32px] font-bold leading-tight tracking-tight text-white">{ready ? 'Ace is here' : 'Ace is moving in'}</Text>
          <Text className="text-center text-base text-white/70">{ready ? 'Your Agentbox is ready. Here we go.' : 'As soon as your Agentbox is ready, the conversation starts by itself.'}</Text>
        </View>
        <View className="w-full gap-2">
          <Bar value={p} />
          <View className="flex-row justify-between"><Text className="text-sm tabular-nums text-white/70">{Math.floor(p * 100)} %</Text><Text className="text-sm text-white/70">{ready ? 'Done' : left > 50 ? 'About 1 minute left' : left > 10 ? 'Less than a minute left' : 'Almost done'}</Text></View>
        </View>
        <View className="w-full gap-3 rounded-2xl border border-white/10 bg-white/5 p-5">
          {TASKS.map(([end, running, done], i) => {
            const st = p >= end ? 'done' : p >= (i ? TASKS[i - 1][0] : 0) ? 'running' : 'pending'
            return (
              <View key={done} className="flex-row items-center gap-3">
                <View className="w-4 items-center">{st === 'done' ? <View {...anim('check')}><Icon as={Check} size={16} color="#34d399" /></View> : st === 'running' ? <View {...anim('spin')}><Icon as={LoaderCircle} size={16} color="#a3a1ff" /></View> : <View className="h-1.5 w-1.5 rounded-full bg-white/30" />}</View>
                <Text className={cn('flex-1 text-sm text-white', st === 'pending' && 'text-white/40')}>{st === 'done' ? done : running}</Text>
              </View>
            )
          })}
        </View>
      </View>
    </View>
  )
}
