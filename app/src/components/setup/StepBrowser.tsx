// Websites the owner signs in to in the box's own browser, so that Ace can use them there. The box cannot see whether
// a sign in worked, the owner says so.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Check, Globe } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { boxPost, errorText } from '@/lib/box-api'
import { saveSetup, useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { siteName, siteUrl } from '@/lib/sites'
import { BoxBrowser, openBoxBrowser, useBoxBrowser } from './BoxBrowser'
import { Foot, Mark, Problem, RISE, Title, type StepProps } from './kit'

const KEY = 'hk_browser_sites'
const GOOGLE = 'https://accounts.google.com/'

export function StepBrowser({ onDone, onLater, action }: StepProps) {
  const setup = useSetup()
  const usable = useBoxBrowser()
  const [done, setDone] = useState<string[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { AsyncStorage.getItem(KEY).then((v) => { if (v) setDone(JSON.parse(v)) }).catch(() => {}) }, [])

  // One row per service: "accounts.google.com" and "mail.google.com" are the same sign in.
  const urls = [GOOGLE, ...(setup?.onboarding?.suggestedSites ?? []).map(siteUrl), ...done, ...added].filter((url): url is string => !!url)
  const sites = urls.filter((url, i) => urls.findIndex((x) => siteName(x) === siteName(url)) === i)
  const ready = done.length > 0 || !!setup?.areas.find((a) => a.id === 'browser')?.done

  const visit = (url: string) => {
    setProblem(null)
    setOpen(url)
    openBoxBrowser()
    boxPost('browser/open', { url }).then((r) => { if (!r.ok) setProblem(t('Die Seite ließ sich im Browser deiner Agentbox nicht öffnen.')) }, (e) => setProblem(errorText(e)))
  }
  const signedIn = (url: string) => {
    const next = [...new Set([...done, url])]
    setDone(next)
    setOpen(null)
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {})
  }
  const own = siteUrl(text)
  const add = () => { if (own) { setAdded([...added, own]); setText(''); visit(own) } }
  const finish = async () => {
    setBusy(true)
    try { await saveSetup({ completed: ['browser'] }); onDone() } catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  if (!usable) return <View className="gap-2.5"><BoxBrowser />{onLater && <Foot action={t('Später@@setup')} onPress={onLater} />}</View>
  return (
    <View className="gap-2.5">
      {sites.map((url) => {
        const name = siteName(url)
        const on = done.includes(url)
        return (
          <View key={url} className={cn('gap-3 rounded-xl border px-3 py-2.5', on ? 'border-success/40 bg-success/5' : 'border-border bg-background')} testID={`site-${name}`}>
            <View className="min-h-9 flex-row items-center gap-3">
              <Mark brand={name === 'Google' ? 'gmail' : undefined} icon={Globe} /><Title title={name} note={on ? t('Von dir angemeldet') : new URL(url).hostname} />
              {on && <Icon as={Check} size={18} tone="success" />}
              {open !== url && <Button size="sm" variant={on ? 'ghost' : 'outline'} disabled={!!open} accessibilityLabel={t('Bei {name} anmelden', { name })} onPress={() => visit(url)}><Text>{on ? t('Öffnen') : t('Anmelden')}</Text></Button>}
            </View>
            {open === url && (
              <View className={cn('gap-3', RISE)}>
                <BoxBrowser />
                <View className="flex-row flex-wrap gap-2">
                  <Button onPress={() => signedIn(url)} testID="site-signed-in"><Text>{t('Ich bin angemeldet')}</Text></Button>
                  <Button variant="ghost" onPress={() => setOpen(null)}><Text className="text-muted-foreground">{t('Abbrechen')}</Text></Button>
                </View>
              </View>
            )}
          </View>
        )
      })}
      <View className="flex-row gap-2">
        <Input className="min-w-0 flex-1" value={text} onChangeText={setText} onSubmitEditing={add} inputMode="url" autoCapitalize="none" autoCorrect={false} placeholder={t('Andere Website, z. B. example.com')} accessibilityLabel={t('Andere Website, z. B. example.com')} testID="site-new" />
        <Button variant="outline" disabled={!own || !!open} onPress={add} testID="site-add"><Text>{t('Öffnen')}</Text></Button>
      </View>
      {!!problem && <Problem text={problem} />}
      <Foot action={action ?? t('Weiter@@setup')} disabled={!ready || !!open} busy={busy} onPress={finish} onLater={onLater} hint={ready ? undefined : t('Melde dich bei mindestens einer Website an.')} />
    </View>
  )
}
