// What the rights and roles of a box are called (shared/rights.ts), and who did what in the activity.
import { FIXED_ROLES, isFixedRole, RIGHT_GROUPS, type FixedRole, type Right, type RightGroup } from '@shared/rights'
import { t } from '@/lib/i18n'
import type { ActivityEntry } from '@/lib/team'

/** {name} is the assistant's. */
export const GROUP_LABEL: Record<RightGroup, string> = { tasks: 'Aufgaben', view: 'Ansehen', ace: '{name}', connections: 'Verbindungen', box: 'Diese Box' }
/** The rights of a group that show here: the one for connected boxes only where the box has them. */
export const rightsIn = (group: RightGroup, boxes: boolean) => (RIGHT_GROUPS[group] as readonly Right[]).filter((r) => boxes || r !== 'boxes.connect')
export const RIGHT_TEXT: Record<Right, { label: string; hint?: string }> = {
  'cards.create': { label: 'Karten und Chats anlegen' },
  'cards.write': { label: 'In Chats schreiben' },
  'cards.own': { label: 'Eigene Karten bearbeiten', hint: 'Verschieben, archivieren und stoppen, was man selbst angelegt hat oder wofür man zuständig ist' },
  'cards.all': { label: 'Alle Karten bearbeiten', hint: 'Auch die von anderen, und festlegen, wer zuständig ist' },
  'approvals.answer': { label: 'Freigaben und Rückfragen beantworten', hint: 'Bei eigenen Karten. Bei allen, wenn auch „Alle Karten bearbeiten“ an ist' },
  'projects.manage': { label: 'Projekte und Labels verwalten' },
  'board.view': { label: 'Boards und Chats ansehen' },
  'files.view': { label: 'Dateien und Ergebnisse öffnen' },
  'usage.view': { label: 'Verbrauch ansehen' },
  'activity.view': { label: 'Aktivität ansehen', hint: 'Wer wann was geändert hat' },
  'ace.manage': { label: '{name} und Assistenten ändern', hint: 'Regeln, Gedächtnis und weitere Assistenten' },
  'automations.manage': { label: 'Automationen anlegen und stoppen' },
  'plugins.use': { label: 'Plugins benutzen', hint: 'Zum Beispiel Mails' },
  'apps.manage': { label: 'Apps und Fähigkeiten einrichten', hint: 'Auch Programme und Plugins' },
  'code.manage': { label: 'Code und Repositories verwalten', hint: 'Auch Anmeldungen und Schlüssel dafür' },
  'ai.manage': { label: 'KI Konten und Modelle ändern', hint: 'Auch die Ausgabengrenze' },
  'browser.use': { label: 'Browser der Box benutzen', hint: 'Mit allen Seiten, auf denen er angemeldet ist' },
  'members.manage': { label: 'Mitglieder und Rollen verwalten' },
  'boxes.connect': { label: 'Andere Boxen verbinden', hint: 'Einladen, bestätigen und trennen' },
  'box.manage': { label: 'Updates und Zustand verwalten' },
  'box.data': { label: 'Alle Daten laden und zurückspielen' },
}

export const ROLE_TEXT: Record<FixedRole, { label: string; hint: string }> = {
  owner: { label: 'Besitzer', hint: 'Darf alles. Es gibt genau einen.' },
  admin: { label: 'Admin', hint: 'Verwaltet alles, nur nicht den Besitz und die Sicherung aller Daten' },
  member: { label: 'Mitglied', hint: 'Arbeitet mit Karten und Chats, ändert keine Einstellungen' },
  viewer: { label: 'Beobachter', hint: 'Sieht zu und ändert nichts' },
}
/** `name`: of an own role. */
export const roleLabel = (role: string, name: string | null) => (isFixedRole(role) ? t(ROLE_TEXT[role].label) : name ?? t('Eigene Rolle'))
/** "Member", "Member, adjusted". */
export const roleOf = (who: { role: string; roleName: string | null; adjusted?: boolean }) =>
  (who.adjusted ? t('{role}, angepasst', { role: roleLabel(who.role, who.roleName) }) : roleLabel(who.role, who.roleName))

/** "Only the owner …" for a page somebody came to by a link. */
export const onlyFor = (right: Right) => (FIXED_ROLES.admin.includes(right)
  ? t('Das darf in diesem Team nur, wer es verwaltet, zum Beispiel ein Admin.')
  : t('Das darf in diesem Team nur der Besitzer.'))

/** After the name, with and without what it was done to. */
const DID: Record<string, [string, string?]> = {
  'members/invite': ['hat {target} eingeladen'],
  'members/inviteRenew': ['hat den Link für {target} erneuert'],
  'members/inviteRevoke': ['hat die Einladung für {target} zurückgezogen'],
  'members/inviteSend': ['hat {target} die Einladung geschickt'],
  'members/update': ['hat die Rechte von {target} geändert'],
  'members/suspend': ['hat {target} gesperrt'],
  'members/unsuspend': ['hat die Sperre von {target} aufgehoben'],
  'members/remove': ['hat {target} entfernt'],
  'members/resetLink': ['hat für {target} einen Link für ein neues Passwort erstellt'],
  'members/transfer': ['hat den Besitz an {target} übergeben'],
  'members/saveRole': ['hat die Rolle {target} gespeichert'],
  'members/removeRole': ['hat die Rolle {target} gelöscht'],
  'members/saveTeam': ['hat das Team in {target} umbenannt'],
  'members/saveMail': ['hat den Mailserver {target} eingetragen', 'hat den Mailserver entfernt'],
  'members/updateMe': ['hat das eigene Profil geändert'],
  'members/setPassword': ['hat das eigene Passwort geändert'],
  'join/redeem': ['ist dem Team beigetreten'],
  'join/password': ['hat ein neues Passwort gesetzt'],
  'auth/login': ['hat sich angemeldet'],
  'auth/changePassword': ['hat das eigene Passwort geändert'],
  'data/download': ['hat alle Daten geladen'],
  'data/restore': ['hat eine Sicherung zurückgespielt'],
  'toolkit/apply': ['hat {target} eingerichtet', 'hat Apps und Fähigkeiten geändert'],
  'toolkit/addServer': ['hat {target} hinzugefügt', 'hat eine App hinzugefügt'],
  'toolkit/connect': ['hat {target} verbunden', 'hat eine App verbunden'],
  'toolkit/signOut': ['hat {target} getrennt', 'hat eine App getrennt'],
  'repos/clone': ['hat {target} geladen', 'hat Repositories geladen'],
  'repos/remove': ['hat {target} von der Box entfernt', 'hat ein Repository entfernt'],
  'soul/saveRules': ['hat die Regeln für {name} geändert'],
  'workflows/start': ['hat die Automation {target} gestartet', 'hat eine Automation gestartet'],
  'workflows/stop': ['hat die Automation {target} gestoppt', 'hat eine Automation gestoppt'],
  'profiles/create': ['hat den Assistenten {target} angelegt', 'hat einen Assistenten angelegt'],
  'profiles/remove': ['hat den Assistenten {target} entfernt', 'hat einen Assistenten entfernt'],
  'ai/setHermesModel': ['hat das Modell auf {target} gestellt', 'hat das Modell geändert'],
  'devices/revoke': ['hat das Gerät {target} entfernt', 'hat ein Gerät entfernt'],
  'devices/rename': ['hat das Gerät {target} umbenannt', 'hat ein Gerät umbenannt'],
  'devices/add': ['hat sich auf {target} angemeldet', 'hat sich auf einem neuen Gerät angemeldet'],
  'devices/confirm': ['hat das Gerät {target} bestätigt', 'hat ein Gerät bestätigt'],
  'pair/redeem': ['hat das Gerät {target} gekoppelt', 'hat ein Gerät gekoppelt'],
  'system/update': ['hat die Box aktualisiert'],
  'system/updateStart': ['hat die Box auf {target} aktualisiert', 'hat die Box aktualisiert'],
  'boxes/invite': ['hat eine andere Box eingeladen'],
  'boxes/inviteRevoke': ['hat die Einladung für eine andere Box zurückgezogen'],
  'boxes/inviteRestore': ['hat die Einladung für eine andere Box wiederhergestellt'],
  'boxes/accept': ['hat die Einladung von {target} angenommen', 'hat die Einladung einer anderen Box angenommen'],
  'boxes/confirm': ['hat die Box mit {target} verbunden', 'hat die Box mit einer anderen verbunden'],
  'boxes/reject': ['hat die Verbindung mit {target} abgelehnt', 'hat die Verbindung mit einer anderen Box abgelehnt'],
  'boxes/end': ['hat die Box von {target} getrennt', 'hat die Verbindung mit einer anderen Box getrennt'],
  'browser/open': ['hat {target} im Browser der Box geöffnet', 'hat den Browser der Box geöffnet'],
}
/** A newer box may log what this app has no words for. */
const CHANGED: Record<string, string> = {
  members: 'hat das Team geändert', toolkit: 'hat Apps und Fähigkeiten geändert', skills: 'hat Fähigkeiten geändert', programs: 'hat Programme geändert',
  writes: 'hat eine Freigabe beantwortet', repos: 'hat Repositories geändert', clis: 'hat Anmeldungen für Code geändert', ssh: 'hat den Schlüssel für Code geändert',
  git: 'hat den Namen für Code geändert', soul: 'hat die Anweisungen für {name} geändert', profiles: 'hat Assistenten geändert', workflows: 'hat Automationen geändert',
  ai: 'hat KI Konten geändert', browser: 'hat den Browser der Box benutzt', devices: 'hat Geräte geändert', system: 'hat die Einstellungen der Box geändert',
  boxes: 'hat die verbundenen Boxen geändert', onboarding: 'hat die Einrichtung geändert', signin: 'hat die Anmeldung von unterwegs geändert',
}
export function didText({ action, target }: Pick<ActivityEntry, 'action' | 'target'>, assistant: string) {
  const [withTarget, without] = DID[action] ?? []
  const text = (target ? withTarget : without ?? withTarget) ?? CHANGED[action.split('/')[0]] ?? 'hat etwas geändert'
  return t(text, { target: target ?? '', name: assistant })
}
