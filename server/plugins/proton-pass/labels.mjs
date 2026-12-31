// Words of the activity log in the owner's language (ADR 0058), shared by the host part and the demo data, so this
// file imports nothing (the app bundles the demo). `T(en, de)` picks the language.

/** Why a call was refused or failed: the error codes of tools.mjs and vault.mjs. */
const ERRORS = {
  locked: ['a person was using the browser', 'eine Person benutzte den Browser'],
  write_off: ['saving is switched off', 'Speichern ist ausgeschaltet'],
  read_off: ['reading is switched off', 'Lesen ist ausgeschaltet'],
  run_off: ['commands with secrets are switched off', 'Befehle mit Geheimnissen sind ausgeschaltet'],
  reason: ['no reason given', 'keine Begründung angegeben'],
  bad_input: ['invalid input', 'ungültige Angabe'],
  unknown: ['unknown tool', 'unbekanntes Werkzeug'],
  refused: ['refused', 'abgelehnt'],
  read_only: ['the vault is read only', 'der Tresor ist nur lesbar'],
  not_found: ['no such item', 'Eintrag nicht gefunden'],
  no_vault: ['no such vault', 'Tresor nicht gefunden'],
  offline: ['Proton Pass was not reachable', 'Proton Pass war nicht erreichbar'],
  revoked: ['the access token is invalid', 'das Zugriffstoken ist ungültig'],
  login_failed: ['sign-in failed', 'Anmeldung fehlgeschlagen'],
  bad_token: ['the access token is incomplete', 'das Zugriffstoken ist unvollständig'],
  no_token: ['no access token', 'kein Zugriffstoken'],
  no_cli: ['pass-cli is missing', 'pass-cli fehlt'],
  expired: ['the session ended', 'die Sitzung war beendet'],
  failed: ['failed', 'fehlgeschlagen'],
};

/** @param {string} code @param {(en: string, de: string) => string} T */
export const errorLabel = (code, T) => T(...(ERRORS[code] || ERRORS.failed));

/** The program a command with secrets ran, e.g. "Befehl npm". */
export const commandLabel = (command, T) => T(`command ${command}`, `Befehl ${command}`);
