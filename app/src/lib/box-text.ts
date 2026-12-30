// The box writes its error messages in English. These are the ones an owner can meet, with their German text;
// {name} and {n} stand for what differs. A message that is not here is shown as it came.
const GERMAN: Record<string, string> = {
  // People, roles and signing in
  'This person is not in the team.': 'Diese Person ist nicht im Team.',
  'You cannot change this person.': 'Diese Person kannst du nicht ändern.',
  'You cannot give rights or projects that you do not have.': 'Du kannst keine Rechte oder Projekte vergeben, die du selbst nicht hast.',
  'This invitation does not exist.': 'Diese Einladung gibt es nicht mehr.',
  'This invitation has no mail address.': 'Bei dieser Einladung steht keine Mail Adresse.',
  'This link does not work any more.': 'Dieser Link geht nicht mehr. Erstelle einen neuen.',
  'This role does not exist.': 'Diese Rolle gibt es nicht mehr.',
  'The fixed roles stay as they are.': 'Die festen Rollen bleiben, wie sie sind.',
  'You cannot change your own role.': 'Deine eigene Rolle kannst du nicht ändern.',
  'This role cannot be deleted.': 'Diese Rolle kannst du nicht löschen.',
  'Somebody still has this role. Choose another one for them.': 'Diese Rolle hat noch jemand. Wähle eine andere dafür.',
  'Somebody else uses this address.': 'Diese Mail Adresse benutzt schon jemand.',
  'Somebody else uses this username.': 'Diesen Benutzernamen gibt es schon.',
  'Keep a mail address or a username to sign in with.': 'Du brauchst eine Mail Adresse oder einen Benutzernamen, um dich anzumelden.',
  'Choose a mail address or a username first.': 'Trag zuerst eine Mail Adresse oder einen Benutzernamen ein.',
  'Change this address in your Agentbox account.': 'Diese Mail Adresse änderst du in deinem Agentbox Konto.',
  'Remove this person in the team of Agentbox Cloud.': 'Diese Person kommt aus deinem Agentbox Team. Nimm dort den Zugriff weg.',
  'This person does not come from the Cloud team.': 'Diese Person kommt nicht aus deinem Agentbox Team.',
  'On this box the owner of the Cloud team is the owner.': 'Auf dieser Box ist der Besitzer deines Agentbox Teams der Besitzer.',
  'Choose somebody else.': 'Wähle jemand anderen.',
  'The current password is wrong': 'Das aktuelle Passwort stimmt nicht.',
  'Set up a mail server first.': 'Richte zuerst einen Mailserver ein.',
  // Claude account, API keys and model
  '{name} rejected this key. Check that you copied all of it.': '{name} hat diesen Schlüssel abgelehnt. Prüfe, ob du ihn ganz kopiert hast.',
  'The box could not reach {name}. Nothing was saved. Try again.': 'Deine Agentbox hat {name} nicht erreicht. Es wurde nichts gespeichert. Versuch es noch einmal.',
  '{name} is limiting requests for this key right now. Nothing was saved. Try again in a minute.': '{name} nimmt für diesen Schlüssel gerade keine Anfragen mehr an. Es wurde nichts gespeichert. Versuch es in einer Minute noch einmal.',
  '{name} could not check the key (error {n}). Nothing was saved. Try again in a minute.': '{name} konnte den Schlüssel nicht prüfen (Fehler {n}). Es wurde nichts gespeichert. Versuch es in einer Minute noch einmal.',
  'The key is valid, but the box could not save it. Try again.': 'Der Schlüssel ist gültig, konnte aber nicht gespeichert werden. Versuch es noch einmal.',
  'The box could not remove the key. Try again.': 'Der Schlüssel konnte nicht entfernt werden. Versuch es noch einmal.',
  'The key is removed, but Ace could not be updated. Connect Ace again.': 'Der Schlüssel ist entfernt, aber Ace nutzt ihn noch. Verbinde Ace neu.',
  'Add an {name} API key first.': 'Füge zuerst einen API Schlüssel von {name} hinzu.',
  'Ace needs an API key on this box.': 'Auf dieser Agentbox braucht Ace einen API Schlüssel.',
  'Sign Ace in with your Claude plan first.': 'Melde Ace zuerst mit deinem Claude Abo an.',
  'Signed in, but the account could not be saved. Try again.': 'Du bist angemeldet, aber das Konto konnte nicht gespeichert werden. Versuch es noch einmal.',
  'Signed in, but Ace could not be set up. Try again.': 'Du bist angemeldet, aber Ace konnte nicht eingerichtet werden. Versuch es noch einmal.',
  'This account does not exist anymore.': 'Dieses Konto gibt es nicht mehr.',
  'The account is removed, but Ace could not be updated. Connect Ace again.': 'Das Konto ist entfernt, aber Ace nutzt es noch. Verbinde Ace neu.',
  'Could not switch to this account. Try again.': 'Der Wechsel zu diesem Konto hat nicht geklappt. Versuch es noch einmal.',
  'The coding agents could not be updated. Try again.': 'Die Coding Agents konnten nicht umgestellt werden. Versuch es noch einmal.',
  'The box could not switch the model. Try again.': 'Das Modell konnte nicht gewechselt werden. Versuch es noch einmal.',
  // Ace's first answer
  'The model answered, but not as expected. Try another model.': 'Das Modell hat geantwortet, aber nicht wie erwartet. Versuch ein anderes Modell.',
  'This account has no credit left. Add credit with your AI provider, then try again.': 'Dieses Konto hat kein Guthaben mehr. Lade es bei deinem KI Anbieter auf und versuch es noch einmal.',
  'Your AI provider rejected the login. Connect it again.': 'Dein KI Anbieter hat die Anmeldung abgelehnt. Verbinde ihn neu.',
  'This account has reached its limit for now. Try again later.': 'Dieses Konto hat sein Limit gerade erreicht. Versuch es später noch einmal.',
  'This account cannot use this model. Pick another one.': 'Dieses Konto kann das Modell nicht nutzen. Nimm ein anderes.',
  'Your AI provider has trouble right now. Try again in a minute.': 'Dein KI Anbieter hat gerade eine Störung. Versuch es in einer Minute noch einmal.',
  'Ace did not answer in time. Try again.': 'Ace hat nicht rechtzeitig geantwortet. Versuch es noch einmal.',
  'Ace could not get an answer from the model. Try again or pick another model.': 'Ace hat vom Modell keine Antwort bekommen. Versuch es noch einmal oder nimm ein anderes Modell.',
  // Apps and skills
  '{name} is new or has changed. Look at it and confirm it first.': '{name} ist neu oder hat sich geändert. Sieh es dir an und bestätige es zuerst.',
  'There is already a skill called {name}. Remove that one first.': 'Es gibt schon eine Fähigkeit namens {name}. Entferne sie zuerst.',
  'There is already a connection called {name}.': 'Es gibt schon eine Verbindung namens {name}.',
  'This is not the address of a repository.': 'Das ist keine Adresse eines Repositorys.',
  'This repository is empty.': 'Dieses Repository ist leer.',
  'This entry is gone. Search again.': 'Diesen Eintrag gibt es nicht mehr. Such noch einmal.',
  'This skill is no longer in its repository.': 'Diese Fähigkeit liegt nicht mehr in ihrem Repository.',
  'This skill contains links.': 'Diese Fähigkeit enthält Verweise auf andere Dateien und wird deshalb nicht installiert.',
  'The last install is still stopping. Try again in a minute.': 'Die letzte Installation wird noch beendet. Versuch es in einer Minute noch einmal.',
  '{name} needs {other} first.': '{name} braucht zuerst {other}.',
  'The service did not offer a sign in.': 'Der Dienst bietet keine Anmeldung an.',
  'The service has no safe sign in page.': 'Der Dienst hat keine sichere Seite zum Anmelden.',
  'Google needs every permission on the list. Start again and tick all of them.': 'Google braucht jede Berechtigung auf der Liste. Fang noch einmal an und setz alle Häkchen.',
  'The administrator of this Google account does not allow Agentbox.': 'Die Verwaltung dieses Google Kontos lässt Agentbox nicht zu.',
  'This question is over.': 'Diese Frage ist schon vorbei.',
  'Google cannot be reached right now. Try again later.': 'Google ist gerade nicht erreichbar. Versuch es später noch einmal.',
  'Google did not answer as expected. Try again.': 'Google hat nicht wie erwartet geantwortet. Versuch es noch einmal.',
  // Programs
  'Enter the name of the program at npm, for example netlify-cli.': 'Gib den Namen des Programms bei npm ein, zum Beispiel netlify-cli.',
  'There is no program called {name} at npm.': 'Bei npm gibt es kein Programm namens {name}.',
  'npm does not answer right now. Try again in a minute.': 'npm antwortet gerade nicht. Versuch es in einer Minute noch einmal.',
  '{name} is not a program that can be started.': '{name} ist kein Programm, das man starten kann.',
  'Enter how the program signs in, for example login.': 'Gib an, womit sich das Programm anmeldet, zum Beispiel login.',
  'Leave out the key. You are asked for it in the next step.': 'Lass den Schlüssel weg. Du wirst im nächsten Schritt danach gefragt.',
  'This question is over. Look at the next one.': 'Diese Frage ist schon vorbei.',
  'The program is still signed in. Try again.': 'Das Programm ist noch angemeldet. Versuch es noch einmal.',
  // Code
  'Bitbucket does not know this key yet. Add it there, then check again.': 'Bitbucket kennt den Schlüssel noch nicht. Füge ihn dort ein und prüfe noch einmal.',
  '{name} did not accept this token': '{name} hat dieses Token nicht angenommen.',
  'Could not sign out of {name}': 'Die Abmeldung von {name} hat nicht geklappt.',
  'The sign in did not finish. Try again.': 'Die Anmeldung wurde nicht abgeschlossen. Versuch es noch einmal.',
  'Sign in to GitHub or GitLab instead of putting a token into the address.': 'Melde dich bei GitHub oder GitLab an, statt ein Token in die Adresse zu schreiben.',
  'Not a repository URL: {name}': 'Das ist keine Adresse eines Projekts: {name}',
  'No such project here.': 'Dieses Projekt gibt es hier nicht.',
  'This is a working copy of another project. Remove that one.': 'Das ist eine Arbeitskopie eines anderen Projekts. Entferne jenes.',
}

const escape = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
const PATTERNS = Object.entries(GERMAN).map(([english, german]) => ({ german, match: new RegExp(`^${escape(english).replace(/\{(\w+)\}/g, '(?<$1>.+)')}$`) }))

export function boxText(message: string, lang: 'de' | 'en') {
  if (lang === 'en') return message
  for (const { german, match } of PATTERNS) {
    const found = message.match(match)
    if (found) return german.replace(/\{(\w+)\}/g, (_, key) => found.groups?.[key] ?? '')
  }
  return message
}
