// What each version brought, for Settings → About (components/settings/ChangelogGroup.tsx): short and for
// users; CHANGELOG.md has the full story. Newest first. Every release needs an entry here, with the version and
// date of its CHANGELOG.md heading (test/changelog.test.ts, docs/releasing.md).

/** A line in German and English. */
export type Line = [de: string, en: string]
export type Release = {
  version: string
  date: string
  /** What is new or better. */
  added?: Line[]
  /** What can be configured now, and where. */
  settings?: Line[]
  fixed?: Line[]
}

export const RELEASES: Release[] = [
  {
    version: '0.41.1', date: '2027-01-02',
    added: [
      ['Am Handy beginnt alles an derselben Kante wie der Seitentitel: Chats, Eingabefeld, Listen und Karten haben mehr Platz. Die untere Leiste ist höher.', 'On a phone everything starts at the same edge as the page title: chats, the message field, lists and cards have more room. The bottom bar is taller.'],
      ['Der Titel eines Chats hat am Handy eine eigene Zeile, Agents, Artefakte und Aktionen stehen darunter.', 'On a phone a chat\'s title has a line of its own, with agents, artifacts and actions below it.'],
    ],
    fixed: [
      ['Zwischen einer Nachricht und einer Karte im Chat fehlte am Handy manchmal der Abstand.', 'On a phone the gap between a message and a card in a chat was sometimes missing.'],
    ],
  },
  {
    version: '0.41.0', date: '2027-01-01',
    added: [
      ['Mehr Luft und größere Schrift am Handy: Chats, Karten, Einstellungen und Inbox sind leichter zu lesen. Zeilen und Knöpfe wachsen mit der Schriftgröße des Systems.', 'More room and larger type on a phone: chats, cards, settings and the inbox are easier to read. Rows and buttons grow with the system text size.'],
      ['Mehrere Tool-Aufrufe hintereinander stehen in einer Karte: wie viele, welche Tools, was läuft, was fertig ist und was fehlgeschlagen ist. Den Status liefert die neue Box-Version.', 'Several tool calls in a row are one card: how many, which tools, what runs, what is done and what failed. The status comes from the new box version.'],
      ['Einstellungen → Browser Anmeldungen öffnet den Browser der Box direkt in der App: am Handy als ganzer Bildschirm, am Mac in einem eigenen Fenster. Geht auch mit älteren Boxen, bequem mit den Fingern erst ab agentbox v0.1.0-rc.25.', 'Settings → Browser sign-ins opens the box\'s browser right in the app: full screen on a phone, in a window of its own on the Mac. Works with older boxes too; comfortable with fingers from agentbox v0.1.0-rc.25 on.'],
    ],
    fixed: [
      ['Fenster mit Eingabefeldern, etwa „Mit deinem Konto anmelden“, rutschen am Handy mit der Tastatur nach oben.', 'Sheets with fields, such as "Sign in with your account", move up with the keyboard on a phone.'],
    ],
  },
  {
    version: '0.40.0', date: '2027-01-01',
    added: [
      ['Eigene Programme: Füge auch Programme hinzu, die nicht aus npm kommen, mit der Zeile aus ihrer Anleitung. Braucht agentbox v0.1.0-rc.24.', 'Programs of your own: also add programs that are not on npm, with the line from their instructions. Needs agentbox v0.1.0-rc.24.'],
      ['Proton Pass für Agents (experimentell, zuerst ausgeschaltet): Sie füllen Logins und Einmalcodes aus deinem Tresor in den Browser ein, ohne sie zu sehen.', 'Proton Pass for agents (experimental, off at first): they fill logins and one-time codes from your vault into the browser without seeing them.'],
    ],
    settings: [
      ['Einstellungen → Skills → Programme: Anmeldebefehl, Einstellungen und Geheimnisse eines eigenen Programms festlegen und bei Bedarf sein Terminal bedienen.', 'Settings → Skills → Programs: set the sign-in command, settings and secrets of your own program, and use its terminal where needed.'],
    ],
    fixed: [
      ['Der Chat einer verbundenen Box erscheint mit allen Fragen auf einmal.', 'The chat of a connected box appears with all its questions at once.'],
    ],
  },
  {
    version: '0.39.0', date: '2026-12-31',
    settings: [
      ['Skills & MCPs → MCP-Server: Mit „Ohne Rückfrage“ nutzen die Coding Agents eine private claude.ai Verbindung, ohne vorher zu fragen. Alle anderen fragen weiter.', 'Skills & MCPs → MCP servers: with "Without asking" the coding agents use one private claude.ai connection without asking first. All others still ask.'],
    ],
  },
  {
    version: '0.38.0', date: '2026-12-31',
    added: [
      ['Tippe / im Chat: Du siehst die Skills und Befehle dieses Chats und startest sie direkt.', 'Type / in a chat to see its skills and commands and run them right there.'],
      ['Aus einem Paseo-Workspace lässt sich eine Karte in Agentbox anlegen.', 'You can create an Agentbox card from a Paseo workspace.'],
    ],
    settings: [
      ['Einstellungen → Ace: eigenes Modell für Chats und für den Hintergrund.', 'Settings → Ace: one model for chats and another for the background.'],
    ],
    fixed: [
      ['Die Datenquellen von Ace werden am Handy nicht mehr rechts abgeschnitten.', "Ace's data sources are no longer cut off on the right on a phone."],
    ],
  },
  {
    version: '0.37.0', date: '2026-12-31',
    added: [
      ['Verbinde deine Agentbox mit der von jemand anderem. Ihr stellt euch gegenseitig Fragen, die Antwort kommt in den Chat.', 'Connect your Agentbox with somebody else\'s. You ask each other questions, and the answer comes into the chat.'],
      ['Fragt eine andere Box, steht das in deiner Inbox. Ace schlägt eine Antwort vor, gesendet wird nur, was du freigibst.', 'When another box asks, your inbox tells you. Ace suggests an answer, and only what you approve is sent.'],
    ],
    settings: [
      ['Einstellungen → Verbundene Boxen: per Link verbinden, sechs Ziffern vergleichen, jederzeit wieder trennen. Das dürfen Besitzer und Admins.', 'Settings → Connected boxes: connect by link, compare six digits, disconnect at any time. Owners and admins may do this.'],
    ],
    fixed: [
      ['Nutzen mehrere Personen die Box, zeigt eine Karte ohne eigenen Titel keinen internen Hinweis mehr.', 'With several people on a box, a card without a title of its own no longer shows an internal note.'],
    ],
  },
  {
    version: '0.36.0', date: '2026-12-31',
    added: [
      ['Mehrere Personen können eine Agentbox gemeinsam nutzen. Karten, Chats und Freigaben zeigen, wer was gemacht hat.', 'Several people can share one Agentbox. Cards, chats and approvals show who did what.'],
      ['Du meldest dich jetzt mit Mail und Passwort an. QR-Code und Link gibt es weiter.', 'You now sign in with email and password. QR code and link are still there.'],
      ['Geräte, die schon verbunden sind, laufen weiter und fragen einmal, wem sie gehören.', 'Devices that are already connected keep working and ask once whose they are.'],
      ['Meldet sich ein neues Gerät mit deinem Konto an, steht das in deiner Inbox. „Das war ich nicht“ meldet es wieder ab.', 'When a new device signs in with your account, your inbox tells you. "That was not me" signs it out again.'],
      ['Diktieren ist flüssig: Mac (ab macOS 26) und iPhone erkennen deine Sprache selbst, der Text erscheint beim Sprechen.', 'Dictation is smooth: Mac (macOS 26 and newer) and iPhone recognize your speech themselves, and the text appears as you speak.'],
      ['Schneller von unterwegs: Listen und Chats kommen jetzt komprimiert, Boxen aus der Cloud nutzen ein eigenes Relay in Europa.', 'Faster on the go: lists and chats are now compressed, and boxes from the Cloud use our own relay in Europe.'],
      ['Einstellungen → Verbrauch zeigt, wie viel von deinen Abos verbraucht ist und wann es sich zurücksetzt.', 'Settings → Usage shows how much of your subscriptions is used and when it resets.'],
    ],
    settings: [
      ['Einstellungen → Mitglieder: per Link, QR-Code oder Mail einladen. Wer eingeladen ist, legt ein eigenes Passwort fest.', 'Settings → Members: invite by link, QR code or email. Whoever is invited chooses their own password.'],
      ['Einstellungen → Rollen: Besitzer, Admin, Mitglied, Beobachter oder eine eigene. Jede Person lässt sich auf einzelne Projekte beschränken.', 'Settings → Roles: owner, admin, member, viewer or your own. Each person can be limited to certain projects.'],
      ['Wer Ace oder Agents Aufgaben geben darf, kann über sie fast alles auf der Box erreichen. Zum reinen Zuschauen gibt es „Beobachter“.', 'Whoever may give tasks to Ace or agents can reach almost everything on the box through them. "Viewer" is for watching only.'],
      ['Einstellungen → Allgemein: Die Schriftgröße im Chat stellst du für jedes Gerät einzeln ein, in sieben Stufen. Sie ist jetzt etwas größer.', 'Settings → General: set the text size in chats for each device, in seven steps. It is a little larger now.'],
      ['Einstellungen → Benachrichtigungen: von allen Karten hören oder nur von deinen.', 'Settings → Notifications: hear about all cards or only yours.'],
      ['Selbst gehostet: Unter Einstellungen → Anmeldung von unterwegs trägst du eine eigene Domain oder ein eigenes Relay ein. Voreingestellt bleibt das öffentliche Relay.', 'Self-hosted: enter your own domain or relay under Settings → Signing in from anywhere. The public relay stays the default.'],
      ['Einstellungen → Paseo: die Paseo App auf dem Handy koppeln, anfangs aus. Solange es an ist, kann jeder Agent den Kopplungscode ausgeben, und ein gekoppeltes Handy steuert alle Agents, Terminals und Dateien.', 'Settings → Paseo: pair the Paseo app on your phone, off at first. While it is on, any agent can reveal the pairing code, and a paired phone controls all agents, terminals and files.'],
    ],
    fixed: [
      ['iPhone: Fotos und Dateien lassen sich wieder anhängen, eine Kachel zeigt, dass sie noch laden.', 'iPhone: photos and files can be attached again, and a tile shows while they load.'],
      ['Mac App: Im Dateidialog gewählte Dateien werden zuverlässig angehängt.', 'Mac app: files chosen in the file dialog are attached reliably.'],
      ['Zur Auswahl stehen nur noch Modelle von Accounts, die du verbunden hast.', 'Only models of accounts you connected can be picked.'],
      ['Kann Ace eine Nachricht nicht bearbeiten, steht der Grund jetzt im Chat.', 'When Ace cannot work on a message, the chat now says why.'],
      ['Eine neue Karte landet nicht mehr im alten Chat mit demselben Titel.', 'A new card no longer ends up in an older chat with the same title.'],
    ],
  },
  {
    version: '0.35.0', date: '2026-12-29',
    added: [
      ['Aktualisierst du die App, aktualisiert sich deine Agentbox gleich mit und zeigt dir den Fortschritt.', 'When you update the app, your Agentbox updates along with it and shows its progress.'],
      ['Arbeiten Ace oder deine Agents gerade, wartet das Update, bis sie fertig sind.', 'While Ace or your agents are working, the update waits until they are done.'],
    ],
  },
  {
    version: '0.34.0', date: '2026-12-29',
    added: [
      ['Mehrere Repositories lassen sich zu einem Projekt zusammenfassen, auch später.', 'Several repositories can share one project, also later on.'],
      ['Bei der Einrichtung stellt Ace dir für jedes Repository die passenden Fähigkeiten vor. Langes läuft im Hintergrund weiter.', 'During the setup Ace shows you the fitting skills for each repository. Long steps go on in the background.'],
      ['Ace wählt das passende Projekt selbst und sagt dir, welches.', 'Ace picks the fitting project himself and tells you which one.'],
      ['„Apps verbinden“ beginnt mit Vorschlägen, die zu deiner Arbeit passen.', '"Connect apps" starts with suggestions that fit your work.'],
      ['Figma lässt sich für deine Coding Agents verbinden.', 'Figma can be connected for your coding agents.'],
    ],
    settings: [
      ['Einstellungen → Projekte & Labels: Projekte zusammenlegen und wieder trennen.', 'Settings → Projects & labels: join projects and separate them again.'],
      ['Einstellungen → Fähigkeiten: Programme wie Infisical, Vercel oder Supabase installieren und dich ohne Terminal anmelden.', 'Settings → Skills: install programs such as Infisical, Vercel or Supabase and sign in without a terminal.'],
      ['Ace hat überall dasselbe Modell, egal wo du es änderst.', 'Ace uses the same model everywhere, wherever you change it.'],
    ],
    fixed: [
      ['iPhone: Im neuen Chat bleibt das Eingabefeld über der Tastatur sichtbar.', 'iPhone: the message field of a new chat stays visible above the keyboard.'],
      ['Beim Öffnen der Einstellungen steht „Verbindet …“ statt „Nicht verbunden“.', 'Opening the settings says "Connecting …" instead of "Not connected".'],
      ['Eine neue Agentbox meldet keine Apps mehr als nicht synchron.', 'A new Agentbox no longer reports apps as out of sync.'],
    ],
  },
  {
    version: '0.33.0', date: '2026-12-27',
    added: [
      ['Apps und Fähigkeiten findest du mit einer Suche und verbindest sie mit einer Anmeldung.', 'Find apps and skills in one search, and connect them with a sign in.'],
      ['Gmail, Kalender und Drive lassen sich zusammen verbinden, wenn deine Agentbox es anbietet. Bevor sich dort etwas ändert, fragt dich die App.', 'Gmail, Calendar and Drive connect together if your Agentbox offers it. Before anything changes there, the app asks you.'],
      ['Ace schlägt dir in den ersten zwei Wochen Apps und Fähigkeiten vor, die Arbeit sparen.', 'In the first two weeks Ace suggests apps and skills that save you work.'],
      ['Die Tour zeigt auch Projekte, Karten und Einstellungen und endet in deinem ersten Task.', 'The tour also shows projects, cards and settings, and ends in your first task.'],
      ['Im neuen Chat stehen Projekt und Assistent oben und lassen sich ändern.', 'A new chat shows its project and assistant at the top, and you can change them.'],
      ['Android: Beim Aktualisieren der App siehst du den Fortschritt und installierst mit einem Tipp.', 'Android: updating the app shows its progress, and one tap installs it.'],
    ],
    settings: [
      ['Für jedes Repository legst du fest, welche Fähigkeiten deine Coding Agents dort haben.', 'Choose the skills of your coding agents for each repository.'],
      ['Einstellungen → Ace: Regeln mit ausführlicher Anweisung, Ruhezeiten und Vorschläge.', 'Settings → Ace: rules with a longer instruction, quiet hours and suggestions.'],
      ['Du siehst die privaten Verbindungen deines claude.ai Kontos und kannst sie für Coding Agents abschalten.', 'See the private connections of your claude.ai account and switch them off for coding agents.'],
    ],
    fixed: [
      ['Der Verbrauch rechnet mit aktuellen Listenpreisen und nennt Quelle und Datum.', 'Usage works with current list prices and names their source and date.'],
      ['Nach dem Neuladen bleibst du in den Einstellungen an derselben Stelle.', 'After a reload you stay at the same place in the settings.'],
    ],
  },
  {
    version: '0.32.0', date: '2026-12-27',
    added: [
      ['Neue Modelle wie Claude Opus 5.6 stehen in jeder Modellliste, mit Namen. Ältere sind eingeklappt.', 'New models such as Claude Opus 5.6 are in every model list, with their names. Older ones are folded away.'],
      ['Auf deiner Agentbox sind die Coding Agents von Anfang an eingeschaltet.', 'On your Agentbox the coding agents are switched on from the start.'],
    ],
    fixed: [
      ['Neue Projekte erscheinen sofort, ohne Neuladen.', 'New projects show up at once, without a reload.'],
      ['Im Projektmenü ist jeder Name lesbar, der Ordner steht klein darunter.', 'Every name in the project menu is readable, with the folder in small type below it.'],
      ['Ace ist nach der Einrichtung eingeschaltet, wenn du seine Selbstständigkeit bestätigst.', 'Ace is switched on after the setup once you confirm how independently he works.'],
    ],
  },
  {
    version: '0.31.0', date: '2026-12-26',
    added: [
      ['Ace richtet deine Agentbox mit dir im Chat ein. Jeder Schritt kann warten.', 'Ace sets up your Agentbox with you in a chat. Every step can wait.'],
      ['Offene Schritte liegen als Karten in „Neu“, jede mit eigener Seite.', 'Open steps are cards in New, each with its own page.'],
      ['Während du auf Ace wartest, siehst du seine Sphäre aus der Einführung.', 'While you wait for Ace, you see his sphere from the introduction.'],
    ],
    settings: [
      ['Die Einstellungen sind in Gruppen geordnet und beginnen mit einer Übersicht.', 'The settings are sorted into groups and start with an overview.'],
      ['Einstellungen → Accounts: zwischen mehreren Agentboxen wechseln.', 'Settings → Accounts: switch between several Agentboxes.'],
      ['KI, Code, Apps, Fähigkeiten, Browser, Regeln, Daten und Geräte deiner Box stellst du jetzt direkt hier ein.', 'AI, code, apps, skills, browser, rules, data and devices of your box are now set right here.'],
    ],
    fixed: [
      ['Texte und Links sind hell und dunkel besser lesbar.', 'Text and links are easier to read in light and dark.'],
      ['Beim Abmelden bleibt nichts von deiner Box im Browser zurück.', 'Signing out leaves nothing of your box in the browser.'],
    ],
  },
  {
    version: '0.30.0', date: '2026-12-25',
    added: [
      ['Auf dem iPad: Die Breite des Chats neben dem Board lässt sich mit dem Finger ziehen.', 'On an iPad: drag the edge of the chat next to the board to change its width.'],
    ],
    fixed: [
      ['iPad: Skills, MCP-Server und Artefakte lassen sich wieder scrollen, ihre Karten sind so hoch wie ihr Inhalt.', 'iPad: skills, MCP servers and artifacts scroll again, and their cards are as high as their content.'],
      ['iPad: Die Fenster zum Hinzufügen von Skills und MCP-Servern zeigen ihren Inhalt, Menüs öffnen sich auch im Hochformat.', 'iPad: the windows for adding skills and MCP servers show their content, and menus open upright too.'],
      ['iPad: Der Titel eines Chats neben dem Board ist wieder lesbar, Kopfzeile, Filter und Einstellungen passen zur Bildschirmgröße.', 'iPad: the title of a chat next to the board is readable again; header, filters and settings fit the screen.'],
    ],
  },
  {
    version: '0.29.0', date: '2026-12-25',
    added: [
      ['„Heute“: Ein Tipp auf eine Automation öffnet ihre Einstellungen.', 'Today: a tap on an automation opens its settings.'],
    ],
    settings: [
      ['Einstellungen → Gedächtnis: was sich dein Assistent über dich gemerkt hat. Lesen, ausbessern, ergänzen, löschen.', 'Settings → Memory: what your assistant remembers about you. Read, correct, add, delete.'],
    ],
    fixed: [
      ['Schlägt das Senden fehl, steht der Chat nicht mehr auf „läuft“.', 'When a message cannot be sent, the chat no longer stays on "running".'],
      ['Im Team steht jetzt auch bei Antworten auf Aces Meldungen, wer schreibt.', 'In a team, replies to posts of Ace now say who wrote them, too.'],
      ['„Jetzt ausführen“ sagt Bescheid, wenn eine Automation nicht startet.', '"Run now" tells you when an automation does not start.'],
    ],
  },
  {
    version: '0.28.0', date: '2026-12-25',
    settings: [
      ['Einstellungen → Automationen: alles, was Ace zu festen Zeiten erledigt. Anhalten, sofort starten, löschen, neue anlegen.', 'Settings → Automations: everything Ace does at set times. Pause, run now, delete, add new ones.'],
      ['Einstellungen → Über: Deine Box installiert neue Versionen auf Wunsch nachts von selbst.', 'Settings → About: your box can install new versions by itself at night.'],
    ],
    fixed: [
      ['Screenreader nennen jetzt jeden Knopf, jedes Feld und jeden Schalter beim Namen und sagen, ob er an ist.', 'Screen readers now name every button, field and switch, and say whether it is on.'],
    ],
  },
  {
    version: '0.27.0', date: '2026-12-25',
    added: [
      ['Teilt ihr euch eine Box im Team, weiß Ace, wer schreibt, und der Chat zeigt den Namen.', 'When a team shares a box, Ace knows who is writing and the chat shows the name.'],
      ['Die App startet im Browser schneller.', 'The app starts faster in the browser.'],
    ],
  },
  {
    version: '0.26.0', date: '2026-12-25',
    added: [
      ['Einstellungen → Verbrauch zeigt auch, was dein Assistent diesen Monat gekostet hat.', 'Settings → Usage also shows what your assistant cost this month.'],
      ['Ein leeres Board erklärt jetzt, wofür es da ist, und startet den ersten Chat.', 'An empty board now explains what it is for and starts the first chat.'],
    ],
    settings: [
      ['Einstellungen → Verbrauch: Ab einem Betrag deiner Wahl bekommst du eine Nachricht. Gestoppt wird nichts.', 'Settings → Usage: get a message once an amount you choose is reached. Nothing is stopped.'],
    ],
    fixed: [
      ['Ohne verbundene KI sagt Agentbox jetzt, warum Ace nicht antwortet, und führt zur Einrichtung.', 'Without a connected AI, Agentbox now says why Ace does not answer and leads to the setup.'],
      ['Einstellungen laden jetzt auch, wenn du sie über einen Link oder nach einem Neuladen öffnest.', 'Settings now also load when you open them by a link or after a reload.'],
    ],
  },
  {
    version: '0.25.0', date: '2026-12-25',
    added: [
      ['Einstellungen → Verbrauch: was dein Assistent in den letzten 7 oder 30 Tagen gekostet hat und wofür.', 'Settings → Usage: what your assistant cost in the last 7 or 30 days and what for.'],
      ['Ein neuer Chat bietet Ideen zum Starten an, passend zu deiner Arbeit. Ein Tipp füllt die Nachricht aus.', 'A new chat offers ideas to start with that fit your work. A tap fills in the message.'],
    ],
    fixed: [
      ['Einstellungen → Über zeigt im Browser und in der Mac App jetzt die richtige Version.', 'Settings → About now shows the right version in the browser and the Mac app.'],
    ],
  },
  {
    version: '0.24.0', date: '2026-12-25',
    added: [
      ['Chats sagen in einfachen Worten, was passiert ist, zum Beispiel „Befehl ausführen“ statt eines technischen Namens.', 'Chats say in plain words what happened, for example “Run a command” instead of a technical name.'],
      ['Jede Karte nennt verständlich, woher ein Chat kommt: Board, Terminal oder Automation.', 'Every card says clearly where a chat came from: Board, Terminal or Automation.'],
      ['Einstellungen → Über → Was ist neu: was jede Version gebracht hat.', 'Settings → About → What’s new: what each version brought.'],
    ],
    fixed: [
      ['Befehl, Datei oder Suchtext eines Schritts bleiben auch nach dem Neuladen sichtbar.', 'The command, file or search text of a step stays visible after a reload.'],
      ['Nach einem Update zeigt keine Karte mehr einen Prozess als laufend, der schon beendet ist, und die Inbox bleibt frei von technischen Hinweisen.', 'After an update no card shows a process as running that has already ended, and the inbox stays free of technical notes.'],
      ['„Alle archivieren“ passt jetzt auch in schmale Spalten.', '“Archive all” now fits into narrow columns.'],
    ],
  },
  {
    version: '0.23.0', date: '2026-12-25',
    added: [
      ['Der Assistent heißt jetzt überall Ace.', 'The assistant is now called Ace everywhere.'],
      ['Die Apps aus Google Play, TestFlight und App Store sagen Bescheid, wenn es ein Update gibt.', 'The apps from Google Play, TestFlight and the App Store tell you when there is an update.'],
    ],
    fixed: [
      ['Ein Chat, den du während eines Neustarts von Ace beginnst, wartet jetzt, statt fehlzuschlagen.', 'A chat you start while Ace restarts now waits instead of failing.'],
    ],
  },
  {
    version: '0.22.0', date: '2026-12-24',
    added: [
      ['Geräte direkt in der App verwalten: per QR Code oder Link koppeln, umbenennen und entfernen.', 'Manage devices in the app: pair with a QR code or link, rename and remove them.'],
      ['Jedes gekoppelte Gerät kann neue Geräte koppeln, die anderen werden darüber benachrichtigt.', 'Every paired device can pair new ones, and the other devices are notified.'],
      ['Genutzte Geräte behalten ihren Zugang, unbenutzte verlieren ihn nach 90 Tagen.', 'Devices in use keep their access, unused ones lose it after 90 days.'],
    ],
    settings: [
      ['Einstellungen → Geräte: alle gekoppelten Geräte, wie sie verbunden sind und wie lange ihr Zugang gilt.', 'Settings → Devices: all paired devices, how they are connected and how long their access lasts.'],
    ],
  },
  {
    version: '0.21.0', date: '2026-12-24',
    added: [
      ['Mails: Jeder Thread hat seinen eigenen Chat mit Ace, der auch den Entwurf ändern kann.', 'Mails: each thread has its own chat with Ace, who can also change the draft.'],
      ['Ace archiviert erledigte Chats im Chat Tab selbst.', 'Ace archives finished chats in the Chat tab himself.'],
    ],
    settings: [
      ['Einstellungen → Allgemein → Details öffnen: seitlich, als Pop-over oder im Vollbild (breite Bildschirme).', 'Settings → General → Open details: at the side, as a pop-over or full screen (wide screens).'],
      ['Einstellungen → Ace → Datenquellen: ob Ace eine Quelle ohne Rückfrage lesen darf.', 'Settings → Ace → Data sources: whether Ace may read a source without asking.'],
      ['Einstellungen → Über → Nutzungsdaten teilen: freiwillig, nur in den Store Apps.', 'Settings → About → Share usage data: optional, only in the store apps.'],
    ],
    fixed: [
      ['Am Handy geht ein früher Tipp auf eine Board Spalte nicht mehr verloren.', 'On phones an early tap on a board column is no longer lost.'],
    ],
  },
  {
    version: '0.20.0', date: '2026-12-23',
    added: [
      ['Neues App Symbol: die Agentbox Box.', 'New app icon: the Agentbox box.'],
      ['Die Desktop App aktualisiert sich selbst.', 'The desktop app updates itself.'],
      ['Beiträge von Ace per Wischen bewerten: rechts 👍, links 👎.', 'Swipe to rate Ace’s posts: right is 👍, left is 👎.'],
      ['Skripte können dir über Ace eine Frage stellen.', 'Scripts can ask you a question through Ace.'],
    ],
    settings: [
      ['Einstellungen → Über → Updates: in der Desktop App von Hand nach Updates suchen.', 'Settings → About → Updates: check for updates by hand in the desktop app.'],
    ],
    fixed: [
      ['Der Umschalter Verlauf / Heute in der Inbox am Handy hat wieder seine volle Höhe.', 'The History / Today switch in the phone inbox has its full height again.'],
      ['Das Board am Handy behält seine Spalte, wenn die App in einem anderen Tab startet.', 'The phone board keeps its column when the app opens on another tab.'],
    ],
  },
  {
    version: '0.19.1', date: '2026-12-22',
    added: [
      ['Die App heißt jetzt Agentbox. Kopplung und Einstellungen bleiben erhalten.', 'The app is now called Agentbox. Pairing and settings stay.'],
    ],
  },
  {
    version: '0.19.0', date: '2026-12-22',
    added: [
      ['Neuer Tab Artefakte: alle Dateien aus deinen Chats, mit Suche, Vorschau und Sprung in den Chat.', 'New Artifacts tab: all files from your chats, with search, preview and a jump to the chat.'],
      ['Agents als Baum unter Ace, mit Nachfolgern und Hintergrundaufgaben.', 'Agents as a tree under Ace, with successors and background tasks.'],
      ['Beiträge von Ace archivieren sich, sobald du geantwortet hast.', 'Ace’s posts archive themselves once you have answered.'],
      ['Ace kann andere Profile um fehlende Informationen bitten, nur lesend.', 'Ace can ask other profiles for missing facts, read-only.'],
      ['Support Chat direkt mit dem Entwickler.', 'Support chat directly with the developer.'],
    ],
    settings: [
      ['Einstellungen → Ace → Projekt: in welchem Projekt Ace Karten und Chats anlegt.', 'Settings → Ace → Project: where Ace creates cards and chats.'],
      ['Einstellungen → Ace: Grenzen für Fragen an andere Profile.', 'Settings → Ace: limits for asking other profiles.'],
      ['Einstellungen → Über → Support: Fragen, Fehler und Wünsche schicken.', 'Settings → About → Support: send questions, bugs and wishes.'],
    ],
  },
  {
    version: '0.18.0', date: '2026-12-22',
    added: [
      ['Die Desktop App ist von Apple beglaubigt und öffnet mit einem Doppelklick.', 'The desktop app is notarized by Apple and opens with a double click.'],
    ],
    settings: [
      ['Einstellungen → Agents: Standardmodell je Profil, Profile anlegen, umbenennen und löschen, SOUL bearbeiten.', 'Settings → Agents: default model per profile, create, rename and delete profiles, edit their SOUL.'],
      ['Einstellungen → Paseo (mit eingeschaltetem Plugin): Anbieter, Standardmodelle und eigene Modelle.', 'Settings → Paseo (with the plugin on): providers, default models and custom models.'],
    ],
    fixed: [
      ['Einstellungen → Ace zeigt das tatsächlich gewählte Modell statt „Standard“.', 'Settings → Ace shows the model actually chosen instead of “Default”.'],
    ],
  },
  {
    version: '0.17.4', date: '2026-12-21',
    added: [
      ['Ace verschiebt fertige Karten nach Done, auch wenn noch ein optionaler Schritt offen ist, und fragt nach diesem.', 'Ace moves finished cards to Done even when an optional step is left, and asks about that step.'],
    ],
  },
  {
    version: '0.17.3', date: '2026-12-21',
    settings: [
      ['Einstellungen → Über → Box updaten: Version der Box sehen und sie mit einem Klick aktualisieren.', 'Settings → About → Update box: see the box’s version and update it with one click.'],
    ],
    fixed: [
      ['Live Diktat am Mac funktioniert auch, wenn Siri und Diktat ausgeschaltet sind.', 'Live dictation on the Mac also works with Siri and Dictation switched off.'],
    ],
  },
  {
    version: '0.17.2', date: '2026-12-21',
    fixed: [
      ['Ace pausiert nach seiner Umbenennung nicht mehr.', 'Ace no longer pauses after his rename.'],
    ],
  },
  {
    version: '0.17.1', date: '2026-12-20',
    added: [
      ['Ein Hinweis zeigt, wenn das Backend älter ist als die App, samt Befehl zum Aktualisieren.', 'A hint shows when the backend is older than the app, with the command to update it.'],
    ],
    fixed: [
      ['Ältere Beiträge und Gespräche tragen den aktuellen Namen des Bots.', 'Older posts and conversations carry the bot’s current name.'],
    ],
  },
  {
    version: '0.17.0', date: '2026-12-20',
    added: [
      ['Mat heißt jetzt Ace. Sein Gedächtnis und seine Regeln ziehen mit um.', 'Mat is now called Ace. His memory and rules move along.'],
      ['Heute in der Inbox: was gerade läuft, was auf dich wartet und die Routinen des Tages.', 'Today in the inbox: what is running, what waits for you and the day’s routines.'],
      ['Schreiben, während Ace arbeitet: Die Nachricht fließt in den laufenden Schritt ein.', 'Write while Ace works: the message joins the running turn.'],
      ['Beiträge von Ace mit 👍 und 👎 bewerten, er lernt daraus.', 'Rate Ace’s posts with 👍 and 👎, he learns from it.'],
      ['Ace nutzt die Anmeldungen deiner freigegebenen MCP Server mit.', 'Ace uses your sign-ins for the MCP servers you granted.'],
      ['Backends aus einem Git Checkout melden neue Versionen in der Inbox.', 'Backends running from a git checkout announce new versions in the inbox.'],
    ],
    settings: [
      ['Paseo Plugin: Agents mit bestimmten Labels stumm schalten.', 'Paseo plugin: mute agents with certain labels.'],
    ],
  },
  {
    version: '0.16.2', date: '2026-12-20',
    added: [
      ['Nach der Einführung erklärt eine kurze Tour die Tabs.', 'After the introduction a short tour explains the tabs.'],
      ['Live Diktat funktioniert auch ohne die Spracherkennung des Geräts, dann schreibt Agentbox mit.', 'Live dictation also works without the device’s speech recognition: Agentbox transcribes instead.'],
    ],
    settings: [
      ['Einstellungen → Über → Einführung: Einführung und Tour noch einmal ansehen.', 'Settings → About → Introduction: see the introduction and the tour again.'],
    ],
  },
  {
    version: '0.16.1', date: '2026-12-20',
    fixed: [
      ['Keine leeren Karten „Neue Session“ mehr auf dem Board.', 'No more empty “New session” cards on the board.'],
    ],
  },
  {
    version: '0.16.0', date: '2026-12-20',
    added: [
      ['Live Diktat: Das Mikrofon schreibt mit, während du sprichst. Danach bearbeiten und senden.', 'Live dictation: the microphone writes while you speak. Then edit and send.'],
    ],
  },
  {
    version: '0.15.0', date: '2026-12-19',
    added: [
      ['Neue Einführung in sechs animierten Schritten.', 'New introduction in six animated steps.'],
      ['Wie selbstständig Ace arbeiten darf, wählst du gleich in der Einführung.', 'Choose how independently Ace may work right in the introduction.'],
    ],
  },
  {
    version: '0.14.1', date: '2026-12-19',
    added: [
      ['Mehr Leben in der Einführung: Jeder Schritt hat eine animierte Szene.', 'A livelier introduction: every step has an animated scene.'],
    ],
  },
  {
    version: '0.14.0', date: '2026-12-19',
    added: [
      ['Einführung beim ersten Start, auf Handy, im Web und am Desktop.', 'Introduction on the first start, on the phone, the web and the desktop.'],
    ],
  },
  {
    version: '0.13.0', date: '2026-12-19',
    added: [
      ['Projekte: Jedes hat sein eigenes Board und seinen eigenen Ordner.', 'Projects: each has its own board and its own folder.'],
      ['Labels mit Farbe für Karten, das Board lässt sich danach filtern.', 'Coloured labels for cards, and the board can be filtered by them.'],
      ['Ein Label kann eine Karte an einen anderen Bot übergeben.', 'A label can hand a card to another bot.'],
    ],
    settings: [
      ['Einstellungen → Projekte & Labels: Projekte und Labels anlegen, umbenennen und Bots zuordnen.', 'Settings → Projects & labels: create and rename projects and labels and assign bots.'],
    ],
  },
  {
    version: '0.12.1', date: '2026-12-18',
    added: [
      ['Fragen des Bots kommen immer durch, nur Vorschläge zählen zum Tagesbudget.', 'The bot’s questions always get through, only proposals count against the daily budget.'],
      ['Der Bot gibt deine Anweisungen wörtlich an Agents weiter.', 'The bot passes your instructions to agents word for word.'],
      ['Auf dein Wort verwaltet der Bot auch Einstellungen, Plugins und Skills, alles mit Rückgängig.', 'On your word the bot also manages settings, plugins and skills, all with undo.'],
    ],
    settings: [
      ['Einstellungen des Bots: gelernte Regeln mit Herkunft ansehen und einzeln entfernen, zurückgehaltene Vorschläge jetzt zeigen.', 'The bot’s settings: see where learned rules come from and remove them one by one, show held-back proposals now.'],
    ],
  },
  {
    version: '0.12.0', date: '2026-12-18',
    added: [
      ['Der Bot meldet sich nur noch, wenn du entscheiden musst, mit bis zu drei passenden Knöpfen.', 'The bot only posts when you have to decide, with up to three fitting buttons.'],
      ['Er kann lokale Probleme in Agentbox beheben, etwa Cron Jobs oder Plugins, mit Protokoll und Rückgängig.', 'He can fix local Agentbox problems such as cron jobs or plugins, logged and with undo.'],
      ['Beiträge, die sich erledigt haben, ziehen sich selbst zurück.', 'Posts that are no longer needed withdraw themselves.'],
    ],
    settings: [
      ['Datenquellen des Bots: einzelne Werkzeuge erlauben oder ausschließen, oder „Empfohlen“ in einem Schritt.', 'The bot’s data sources: allow or exclude single tools, or “Recommended” in one step.'],
      ['Eingebaute Grundregeln und deine eigenen Regeln sind getrennt zu sehen.', 'Built-in ground rules and your own rules are shown separately.'],
    ],
  },
  {
    version: '0.11.2', date: '2026-12-18',
    added: [
      ['Lehnt Agentbox die Läufe des Bots ab, nennt er den Grund und pausiert.', 'When Agentbox refuses the bot’s runs, he names the reason and pauses.'],
      ['Jede Datenquelle zeigt ihre Werkzeuge, auch wenn sie aus ist.', 'Every data source shows its tools, even while it is off.'],
    ],
    fixed: [
      ['Der Bot läuft jetzt zuverlässig, vorher schlug jeder Lauf fehl.', 'The bot now runs reliably, before that every run failed.'],
    ],
  },
  {
    version: '0.11.1', date: '2026-12-18',
    added: [
      ['Der Bot hat sein eigenes Gedächtnis und eigene Skills, getrennt von deinen.', 'The bot has his own memory and skills, separate from yours.'],
    ],
    settings: [
      ['Einstellungen des Bots → Datenquellen: welche MCP Server er lesen darf. Anfangs alle aus.', 'The bot’s settings → Data sources: which MCP servers he may read. All off at first.'],
      ['Das Modell des Bots gilt jetzt in seinem eigenen Profil.', 'The bot’s model now applies in his own profile.'],
    ],
  },
  {
    version: '0.11.0', date: '2026-12-17',
    added: [
      ['Der System Bot (damals Mat, heute Ace): beobachtet Board, Chats und Inbox, handelt mit Rückgängig oder fragt nach.', 'The system bot (then Mat, now Ace): watches board, chats and inbox, acts with undo or asks.'],
      ['Antworte auf seine Beiträge, um mit ihm zu sprechen. Er lernt aus deinem Feedback.', 'Reply to his posts to talk to him. He learns from your feedback.'],
      ['Tabs wechseln drei bis vier Mal schneller.', 'Switching tabs is three to four times faster.'],
      ['Am Handy sammelt ein Tab alle Plugins.', 'On phones one tab holds all plugins.'],
    ],
    settings: [
      ['Einstellungen des Bots: ein oder aus, Selbstständigkeit, Tagesbudget und Ruhezeiten. Anfangs aus.', 'The bot’s settings: on or off, autonomy, daily budget and quiet hours. Off at first.'],
      ['Einstellungen → Plugins → Paseo: Paseo ist jetzt ein Plugin und muss einmal eingeschaltet werden.', 'Settings → Plugins → Paseo: Paseo is now a plugin and has to be switched on once.'],
    ],
  },
  {
    version: '0.10.0', date: '2026-12-16',
    added: [
      ['Jeder Chat kann das Board bedienen: Karten suchen, anlegen, starten, verschieben und archivieren.', 'Every chat can use the board: search, create, start, move and archive cards.'],
    ],
    fixed: [
      ['Android: Das Eingabefeld bleibt immer direkt über der Tastatur.', 'Android: the message field always stays right above the keyboard.'],
    ],
  },
  {
    version: '0.9.3', date: '2026-12-15',
    added: [
      ['Plane Plugin: deine Work Items als Board, mit Kommentaren und „Mit Ace bearbeiten“.', 'Plane plugin: your work items as a board, with comments and “Work on it with Ace”.'],
    ],
    settings: [
      ['Einstellungen → Plugins → Plane: Adresse, Workspace und Token, dazu Filter nach Projekten und Zuständigen.', 'Settings → Plugins → Plane: address, workspace and token, plus filters by project and assignee.'],
    ],
    fixed: [
      ['Text in den Feldern eines Plugins geht nicht mehr verloren, wenn eine andere Aktion fertig wird.', 'Text in a plugin’s fields is no longer lost when another action finishes.'],
    ],
  },
  {
    version: '0.9.2', date: '2026-12-14',
    added: [
      ['Karten auf dem Board archivieren, einzeln oder alle erledigten auf einmal.', 'Archive cards on the board, one by one or all finished ones at once.'],
      ['Der Filter Archiviert zeigt sie wieder, neue Aktivität holt sie zurück.', 'The Archived filter shows them again, and new activity brings them back.'],
    ],
  },
  {
    version: '0.9.1', date: '2026-12-14',
    added: [
      ['Nachrichten im Chat Tab zurückstellen, bis zu einer Zeit deiner Wahl.', 'Snooze messages in the Chat tab until a time you choose.'],
    ],
  },
  {
    version: '0.9.0', date: '2026-12-14',
    added: [
      ['Die App bekommt den Namen Agentbox UI. Gekoppelte Geräte bleiben gekoppelt.', 'The app gets the name Agentbox UI. Paired devices stay paired.'],
    ],
  },
  {
    version: '0.8.0', date: '2026-12-14',
    added: [
      ['Karten auf dem Board zurückstellen, wie Mails in Gmail.', 'Snooze cards on the board, like mails in Gmail.'],
      ['Einträge im Chat Tab archivieren.', 'Archive entries in the Chat tab.'],
      ['Dateien jeder Art anhängen, bis 25 MB je Datei.', 'Attach files of any type, up to 25 MB each.'],
    ],
  },
  {
    version: '0.7.0', date: '2026-12-11',
    added: [
      ['Mails: vorgeschlagene Aktionen als Liste zum Abhaken, mit Feedback und einem Chat je Thread.', 'Mails: proposed actions as a checklist, with feedback and one chat per thread.'],
    ],
  },
  {
    version: '0.6.0', date: '2026-12-11',
    added: [
      ['Mails verbindet sich nur noch direkt mit Google, ohne zusätzliche Erweiterung.', 'Mails now connects only directly to Google, without an extra extension.'],
      ['Das Postfach bleibt aktuell, auch wenn der Assistent gerade nicht erreichbar ist.', 'The mailbox stays up to date even while the assistant is away.'],
    ],
  },
  {
    version: '0.5.0', date: '2026-12-11',
    added: [
      ['Mails mit eigener Gmail Verbindung: Änderungen im Postfach erscheinen innerhalb einer Minute.', 'Mails with its own Gmail connection: changes in the mailbox show within a minute.'],
    ],
    settings: [
      ['Einstellungen → Plugins → Mails: Google Konto verbinden und trennen.', 'Settings → Plugins → Mails: connect and disconnect a Google account.'],
    ],
  },
  {
    version: '0.4.0', date: '2026-12-04',
    added: [
      ['Eine App für Handy, Web und Desktop, neu dabei die Desktop App für macOS.', 'One app for phone, web and desktop, including the new desktop app for macOS.'],
      ['Chat Tab für schnelle Fragen ohne Karte.', 'Chat tab for quick questions without a card.'],
      ['Modell je Chat wählen.', 'Pick a model per chat.'],
      ['Skills & MCPs: Skills und MCP Server des Assistenten und der Agents an einem Ort.', 'Skills & MCPs: the skills and MCP servers of the assistant and the agents in one place.'],
      ['Plugins mit eigenen Tabs, als erstes Mails.', 'Plugins with their own tabs, Mails being the first.'],
      ['Cron Läufe, Webhooks und Nachrichten von Skripten in der Inbox.', 'Cron runs, webhooks and script messages in the inbox.'],
      ['Ist ein Nutzungslimit erreicht, geht die Arbeit danach von selbst weiter.', 'When a usage limit is reached, the work goes on by itself afterwards.'],
      ['Ein Knopf fasst einen Chat mit allen offenen Aufgaben zusammen.', 'A button summarizes a chat with all its open tasks.'],
    ],
    settings: [
      ['Einstellungen neu aufgebaut, mit eigenen Bereichen.', 'Settings rebuilt, with sections of their own.'],
      ['Einstellungen → Plugins: Plugins aus einer ZIP Datei oder von einer Adresse installieren.', 'Settings → Plugins: install plugins from a ZIP file or an address.'],
      ['Einstellungen → Benachrichtigungen: je Gerät wählen, was sich meldet.', 'Settings → Notifications: choose per device what notifies you.'],
    ],
  },
  {
    version: '0.3.1', date: '2026-11-23',
    fixed: [
      ['Videos in Antworten lassen sich abspielen.', 'Videos in replies can be played.'],
    ],
  },
  {
    version: '0.3.0', date: '2026-11-19',
    added: [
      ['Demo Modus: die App ohne Backend ausprobieren.', 'Demo mode: try the app without a backend.'],
    ],
    fixed: [
      ['Lange Wörter und Adressen sprengen den Dialog für neue Chats nicht mehr.', 'Long words and addresses no longer break the new chat dialog.'],
    ],
  },
  {
    version: '0.2.0', date: '2026-11-19',
    added: [
      ['Am Handy zwischen den Spalten des Boards wischen.', 'Swipe between the board’s columns on the phone.'],
      ['Board, Inbox und Chats sind auch offline lesbar.', 'Board, inbox and chats can be read offline.'],
    ],
  },
  {
    version: '0.1.0', date: '2026-11-18',
    added: [
      ['Die erste Version: native App mit verschlüsselter Direktverbindung zum Backend.', 'The first version: a native app with an encrypted direct connection to the backend.'],
      ['Inbox über alle Chats, Push im Browser und Volltextsuche.', 'Inbox across all chats, push in the browser and full-text search.'],
    ],
  },
]
