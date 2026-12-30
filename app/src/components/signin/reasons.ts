import { t } from '@/lib/i18n'
import { isNetworkError } from '@/lib/connection'
import { JoinError, type JoinReason } from '@/lib/join'
import { SignInError, type Reason, type Server } from '@/lib/signin'

/** Why signing in did not work, and what to do now. A wrong password and an unknown address read the same. */
export function signInProblem(e: unknown, server: Server | null): string {
  if (!(e instanceof SignInError)) return t('Das hat nicht geklappt. Versuche es gleich noch einmal.')
  const minutes = Math.ceil(e.retryAfter / 60)
  const texts: Record<Reason, string> = {
    password: t('Mail oder Passwort stimmt nicht.'),
    browser: t('Dieses Konto meldet sich im Browser an.'),
    wait: minutes > 1 ? t('Zu viele Versuche. In {n} Minuten geht es weiter.', { n: minutes }) : t('Zu viele Versuche. Warte eine Minute.'),
    suspended: t('Dein Zugang ist gerade gesperrt. Frag, wer das Team verwaltet.'),
    other_person: t('Dieses Gerät gehört dort schon jemand anderem. Wer es benutzt, kann es unter Einstellungen, Geräte entfernen.'),
    update: t('Diese Box braucht zuerst ein Update. Öffne sie im Browser.'),
    ticket: t('Das hat zu lange gedauert. Melde dich noch einmal an.'),
    unreachable: t('{server} antwortet gerade nicht. Prüfe deine Verbindung.', { server: server?.name ?? t('Der Server') }),
    other: t('Unter dieser Adresse antwortet keine Agentbox.'),
    failed: t('Das hat nicht geklappt. Versuche es gleich noch einmal.'),
  }
  return texts[e.reason]
}

/** Why a link does not work any more, or what is wrong in the form. */
export function joinProblem(e: unknown): string {
  if (isNetworkError(e)) return t('Der Link gilt nicht mehr, oder die Agentbox ist gerade nicht erreichbar.')
  const texts: Record<JoinReason, string> = {
    expired: t('Dieser Link ist abgelaufen. Lass dir einen neuen schicken.'),
    used: t('Dieser Link wurde schon benutzt. Melde dich mit deinem Passwort an oder lass dir einen neuen schicken.'),
    revoked: t('Diese Einladung wurde zurückgezogen.'),
    renewed: t('Es gibt einen neueren Link. Nimm den, den du zuletzt bekommen hast.'),
    unknown: t('Dieser Link ist unvollständig oder gilt nicht mehr.'),
    wait: t('Zu viele Versuche. Warte eine Minute.'),
    taken: t('Damit meldet sich dort schon jemand an. Nimm eine andere Mail oder einen anderen Benutzernamen.'),
    other_person: t('Dieses Gerät gehört dort schon jemand anderem. Wer es benutzt, kann es unter Einstellungen, Geräte entfernen.'),
    form: t('Prüfe deine Angaben.'),
    failed: t('Das hat nicht geklappt. Versuche es gleich noch einmal.'),
  }
  return texts[e instanceof JoinError ? e.reason : 'failed'] ?? texts.failed
}
