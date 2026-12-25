// An open step's own page, opened from its card in New: what it is for, the same widget as in the conversation,
// and answers to what people ask.
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ArrowRight, Check, ChevronDown, Clock, ShieldCheck } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { Button } from '@/components/ui/button'
import { ScreenHeader } from '@/components/settings/parts'
import { toast } from '@/lib/store'
import { cn } from '@/lib/utils'
import { anim, Say } from './kit'
import { setOpen, showSetup, useProto, type StepId } from './state'
import { openSteps, roleOf, STEP } from './steps'
import { result, WIDGET } from './widgets'

export function SetupPage({ id }: { id: StepId }) {
  const s = useProto((x) => x)
  const step = STEP[id]
  const [asked, setAsked] = useState<string | null>(null)
  const [done, setDone] = useState(s.open[id] === 'done')
  const Widget = WIDGET[id]
  const next = openSteps(s).find((x) => x !== id)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') showSetup(null) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <View className="absolute inset-0 bg-background" {...anim('page')} testID={`setup-page-${id}`}>
      <ScreenHeader title={step.short} onBack={() => showSetup(null)} />
      <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-content gap-7 px-5 pb-16 pt-8" keyboardShouldPersistTaps="handled">
        <View className="gap-3">
          <View className="h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/15"><Icon as={step.icon} size={26} tone="primary" /></View>
          <Text className="text-[28px] font-bold leading-tight tracking-tight">{step.title}</Text>
          <Text className="text-base leading-relaxed text-muted-foreground">{step.why}</Text>
          <View className="flex-row flex-wrap gap-x-5 gap-y-1.5 pt-1">
            <View className="flex-row items-center gap-1.5"><Icon as={Clock} size={15} tone="muted-foreground" /><Text className="text-sm text-muted-foreground">About {step.minutes} {step.minutes === 1 ? 'minute' : 'minutes'}</Text></View>
            <View className="flex-row items-center gap-1.5"><Icon as={ShieldCheck} size={15} tone="muted-foreground" /><Text className="text-sm text-muted-foreground">Stays on your Agentbox</Text></View>
          </View>
        </View>

        <View className="rounded-2xl border border-border bg-card p-4">
          {done ? (
            <View className="gap-4" {...anim('rise')} testID="setup-done">
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-full bg-success/20" {...anim('check')}><Icon as={Check} size={20} tone="success" /></View>
                <View className="flex-1"><Text className="text-touch font-semibold">Done</Text><Text className="text-sm text-muted-foreground">{result(id, s.data, roleOf(s), s.user.name)}</Text></View>
                <Button size="sm" variant="ghost" onPress={() => setDone(false)}><Text className="text-primary">Change</Text></Button>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" onPress={() => showSetup(null)}><Text>Back to the board</Text></Button>
                {next && <Button size="sm" variant="outline" onPress={() => showSetup(next)} testID="setup-next"><Text>Next: {STEP[next].short}</Text><Icon as={ArrowRight} size={15} /></Button>}
              </View>
            </View>
          ) : <Widget onDone={() => setDone(true)} later={() => showSetup(null)} />}
        </View>

        <View className="gap-3">
          <Text className="text-sm font-semibold">What you get</Text>
          {step.gets.map((g) => <View key={g} className="flex-row gap-2.5"><Icon as={Check} size={17} tone="success" /><Text className="flex-1 text-touch">{g}</Text></View>)}
          <View className="mt-1 flex-row gap-2.5 rounded-xl bg-muted px-4 py-3"><Icon as={ShieldCheck} size={17} tone="muted-foreground" /><Text className="flex-1 text-sm text-muted-foreground">{step.safe}</Text></View>
        </View>

        <View className="gap-2">
          <Text className="text-sm font-semibold">Questions</Text>
          <View className="overflow-hidden rounded-xl border border-border">
            {step.faq.map((f, i) => (
              <View key={f.q} className={cn(i > 0 && 'border-t border-border')}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: asked === f.q }} onPress={() => setAsked(asked === f.q ? null : f.q)} className="min-h-12 flex-row items-center gap-3 px-4 py-2.5"><Text className="flex-1 text-touch">{f.q}</Text><View style={{ transform: [{ rotate: asked === f.q ? '180deg' : '0deg' }] }}><Icon as={ChevronDown} size={17} tone="muted-foreground" /></View></Pressable>
                {asked === f.q && <View className="px-4 pb-4"><Say text={f.a} live className="text-sm text-muted-foreground" /></View>}
              </View>
            ))}
          </View>
        </View>
        {!done && <Button size="sm" variant="ghost" className="self-start" onPress={() => { setOpen(id, 'hidden'); showSetup(null); toast(`Card removed. You find it again in Settings under ${STEP[id].short}.`) }}><Text className="text-muted-foreground">I don’t need this</Text></Button>}
      </ScrollView>
    </View>
  )
}
