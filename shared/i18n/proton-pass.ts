// English texts of the Proton Pass plugin (ADR 0058): its manifest's settings, its Settings section and the plain
// words in Settings → Plugins (German source strings are the keys, see ../i18n-en.ts).

export const PROTON_PASS: Record<string, string> = {
  "Zugriffstoken": "Access token",
  "Aus Proton Pass im Web: Einstellungen → Zugriffstokens → Neues Token. Das Token allein oder die ganze Zeile PROTON_PASS_PERSONAL_ACCESS_TOKEN=… einfügen. Am besten ein Token nur für einen eigenen Tresor für Agents.": "From Proton Pass on the web: Settings → Access tokens → New token. Paste the token alone or the whole line PROTON_PASS_PERSONAL_ACCESS_TOKEN=…. Best a token for a vault of its own for agents.",
  "Agents dürfen speichern und ändern": "Agents may save and change",
  "Neue Logins anlegen und Logins ändern (auch Passwörter). Ob Proton Pass das alte Passwort im Verlauf des Eintrags behält, wenn ein Zugriffstoken es ändert, ist noch nicht geprüft. Löschen können Agents nie. Braucht im Tresor die Rolle Bearbeiten.": "Create new logins and change logins (passwords too). Whether Proton Pass keeps the old password in the item's history when an access token changes it is not verified yet. Agents can never delete. Needs the role Editor in the vault.",
  "Befehle mit Geheimnissen ausführen": "Run commands with secrets",
  "Agents mit Terminal können einen Befehl mit Werten aus dem Tresor als Umgebungsvariablen starten; die Ausgabe wird maskiert. Ein Befehl kann einen Wert trotzdem verschlüsselt oder verändert ausgeben.": "Agents with a terminal can start a command with values from the vault as environment variables; its output is masked. A command can still print a value encoded or changed.",
  "Agents dürfen Geheimnisse im Klartext lesen": "Agents may read secrets in plain text",
  "Ein gelesener Wert steht danach im Chatverlauf und geht an den Anbieter des Modells. Ausgeschaltet gibt kein Werkzeug einen Wert in den Chat zurück. Ein Agent mit Terminal kommt trotzdem an Werte: über „Befehle mit Geheimnissen ausführen“ und, weil er als derselbe Benutzer läuft, über die Sitzung des Tresors.": "A value read then stands in the chat history and goes to the model provider. Switched off, no tool returns a value into the chat. An agent with a terminal can still get at values: through \"Run commands with secrets\" and, as it runs as the same user, through the vault's session.",
  "Profile mit Zugriff": "Profiles with access",
  "Profile, die die Werkzeuge und den Skill bekommen, eines pro Zeile. Leer: nur das Standardprofil. Ace selbst und das Profil, das anderen Boxen antwortet, bekommen sie nie.": "Profiles that get the tools and the skill, one per line. Empty: only the default profile. Ace itself and the profile that answers other boxes never get them.",
  "Auch für Coding Agents": "Also for coding agents",
  "Die Konten von Claude Code und Codex (die Paseo startet) bekommen dieselben Werkzeuge und den Skill. Beim Ausschalten wird genau das wieder entfernt.": "The Claude Code and Codex accounts (that Paseo starts) get the same tools and the skill. Switched off, exactly that is removed again.",
  "Pfad zu pass-cli": "Path to pass-cli",
  "leer: die geprüfte Version 2.8.2": "empty: the checked version 2.8.2",
  "Leer: Agentbox lädt die festgelegte Version von Proton und prüft ihren Hash (Status → Einrichten). Ein eigener Pfad wird so benutzt, wie er ist.": "Empty: Agentbox downloads the pinned version from Proton and checks its hash (Status → Set up). A path of your own is used as it is.",
  "Browser-Adresse (DevTools)": "Browser address (DevTools)",
  "Der geteilte Browser, in den Logins eingetragen werden. Nur auf diesem Rechner.": "The shared browser logins are typed into. Only on this machine.",
  "Was Agents mit dem Tresor gemacht haben": "What agents did with the vault",
  "Experimentell, noch nicht mit einem echten Proton-Konto ausprobiert. Gibt deinen Agents Logins aus einem Proton-Pass-Tresor: suchen, neue Konten mit erzeugten Passwörtern speichern und Logins in den Browser eintragen, ohne sie zu sehen. Jeder Zugriff steht mit Begründung im Verlauf.": "Experimental, not yet tried with a real Proton account. Gives your agents logins from a Proton Pass vault: search, save new accounts with generated passwords and type logins into the browser without seeing them. Every use is in the activity log with its reason.",
  "den gewählten Profilen Werkzeuge und einen Skill für den Tresor geben (nie Ace selbst); beim Ausschalten wird genau das wieder entfernt": "give the chosen profiles tools and a skill for the vault (never Ace itself); switched off, exactly that is removed again",
  "nur wenn du es einschaltest: dieselben Werkzeuge in die Konten deiner Coding Agents (Claude Code, Codex) schreiben": "only when you switch it on: write the same tools into your coding agents' accounts (Claude Code, Codex)",
  "Nur wer die Box besitzt, kann das verbinden und ändern.": "Only the owner of this box can connect and change this.",
}
