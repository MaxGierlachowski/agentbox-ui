// English texts about the people of a box on cards, in chats and in the inbox (docs/plan of agentbox, part M6).
export const PEOPLE: Record<string, string> = {
  'Das darfst du in diesem Team nicht. Frag, wer das Team verwaltet.': 'You are not allowed to do this in this team. Ask whoever manages it.',
  // cards
  'Zuständig': 'In charge',
  'Zuständig {assignee}': '{assignee} in charge',
  'Erstellt von {creator}, zuständig {assignee}': 'Created by {creator}, {assignee} in charge',
  'Erstellt von {creator}, niemand zuständig': 'Created by {creator}, nobody in charge',
  'Zuständig und Verlauf': 'Person in charge and history',
  '{name} (du)': '{name} (you)',
  'Niemand': 'Nobody',
  'Karte übernehmen': 'Take this card',
  'Noch nichts festgehalten.': 'Nothing recorded yet.',
  'Meine': 'Mine',
  'Karten von': 'Cards of',
  'Karten von: {who}': 'Cards of: {who}',

  // a card's history
  '{name} hat die Karte angelegt': '{name} created the card',
  '{name} hat die Zuständigkeit entfernt': '{name} removed the person in charge',
  '{name} hat die Karte übernommen': '{name} took the card',
  '{name} hat {other} zuständig gemacht': '{name} put {other} in charge',
  '{name} hat die Spalte auf automatisch gestellt': '{name} set the column to automatic',
  '{name} hat die Karte nach {column} verschoben': '{name} moved the card to {column}',
  '{name} hat die Karte archiviert': '{name} archived the card',
  '{name} hat die Karte wiederhergestellt': '{name} restored the card',
  '{name} hat die Karte gesnoozt': '{name} snoozed the card',
  '{name} hat die Karte aufgeweckt': '{name} ended the snooze',
  '{name} hat das Label {label} gesetzt': '{name} set the label {label}',
  '{name} hat das Label entfernt': '{name} removed the label',
  '{name} hat Ace gestoppt': '{name} stopped Ace',
  '{name} hat eine Freigabe erteilt': '{name} gave an approval',
  '{name} hat eine Freigabe abgelehnt': '{name} denied an approval',
  '{name} hat eine Rückfrage beantwortet': '{name} answered a question',

  // approvals and questions
  'Erlaubt von {name}, {time}': 'Allowed by {name}, {time}',
  'Abgelehnt von {name}, {time}': 'Denied by {name}, {time}',
  'Beantwortet von {name}, {time}': 'Answered by {name}, {time}',
  'Darauf antwortet {name}.': '{name} answers this.',
  'Darauf antwortet, wer dafür zuständig ist.': 'Whoever is in charge answers this.',
  'Wartet auf andere': 'Waiting for others',

  // a new device in the inbox
  'Neues Gerät': 'New device',
  'Neues Gerät: {name}': 'New device: {name}',
  'Mit deiner Anmeldung kam ein Gerät dazu. Warst du das?': 'Somebody signed in as you on this device. Was it you?',
  'Das war ich': 'That was me',
  'Das war ich nicht': 'That was not me',
  '{name} ist abgemeldet. Leg jetzt ein neues Passwort fest.': '{name} is signed out. Now set a new password.',

  // without a right
  'Du siehst hier zu': 'You are watching',
  'Das darf in diesem Team nur, {who}.': 'In this team only {who} may do this.',
  'wer Karten anlegen darf': 'whoever can create cards',
  'Frag, wer das Team verwaltet.': 'Ask whoever manages the team.',
  'Noch keine Karten': 'No cards yet',
  'Hier siehst du, woran Ace für das Team arbeitet.': 'Here you see what Ace is working on for the team.',
}
