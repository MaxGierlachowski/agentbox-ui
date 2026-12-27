// What the parts of the setup are called and good for: on their cards, on their pages and in the settings.
import { AudioLines, Clock, FolderGit2, Globe, Plug, Smartphone, Sparkles, UserRound, WandSparkles, type LucideIcon } from 'lucide-react-native'
import type { SetupId } from '@/lib/box-api'
import { useSetup } from '@/lib/box-setup'
import { t } from '@/lib/i18n'

export type Part = {
  icon: LucideIcon
  title: string
  short: string
  minutes: number
  why: string
  gains: string[]
  safe: string
  faq: [question: string, answer: string][]
}

/** The AI step where a Claude plan is for the coding agents only. */
const aceKey = (): Part => ({
  icon: Sparkles, title: t('API Schlüssel für Ace hinterlegen'), short: t('KI Konto'), minutes: 2,
  why: t('Ace denkt über einen API Schlüssel. Ohne ihn kann er dir alles zeigen, aber nicht antworten und nicht arbeiten.'),
  gains: [t('Ace antwortet und fängt an zu arbeiten'), t('Deine Coding Agents können dein Claude Abo nutzen')],
  safe: t('Der Schlüssel geht direkt von deinem Browser zu deiner Agentbox und wird nicht wieder angezeigt.'),
  faq: [
    [t('Reicht mein Claude Abo?'), t('Für deine Coding Agents ja. Ace selbst braucht einen API Schlüssel von Anthropic, OpenAI oder OpenRouter.')],
    [t('Was kostet ein API Schlüssel?'), t('Du zahlst beim Anbieter, was Ace verbraucht. In den Einstellungen unter Verbrauch siehst du, wofür.')],
  ],
})

const PARTS: Record<SetupId, () => Part> = {
  ai: () => ({
    icon: Sparkles, title: t('Claude Konto verbinden'), short: t('KI Konto'), minutes: 1,
    why: t('Ace denkt mit Claude. Ohne Konto kann er dir alles zeigen, aber nicht antworten und nicht arbeiten.'),
    gains: [t('Ace antwortet und fängt an zu arbeiten'), t('Deine Coding Agents nutzen dasselbe Konto'), t('Ein zweites Konto kannst du später ergänzen')],
    safe: t('Die Anmeldung geht direkt von deinem Browser zu deiner Agentbox. Niemand sonst bekommt sie zu sehen.'),
    faq: [
      [t('Welches Abo brauche ich?'), t('Jedes bezahlte Claude Abo. Mit einem größeren kann Ace länger arbeiten, bevor er pausieren muss. Ein API Schlüssel geht auch.')],
      [t('Was kostet das?'), t('Mit einem Claude Abo nichts extra. In den Einstellungen unter Verbrauch siehst du, was Ace wofür gebraucht hat.')],
    ],
  }),
  you: () => ({
    icon: UserRound, title: t('Erzähl Ace von dir'), short: t('Über dich'), minutes: 1,
    why: t('Wenn Ace weiß, was du machst, schlägt er das Richtige vor und fragt weniger.'),
    gains: [t('Fähigkeiten und Routinen, die zu deiner Arbeit passen'), t('Ace spricht dich mit deinem Namen an')],
    safe: t('Das bleibt auf deiner Agentbox. Du kannst es jederzeit lesen und ändern.'),
    faq: [[t('Kann ich das später ändern?'), t('Ja, in den Einstellungen unter Ace, oder du sagst es ihm einfach in einem Chat.')]],
  }),
  repos: () => ({
    icon: FolderGit2, title: t('Code verbinden'), short: t('Code und Projekte'), minutes: 2,
    why: t('Ace holt deine Projekte auf deine Agentbox und arbeitet dort daran. Du bekommst Pull Requests.'),
    gains: [t('Deine Repositories werden Projekte in Agentbox'), t('Ein Schlüssel für diese Box wird gemacht und für dich eingetragen'), t('Coding Agents können sofort loslegen')],
    safe: t('Der Schlüssel entsteht auf deiner Agentbox und verlässt sie nie. Du kannst ihn bei deinem Anbieter jederzeit löschen.'),
    faq: [
      [t('Ändert Ace meinen Hauptzweig?'), t('Er arbeitet auf einem eigenen Branch und schlägt Änderungen als Pull Request vor. Willst du ganz sicher gehen, schütze den Hauptzweig zusätzlich bei deinem Anbieter.')],
      [t('Wir nutzen mehr als einen Dienst'), t('GitHub, GitLab und Bitbucket gehen nebeneinander.')],
    ],
  }),
  accounts: () => ({
    icon: Plug, title: t('Apps verbinden'), short: t('Apps und Dienste'), minutes: 2,
    why: t('Mit Mail, Kalender und deinen Werkzeugen weiß Ace, was los ist, und kann vorbereiten, bevor du fragst.'),
    gains: [t('Ace findet, was du meinst, ohne dass du etwas kopierst'), t('Routinen wie ein Morgenüberblick werden nützlich')],
    safe: t('Du meldest dich beim Dienst selbst an. Trennen kannst du ihn jederzeit in den Einstellungen.'),
    faq: [
      [t('Verschickt Ace Mails für mich?'), t('Er schreibt Entwürfe. Wann er fragen muss, legst du in deinen Regeln für Ace fest.')],
      [t('Meine App ist nicht dabei'), t('Tipp ihren Namen oben in die Suche: Dort findest du Tausende. Gibt es keine Verbindung, melde dich im Browser deiner Agentbox bei ihr an.')],
    ],
  }),
  toolkit: () => ({
    icon: WandSparkles, title: t('Fähigkeiten für Ace auswählen'), short: t('Fähigkeiten'), minutes: 1,
    why: t('Eine Fähigkeit ist eine kurze Anleitung, wie etwas gut gemacht wird. Ace nimmt von selbst die richtige.'),
    gains: [t('Bessere Ergebnisse ohne lange Erklärungen'), t('Eine Auswahl für deine Arbeit steht schon bereit')],
    safe: t('Fähigkeiten sind Texte auf deiner Agentbox. Du kannst jede davon lesen.'),
    faq: [[t('Macht das Ace langsamer?'), t('Nein. Er öffnet eine Fähigkeit erst, wenn eine Aufgabe sie braucht.')]],
  }),
  soul: () => ({
    icon: AudioLines, title: t('Regeln für Ace festlegen'), short: t('Wie Ace arbeitet'), minutes: 1,
    why: t('Sag, was Ace allein machen darf und wo er fragen soll. Es gilt für alles, was er tut.'),
    gains: [t('Keine Überraschungen'), t('Weniger Fragen bei Kleinigkeiten')],
    safe: t('Du kannst die Regeln jederzeit in den Einstellungen unter Ace ändern.'),
    faq: [[t('Was, wenn ich nichts festlege?'), t('Dann entscheidet Ace selbst, wann er dich fragt. Mit eigenen Regeln weißt du es vorher.')]],
  }),
  routines: () => ({
    icon: Clock, title: t('Aussuchen, was Ace von selbst macht'), short: t('Routinen'), minutes: 1,
    why: t('Ace kann Dinge zu festen Zeiten erledigen, auch wenn deine Geräte aus sind. Das Ergebnis liegt in deiner Inbox.'),
    gains: [t('Ein guter Überblick, bevor du anfängst'), t('Wiederkehrende Arbeit passiert ohne dich')],
    safe: t('Jede Routine lässt sich jederzeit ändern oder anhalten.'),
    faq: [[t('Verbrauchen Routinen mein Claude Abo?'), t('Ein wenig. In den Einstellungen unter Verbrauch siehst du, wie viel.')]],
  }),
  browser: () => ({
    icon: Globe, title: t('Für Ace auf Websites anmelden'), short: t('Browser'), minutes: 2,
    why: t('Deine Agentbox hat einen eigenen Browser. Melde dich dort einmal an, und Ace kann auch Websites nutzen, die keine Verbindung anbieten.'),
    gains: [t('Ace findet auch, was hinter einer Anmeldung liegt'), t('Er kann Formulare für dich ausfüllen')],
    safe: t('Dein Passwort gibst du im Browser deiner Agentbox ein. Ace sieht es nicht.'),
    faq: [[t('Kann ich zusehen?'), t('Ja. Du kannst den Browser jederzeit öffnen und selbst übernehmen.')]],
  }),
  devices: () => ({
    icon: Smartphone, title: t('Nimm Ace mit'), short: t('Handy'), minutes: 1,
    why: t('Die App zeigt dasselbe Board und dieselben Chats. Ace kann dich auch unterwegs etwas fragen.'),
    gains: [t('Eine Nachricht, wenn etwas fertig ist oder Ace dich braucht'), t('Aufgaben unterwegs abgeben, auch per Sprache')],
    safe: t('Dein Handy spricht direkt mit deiner Agentbox. In den Einstellungen kannst du es wieder entfernen.'),
    faq: [[t('iPhone und Android?'), t('Beides. Du kannst so viele Geräte verbinden, wie du möchtest.')]],
  }),
}
export const partOf = (id: SetupId) => PARTS[id]()
/** The same, with the AI step as this box needs it. */
export function usePartOf() {
  const aceNeedsKey = !!useSetup()?.aceNeedsKey
  return (id: SetupId) => (id === 'ai' && aceNeedsKey ? aceKey() : partOf(id))
}
