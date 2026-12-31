// Demo mode (app/src/lib/demo-plugins.ts): the Proton Pass plugin's settings page without a vault. Off by default
// like on a backend; /demo?proton-pass=on shows it connected, /demo?proton-pass=setup switched on without a token.
// Fictional data only: no token, no pass-cli, no browser.
import { errorLabel, commandLabel } from './host/labels.mjs';

const connected = (secret) => !!secret('token');

function status({ L, secret }) {
  return connected(secret)
    ? { state: 'ok', text: L('Connected: Agentbox (demo) · 2 vaults', 'Verbunden: Agentbox (Demo) · 2 Tresore') }
    : { state: 'setup', text: L('Not connected: enter an access token below.', 'Nicht verbunden: unten ein Zugriffstoken eintragen.') };
}

function checks({ L, secret }) {
  if (!connected(secret)) {
    return [
      { id: 'cli', label: 'pass-cli', state: 'error', detail: L('not set up yet: Set up downloads version 2.8.2 from proton.me and checks its hash', 'noch nicht eingerichtet: Einrichten lädt Version 2.8.2 von proton.me und prüft ihren Hash'), action: { id: 'install', label: L('Set up', 'Einrichten') } },
      { id: 'signin', label: L('Signed in', 'Angemeldet'), state: 'off', detail: L('no access token yet', 'noch kein Zugriffstoken'), action: null },
    ];
  }
  return [
    { id: 'cli', label: 'pass-cli', state: 'ok', detail: L('version 2.8.2, checked', 'Version 2.8.2, geprüft'), action: null },
    { id: 'signin', label: L('Signed in', 'Angemeldet'), state: 'ok', detail: L('as Agentbox (demo)', 'als Agentbox (Demo)'), action: null },
    { id: 'vault:agents', label: 'Agents', state: 'ok', detail: L('role editor', 'Rolle editor'), action: null },
    { id: 'vault:shared', label: L('Family', 'Familie'), state: 'warn', detail: L('role viewer: read only. To let agents save logins, give the token the role Editor for this vault (Proton Pass: Settings → Access tokens), then press Check again.', 'Rolle viewer: nur lesen. Damit Agents Logins speichern können, gib dem Token für diesen Tresor die Rolle Bearbeiten (Proton Pass: Einstellungen → Zugriffstokens) und prüfe dann erneut.'), action: null },
    { id: 'setup:hermes:default', label: L('Profile default', 'Profil default'), state: 'ok', detail: L('tools and skill set up', 'Werkzeuge und Skill eingerichtet'), action: null },
  ];
}

/** The activity log as the host part shows it (Settings → Proton Pass). */
function sections({ secret }) {
  const now = Date.now();
  const at = (min) => new Date(now - min * 60_000).toISOString().replace('T', ' ').slice(0, 16);
  return [{
    id: 'activity', label: 'Proton Pass', description: 'Was Agents mit dem Tresor gemacht haben', icon: 'key-round',
    view(lang) {
      const L = (en, de) => (lang === 'de' ? de : en);
      if (!connected(secret)) return { groups: [{ id: 'log', title: L('Activity', 'Verlauf'), rows: [{ id: 'empty', label: L('Nothing yet', 'Noch nichts') }] }] };
      const row = (id, label, item, min, who, extra, reason, bad) => ({ id, label: `${label} · ${item}`, description: [at(min), who, extra, `„${reason}“`, bad && errorLabel('locked', L)].filter(Boolean).join(' · '), ...(bad ? { badge: { text: L('refused', 'abgelehnt'), tone: 'warning' } } : {}) });
      return {
        groups: [{
          id: 'log', title: L('Activity', 'Verlauf'),
          description: L('Never contains a value. Proton keeps its own audit log of the token.', 'Enthält nie einen Wert. Proton führt zusätzlich ein eigenes Protokoll zum Token.'),
          rows: [
            row('a1', L('Filled a login', 'Login eingetragen'), 'Northwind Billing', 4, 'hermes:default', 'https://billing.northwind.example', L('Download the March invoice', 'Rechnung für März herunterladen')),
            row('a2', L('Filled a code', 'Code eingetragen'), 'Northwind Billing', 4, 'hermes:default', 'https://billing.northwind.example', L('Second step of the sign-in', 'Zweiter Schritt der Anmeldung')),
            row('a3', L('Saved a login', 'Login gespeichert'), 'Lumen Analytics', 38, 'hermes:default', null, L('Sign up for the analytics trial', 'Für die Analytics-Testversion registrieren')),
            row('a4', L('Ran a command with secrets', 'Befehl mit Geheimnissen'), 'Staging DB', 95, 'claude:work', commandLabel('npm', L), L('Run the database migration on staging', 'Datenbank-Migration auf Staging ausführen')),
            row('a5', L('Filled a login', 'Login eingetragen'), 'Contoso Mail', 180, 'hermes:default', null, L('Check the support inbox', 'Support-Postfach prüfen'), true),
          ],
        }],
      };
    },
    action() { throw Object.assign(new Error('nothing to do'), { status: 404 }); },
  }];
}

export default {
  enabled: false,
  settings: { allowWrite: true, allowRun: true, allowRead: false, profiles: [], codingAgents: false },
  variants: {
    on: { secrets: { token: 'demo-token-not-real' } },
    setup: { enabled: true, secrets: {} },
  },
  status,
  checks,
  sections,
};
