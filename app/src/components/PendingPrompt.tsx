import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check, CircleHelp, ShieldAlert, Square, SquareCheck, X } from 'lucide-react-native'
import type { PendingPrompt as P } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { Icon } from '@/components/ui/icon'
import { usePresentation } from './ui/presentation'
import { useCarMode } from '@/lib/car-mode'
import { respond, useCarOffline, sessionOf, useStore } from '@/lib/store'
import { useCardRights } from '@/lib/me'
import { usePerson } from '@/lib/people'
import type { CardPeople } from '@shared/rights'
import { cn } from '@/lib/utils'
import { t } from '@/lib/i18n'
import { haptic } from '@/lib/haptics'
import { isWebDesktop } from '@/lib/web-input'
import { useChatMono, useChatText } from '@/lib/chat-size'
import { BUTTON_ICON } from '@/components/ui/button'

// Keep the current request in place through live inserts. A resolution never puts another
// permission under the same finger, even if a second tap arrives after the network round trip.
export function useRequests(scope: string, entries: { key: string; content: React.ReactNode }[]) {
  const car = useCarMode()
  const [selection, select] = useState<{ scope: string; key: string }>()
  const selected = selection?.scope === scope ? selection.key : entries[0]?.key
  useEffect(() => {
    if (car && selected && selection?.scope !== scope) select({ scope, key: selected })
  }, [car, selected, scope, selection])
  const index = entries.findIndex((entry) => entry.key === selected)
  if (!car) return <>{entries.map((entry) => entry.content)}</>
  if (!entries.length) return null
  return (
    <View className="gap-3">
      {entries[index]?.content ?? <Text accessibilityLiveRegion="polite">{t('Anfrage abgeschlossen')}</Text>}
      {(entries.length > 1 || index < 0) && (
        <Button variant="outline" onPress={() => select({ scope, key: entries[(index + 1) % entries.length].key })}>
          <Text>{t('Nächste Anfrage')}</Text>
        </Button>
      )}
    </View>
  )
}

const D = isWebDesktop
const SIZE = D ? 'sm' : 'default'

const stripRecommended = (c: string) => c.replace(/\s*\((recommended|empfohlen)\)\s*$/i, '').trim()
const APPROVAL_LABEL: Record<string, string> = { once: t('Einmal erlauben'), session: t('Für diese Session'), always: t('Immer erlauben'), deny: t('Ablehnen') }

function Countdown({ p }: { p: P }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  if (!p.timeoutS) return null
  const left = Math.max(0, Math.round(p.at / 1000 + p.timeoutS - now / 1000))
  return <Text className="ml-auto text-xs text-warning-foreground/80">{left > 0 ? `${left}s` : '–'}</Text>
}

function Shell({ p, children }: { p: P; children: React.ReactNode }) {
  const layout = usePresentation()
  return (
    <View className={cn(layout.warning, D ? 'gap-2.5' : 'gap-3')}>
      <View className="flex-row items-center gap-1.5">
        <Icon as={p.kind === 'approval' ? ShieldAlert : CircleHelp} size={14} tone="warning-foreground" />
        <Text className="text-xs font-semibold uppercase tracking-wide text-warning-foreground">{p.kind === 'approval' ? t('Freigabe nötig') : t('Rückfrage von Ace')}</Text>
        <Countdown p={p} />
      </View>
      {children}
    </View>
  )
}

/** `people`: those of the card, for one that is not loaded. An open Hermes approval or clarify prompt, answerable in place (thread and inbox). */
export function PendingPrompt({ sessionId, prompt: p, people }: { sessionId: string; prompt: P; people?: CardPeople }) {
  const chat = useChatText()
  const mono = useChatMono()
  const car = useCarMode()
  const offline = useCarOffline()
  const [sending, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!car || !p.timeoutS) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, p.at + p.timeoutS * 1000 - Date.now()))
    return () => clearTimeout(timer)
  }, [car, p.at, p.timeoutS])
  const busy = sending || offline || (car && !!p.timeoutS && now >= p.at + p.timeoutS * 1000)
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const card = useStore((s) => sessionOf(s, sessionId)) ?? people
  const { answer } = useCardRights(card)
  const assignee = usePerson(card?.assignee)
  const waits = !answer && <Text className="text-sm text-muted-foreground" testID="prompt-waits">{assignee ? t('Darauf antwortet {name}.', { name: assignee.name }) : t('Darauf antwortet, wer dafür zuständig ist.')}</Text>
  const send = async (body: { choice?: string; answer?: string; answers?: string[] }) => {
    if (busy) return
    haptic('success'); setBusy(true)
    await respond(sessionId, { promptId: p.promptId, ...body })
    setBusy(false)
  }
  if (p.kind === 'approval') {
    const broader = p.choices.filter((choice) => choice !== 'once' && choice !== 'deny')
    return (
      <Shell p={p}>
        {!!p.description && <Text style={chat}>{p.description}</Text>}
        {!!p.command && <Text selectable className="rounded-md border border-border bg-background/80 p-2 font-mono" style={mono}>{p.command}</Text>}
        {waits || (car ? <>
          <View className="flex-row flex-wrap gap-3">
            {p.choices.includes('once') && <Button className="grow" disabled={busy} onPress={() => send({ choice: 'once' })}><Text>{t('Einmal erlauben')}</Text></Button>}
            {p.choices.includes('deny') && <Button className="grow" variant="destructive" disabled={busy} onPress={() => send({ choice: 'deny' })}><Text>{t('Ablehnen')}</Text></Button>}
          </View>
          {broader.length > 0 && <View className="mt-2 gap-2 border-t border-border pt-3">
            <Text className="font-semibold">{t('Weitere Berechtigungen')}</Text>
            <View className="flex-row flex-wrap gap-3">
              {broader.map((choice) => <Button key={choice} variant="outline" disabled={busy} onPress={() => send({ choice })}><Text>{APPROVAL_LABEL[choice] || choice}</Text></Button>)}
            </View>
          </View>}
        </> : (
        <View className={isWebDesktop ? 'flex-row flex-wrap items-center gap-2' : 'gap-3'}>
          {p.choices.filter((c) => c !== 'deny').map((c, i) => (
            <Button key={c} size={SIZE} variant={i === 0 ? 'default' : 'outline'} disabled={busy} onPress={() => send({ choice: c })}>
              <Icon as={Check} size={BUTTON_ICON - 2} tone={i === 0 ? 'primary-foreground' : 'foreground'} /><Text>{APPROVAL_LABEL[c] || c}</Text>
            </Button>
          ))}
          {p.choices.includes('deny') && (
            <Button size={SIZE} variant="ghost" className={isWebDesktop ? 'ml-auto' : undefined} disabled={busy} onPress={() => send({ choice: 'deny' })}>
              <Icon as={X} size={BUTTON_ICON - 2} tone="destructive" /><Text className="text-destructive">{t('Ablehnen')}</Text>
            </Button>
          )}
        </View>))}
      </Shell>
    )
  }
  const choices = p.choices.map((c) => ({ raw: c, label: stripRecommended(c), recommended: c !== stripRecommended(c) }))
  if (waits) return <Shell p={p}><Text selectable style={chat}>{p.question}</Text>{waits}</Shell>
  return (
    <Shell p={p}>
      <Text selectable style={chat}>{p.question}</Text>
      {choices.length > 0 && (p.multiSelect ? (
        <View className="gap-1.5">
          {choices.map((c) => {
            const on = picked.includes(c.label)
            return (
              <Pressable key={c.raw} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => { haptic('select'); setPicked((x) => (on ? x.filter((y) => y !== c.label) : [...x, c.label])) }} className={cn('flex-row items-center rounded-md border border-border bg-background/70 web:hover:bg-background', D ? 'gap-2 px-2.5 py-2' : 'min-h-12 gap-3 px-3', on && 'border-primary/60')}>
                <Icon as={on ? SquareCheck : Square} size={D ? 16 : 18} tone={on ? 'primary' : 'muted-foreground'} />
                <Text className={cn('flex-1', D && 'text-sm')}>{c.label}</Text>
                {c.recommended && <Text className="text-meta text-muted-foreground">{t('empfohlen')}</Text>}
              </Pressable>
            )
          })}
          <Button size={SIZE} className={D ? 'mt-1 self-start' : undefined} disabled={busy || !picked.length} onPress={() => send({ answers: picked })}><Text>{t('Auswahl senden ({n})', { n: picked.length })}</Text></Button>
        </View>
      ) : (
        // Desktop: the answers as a row of small buttons like the web UI; phones: stacked touch targets.
        <View className={car ? 'flex-row flex-wrap gap-2' : D ? 'flex-row flex-wrap gap-1.5' : 'gap-2'}>
          {choices.map((c) => (
            <Button key={c.raw} size={SIZE} variant={c.recommended ? 'default' : 'outline'} disabled={busy} className={D ? undefined : 'justify-start'} onPress={() => send({ answer: c.label })}><Text>{c.label}</Text></Button>
          ))}
        </View>
      ))}
      <View className="flex-row items-center gap-2">
        <Input className="min-w-0 flex-1" value={text} onChangeText={setText} placeholder={choices.length ? t('Oder frei antworten …') : t('Antwort …')} editable={!busy} onSubmitEditing={() => text.trim() && send({ answer: text.trim() })} />
        <Button size={D ? 'default' : undefined} variant="secondary" disabled={busy || !text.trim()} onPress={() => send({ answer: text.trim() })}><Text>{t('Senden')}</Text></Button>
      </View>
      <Pressable className={cn('self-start', D ? 'py-0.5' : 'min-h-11 min-w-11 justify-center')} disabled={busy} onPress={() => send({ answer: '' })} accessibilityRole="button">
        <Text className={cn('text-muted-foreground web:hover:text-foreground', D ? 'text-xs' : 'text-sm')}>{t('Überspringen')}</Text>
      </Pressable>
    </Shell>
  )
}
