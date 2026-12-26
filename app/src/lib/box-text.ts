// The box writes its error messages in English. These are the ones an owner can meet, with their German text;
// {name} and {n} stand for what differs. A message that is not here is shown as it came.
const GERMAN: Record<string, string> = {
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
