// The owner's rules for Ace: a short sentence for the lists, with a longer text behind it that Ace reads along.
// A box keeps one line per rule: "**Short sentence.** The longer text".
import type { HermesSettings } from '@shared/types'

export type Rule = { title: string; detail: string }

/** Suggested rules (German is the source of the translations); the setup ticks the first three. */
export const RULE_IDEAS: Rule[] = [
  { title: 'Mach Kleinigkeiten, ohne zu fragen.', detail: 'Klein ist, was sich leicht zurücknehmen lässt und niemand außer mir sieht, zum Beispiel etwas nachlesen, sortieren, notieren oder einen Entwurf schreiben. Sag mir danach in einem Satz, was du getan hast. Ausnahme: Geld, Löschen und alles, was andere zu sehen bekommen.' },
  { title: 'Frag, bevor etwas nach außen geht.', detail: 'Das gilt für Mails, Nachrichten, Kommentare, Termine mit anderen und alles, was veröffentlicht wird. Zeig mir den fertigen Text und den Empfänger und warte auf mein Ja. Ein Entwurf braucht keine Frage. Ausnahme: Ich habe dir genau diesen Schritt in derselben Aufgabe aufgetragen.' },
  { title: 'Frag immer, wenn es Geld kostet.', detail: 'Das gilt für Käufe, Buchungen, Abos, Upgrades und bezahlte Dienste, auch bei kleinen Beträgen und bei Probezeiten, die danach etwas kosten. Nenne den Betrag, ob er einmalig oder regelmäßig anfällt, und wie man kündigt. Ausnahme: keine.' },
  { title: 'Antworte kurz und komm zum Punkt.', detail: 'Beginne mit dem Ergebnis. Ein paar Sätze reichen, Einzelheiten nur, wenn ich danach frage oder wenn sie meine Entscheidung ändern. Ausnahme: Texte, die ich ausdrücklich ausführlich haben möchte, zum Beispiel einen Bericht.' },
  { title: 'Erkläre Technisches in einfachen Worten.', detail: 'Schreib so, dass es jemand ohne Vorwissen versteht, und erkläre Fachwörter beim ersten Mal kurz. Sag zuerst, was es für mich bedeutet, zum Beispiel „Die Website ist für Besucher langsamer“. Ausnahme: Ich frage selbst nach technischen Einzelheiten.' },
  { title: 'Zeig mir einen kurzen Plan, bevor du etwas Größeres anfängst.', detail: 'Größer ist, was länger als etwa eine halbe Stunde dauert, mehrere Projekte berührt oder schwer zurückzunehmen ist. Nenne in höchstens fünf Punkten, was du tust und was sich ändert, und warte auf mein Ja. Ausnahme: Ich habe den Plan schon mit dir besprochen.' },
  { title: 'Frag, bevor du etwas löschst.', detail: 'Das gilt für Dateien, Mails, Termine, Projekte und Daten in Diensten. Sag, was genau verschwindet und ob es ein Zurück gibt. Archivieren ist erlaubt. Ausnahme: Zwischendateien, die du in derselben Aufgabe selbst angelegt hast.' },
]

export function parseRule(line: string): Rule {
  const m = line.match(/^\*\*(.+?)\*\*\s*(.*)$/)
  return m ? { title: m[1], detail: m[2] } : { title: line, detail: '' }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
export const ruleLine = ({ title, detail }: Rule) => (oneLine(detail) ? `**${oneLine(title)}** ${oneLine(detail)}` : oneLine(title))

export type QuietHours = NonNullable<HermesSettings['systemBot']['quietHours']>
export const QUIET: QuietHours = { from: '22:00', to: '07:00' }
