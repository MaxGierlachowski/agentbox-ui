// An open part's own page: what it is good for, the same widget as in the chat with Ace, and answers to what people ask.
import { useEffect, useState } from 'react'
import { Platform, Pressable, ScrollView, View } from 'react-native'
import { ArrowRight, Check, ChevronDown, Clock, ShieldCheck, Sparkles } from 'lucide-react-native'
import { BackLink, PageHeader } from '@/components/PageHeader'
import { sectionLabel } from '@/components/settings/sections'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Notice } from '@/components/ui/notice'
import { Text } from '@/components/ui/text'
import { errorText } from '@/lib/box-api'
import { dismissSetup, loadSetup, saveSetup, showSetup, type Setup, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import type { BuiltinSettingsSection } from '@/lib/nav'
import { stepResult } from '@/lib/setup-lines'
import { toast } from '@/lib/store'
import { cn } from '@/lib/utils'
import { RISE } from './kit'
import { usePartOf } from './parts'
import { SETUP_WIDGETS } from './widgets'

/** Where in Settings each part is found later. */
const SECTION_OF: Record<SetupId, BuiltinSettingsSection> = { ai: 'ai', you: 'bot', repos: 'code', accounts: 'apps', toolkit: 'skills', soul: 'bot', routines: 'automations', browser: 'browser', devices: 'devices' }

export function SetupPage({ id, setup, onClose }: { id: SetupId; setup: Setup; onClose: () => void }) {
  const partOf = usePartOf()
  const part = partOf(id)
  const area = setup.areas.find((a) => a.id === id)
  const [done, setDone] = useState(!!area?.done)
  const [busy, setBusy] = useState(false)
  const Widget = SETUP_WIDGETS[id]
  const next = setup.areas.find((a) => a.card && a.id !== id)?.id
  const noAi = id !== 'ai' && !setup.areas.find((a) => a.id === 'ai')?.done

  useEffect(() => {
    if (Platform.OS !== 'web') return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !/INPUT|TEXTAREA/.test((e.target as Element).tagName)) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const later = () => { saveSetup({ later: [id] }).catch(() => {}); onClose() }
  const dismiss = async () => {
    setBusy(true)
    try {
      await dismissSetup(id)
      toast(t('Die Karte ist weg. In den Einstellungen findest du es weiter unter {section}.', { section: sectionLabel(SECTION_OF[id]) }))
      onClose()
    } catch (e) { toast(errorText(e), 'error'); setBusy(false) }
  }
  return (
    <View className="flex-1 bg-background" testID={`setup-page-${id}`}>
      <PageHeader title={part.short} onBack={onClose} />
      <ScrollView className="flex-1" contentContainerClassName="mx-auto w-full max-w-content gap-7 px-5 pb-16 pt-8" keyboardShouldPersistTaps="handled">
        <View className="gap-3">
          <BackLink onBack={onClose} />
          <View className="h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/15"><Icon as={part.icon} size={26} tone="primary" /></View>
          <Text role="heading" aria-level={1} className="text-[28px] font-bold leading-tight tracking-tight">{part.title}</Text>
          <Text className="text-base leading-relaxed text-muted-foreground">{part.why}</Text>
          <View className="flex-row flex-wrap gap-x-5 gap-y-1.5 pt-1">
            <Fact icon={Clock} text={part.minutes === 1 ? t('Etwa eine Minute') : t('Etwa {n} Minuten', { n: part.minutes })} />
            <Fact icon={ShieldCheck} text={t('Bleibt auf deiner Agentbox')} />
          </View>
        </View>

        {noAi && (
          <Notice icon={Sparkles} title={t('Ace kann noch nicht antworten')} testID="setup-no-ai">
            <Text className="text-sm text-muted-foreground">{t('Dafür fehlt ihm eine KI. Diesen Schritt hier kannst du trotzdem schon machen.')}</Text>
            <Button size="sm" variant="outline" className="self-start" onPress={() => showSetup('ai', true)} testID="setup-to-ai"><Text>{partOf('ai').title}</Text></Button>
          </Notice>
        )}

        {/* As high as most steps from the start (the AI account is a short one): what is below must not jump away from a click once the step has loaded. */}
        <View className={cn('rounded-2xl border border-border bg-card p-4', !done && id !== 'ai' && 'min-h-[272px]')}>
          {done ? (
            <View className={cn('gap-4', RISE)} accessibilityLiveRegion="polite" testID="setup-done">
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-full bg-success/20"><Icon as={Check} size={20} tone="success" /></View>
                <View className="min-w-0 flex-1">
                  <Text className="text-touch font-semibold">{t('Erledigt')}</Text>
                  <Text className="text-sm text-muted-foreground" numberOfLines={3}>{(area?.done && stepResult(id, area, setup).text) || part.short}</Text>
                </View>
                <Button size="sm" variant="ghost" onPress={() => setDone(false)} testID="setup-change"><Text className="text-primary">{t('Ändern')}</Text></Button>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Button onPress={onClose} testID="setup-to-board"><Text>{t('Zurück zum Board')}</Text></Button>
                {next && <Button variant="outline" onPress={() => showSetup(next, true)} testID="setup-next"><Text>{t('Weiter: {name}', { name: partOf(next).short })}</Text><Icon as={ArrowRight} size={15} /></Button>}
              </View>
            </View>
          ) : <Widget onDone={() => { loadSetup(); setDone(true) }} onLater={later} />}
        </View>

        <View className="gap-3">
          <Text className="text-sm font-semibold">{t('Was du davon hast')}</Text>
          {part.gains.map((gain) => <View key={gain} className="flex-row gap-2.5"><Icon as={Check} size={17} tone="success" style={{ marginTop: 2 }} /><Text className="flex-1 text-touch">{gain}</Text></View>)}
          <View className="mt-1 flex-row gap-2.5 rounded-xl bg-muted px-4 py-3"><Icon as={ShieldCheck} size={17} tone="muted-foreground" /><Text className="flex-1 text-sm text-muted-foreground">{part.safe}</Text></View>
        </View>

        <View className="gap-2">
          <Text className="text-sm font-semibold">{t('Fragen')}</Text>
          <View className="overflow-hidden rounded-xl border border-border">
            {part.faq.map(([question, answer], i) => <Question key={question} question={question} answer={answer} first={i === 0} />)}
          </View>
        </View>
        {!done && !!area?.card && <Button variant="ghost" className="self-start" disabled={busy} onPress={dismiss} testID="setup-dismiss"><Text className="text-muted-foreground">{t('Brauche ich nicht')}</Text></Button>}
      </ScrollView>
    </View>
  )
}

const Fact = ({ icon, text }: { icon: typeof Clock; text: string }) => (
  <View className="flex-row items-center gap-1.5"><Icon as={icon} size={15} tone="muted-foreground" /><Text className="text-sm text-muted-foreground">{text}</Text></View>
)

function Question({ question, answer, first }: { question: string; answer: string; first: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <View className={cn(!first && 'border-t border-border')}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => setOpen(!open)} className="min-h-12 flex-row items-center gap-3 px-4 py-2.5 web:hover:bg-muted/50">
        <Text className="flex-1 text-touch">{question}</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}><Icon as={ChevronDown} size={16} tone="muted-foreground" /></View>
      </Pressable>
      {open && <Text className="px-4 pb-4 text-sm text-muted-foreground">{answer}</Text>}
    </View>
  )
}
