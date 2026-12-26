// The parts of the box's setup that are still open: a card each in the board's first column, and the view a card
// opens, which says what the part is good for and leads to it (lib/box-setup.ts).
import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'
import { Blocks, Check, GitBranch, Globe, KeyRound, Mail, Repeat, SlidersHorizontal, Smartphone, User, type LucideIcon } from 'lucide-react-native'
import { DeviceDialog } from '@/components/devices/DeviceDialog'
import { Button } from '@/components/ui/button'
import { CardShell } from '@/components/ui/card'
import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { clearSetup, dismissSetup, loadSetup, openSetupPage, servedByBox, showSetup, useOpenSetup, useSetupCards, type SetupId } from '@/lib/box-setup'
import { t } from '@/lib/i18n'
import { toast, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { isWebDesktop as D } from '@/lib/web-input'

type Part = { icon: LucideIcon; title: string; hint: string; why: string; gains: string[] }

const parts = (): Record<SetupId, Part> => ({
  ai: {
    icon: KeyRound, title: t('KI verbinden'), hint: t('Damit Ace antworten kann'),
    why: t('Ace braucht einen KI Zugang zum Denken. Dein vorhandenes Claude Abo reicht aus.'),
    gains: [t('Ace antwortet dir und erledigt Aufgaben'), t('Coding Agents nutzen denselben Zugang')],
  },
  you: {
    icon: User, title: t('Erzähl Ace von dir'), hint: t('Dann zeigt er dir, was zu dir passt'),
    why: t('Ace schlägt Apps, Fähigkeiten und Routinen passend zu deiner Arbeit vor.'),
    gains: [t('Vorschläge, die zu deiner Arbeit passen'), t('Ace spricht dich mit deinem Namen an')],
  },
  repos: {
    icon: GitBranch, title: t('Code und Projekte verbinden'), hint: t('GitHub, GitLab oder Bitbucket'),
    why: t('Melde dich einmal an. Die Schlüssel richtet deine Agentbox selbst ein.'),
    gains: [t('Deine Repositories werden Projekte in Agentbox'), t('Ace macht dort weiter, wo du aufgehört hast'), t('Änderungen kommen als Pull Request zu dir')],
  },
  accounts: {
    icon: Mail, title: t('Apps und Dienste verbinden'), hint: t('Mail, Kalender, Slack, Notion und mehr'),
    why: t('Verbinde die Dienste, die du jeden Tag nutzt. Du entscheidest, welche.'),
    gains: [t('Ace liest nach, statt dich zu fragen'), t('Antworten, Termine und Berichte sind vorbereitet, wenn du sie brauchst')],
  },
  toolkit: {
    icon: Blocks, title: t('Fähigkeiten für Ace auswählen'), hint: t('Passend zu deiner Arbeit'),
    why: t('Fähigkeiten zeigen Ace, wie Aufgaben aus deinem Beruf gut gemacht werden.'),
    gains: [t('Eine Auswahl für deine Arbeit steht schon bereit'), t('Du kannst später jederzeit etwas ändern')],
  },
  soul: {
    icon: SlidersHorizontal, title: t('Sag Ace, wie du arbeitest'), hint: t('Tonfall und Vorlieben'),
    why: t('Ein paar Antworten zum Antippen, und Ace arbeitet so, wie du es magst.'),
    gains: [t('Antworten so kurz oder ausführlich, wie du willst'), t('Ace weiß, wann du gefragt werden möchtest')],
  },
  routines: {
    icon: Repeat, title: t('Routinen für Ace'), hint: t('Was er tut, ohne dass du fragst'),
    why: t('Ace erledigt Dinge zu festen Zeiten. Das Ergebnis liegt bereit, wenn du deinen Tag beginnst.'),
    gains: [t('Du suchst aus, was wann passiert'), t('Jede Routine lässt sich jederzeit ändern oder anhalten')],
  },
  browser: {
    icon: Globe, title: t('Im Browser anmelden'), hint: t('Einmal anmelden, Ace nutzt denselben Browser'),
    why: t('Deine Agentbox hat einen eigenen Browser. Wo du dich dort anmeldest, kann Ace für dich arbeiten.'),
    gains: [t('Funktioniert auch mit Diensten ohne eigene Verbindung'), t('Dein Passwort gibst du nur auf der Seite selbst ein')],
  },
  devices: {
    icon: Smartphone, title: t('Handy verbinden'), hint: t('Nimm Ace mit'),
    why: t('Scanne einen Code, und Ace ist auch unterwegs dabei.'),
    gains: [t('Aufgaben unterwegs abgeben, auch per Sprache'), t('Eine Nachricht, wenn etwas fertig ist oder Ace dich braucht')],
  },
})

export function SetupCards({ ids, className }: { ids: SetupId[]; className?: string }) {
  if (!ids.length) return null
  const all = parts()
  return (
    <View className={cn('gap-2', className)} testID="setup-cards">
      {ids.map((id) => {
        const { icon, title, hint } = all[id]
        return (
          <CardShell key={id} onPress={() => showSetup(id)} className="gap-1.5" testID={`setup-card-${id}`}>
            <View className="flex-row items-start gap-2">
              <Icon as={icon} size={D ? 14 : 16} tone="primary" style={{ marginTop: 2 }} />
              <Text className={cn('min-w-0 flex-1 font-medium', D ? 'text-dense leading-[18px]' : 'text-touch leading-snug')} numberOfLines={2}>{title}</Text>
            </View>
            <Text className={cn('text-muted-foreground', D ? 'text-xs leading-4' : 'text-dense')} numberOfLines={2}>{hint}</Text>
            <Text className={cn('text-muted-foreground', D ? 'text-meta' : 'text-xs')}>{t('Einrichtung')}</Text>
          </CardShell>
        )
      })}
    </View>
  )
}

/** Keeps the cards up to date and shows the view of the one that was tapped. */
export function SetupHost() {
  const onBox = useStore((s) => s.auth === 'ok' && s.backend?.install === 'agentbox')
  const cards = useSetupCards()
  const id = useOpenSetup()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!onBox) return
    loadSetup()
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') loadSetup() })
    return () => { sub.remove(); clearSetup() }
  }, [onBox])
  // Done meanwhile on another device: nothing left to set up here.
  if (!id || !cards.includes(id)) return null
  const { title, why, gains } = parts()[id]
  const served = servedByBox()
  const dismiss = async () => {
    setBusy(true)
    try {
      await dismissSetup(id)
      toast(t('Du findest alles weiter in den Einstellungen deiner Agentbox.'))
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    }
    setBusy(false)
  }
  return (
    <DeviceDialog
      open
      onClose={() => showSetup(null)}
      title={title}
      subtitle={why}
      testID="setup-view"
      footer={<>
        <Button variant="ghost" disabled={busy} onPress={dismiss} testID="setup-dismiss"><Text>{t('Brauche ich nicht')}</Text></Button>
        {served && <Button onPress={() => openSetupPage(id)} testID="setup-start"><Text>{t('Jetzt einrichten')}</Text></Button>}
      </>}
    >
      <View className="gap-2.5">
        {gains.map((gain) => (
          <View key={gain} className="flex-row items-start gap-2.5">
            <Icon as={Check} size={16} tone="primary" style={{ marginTop: 2 }} />
            <Text className="flex-1 text-sm">{gain}</Text>
          </View>
        ))}
      </View>
      {!served && <Text className="text-sm text-muted-foreground">{t('Öffne deine Agentbox im Browser, um das einzurichten.')}</Text>}
    </DeviceDialog>
  )
}
