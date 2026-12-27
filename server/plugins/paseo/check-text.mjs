// The words on the plugin's settings page. What a building block found goes to `tech`, which the app shows
// only under "Details".

const NAMES = {
  daemon: ['Connection to Paseo', 'Verbindung zu Paseo'],
  'paseo-mcp': ['Give tasks to coding agents', 'Coding Agents beauftragen'],
  'paseo-multi-account': ['Several Claude accounts', 'Mehrere Claude Konten'],
  mcp: ['give tasks to coding agents', 'Coding Agents beauftragen'],
  bridge: ['hear back from coding agents', 'Rückmeldung der Coding Agents'],
  skill: ['instructions for working together', 'Anleitung für die Zusammenarbeit'],
};
const STATES = {
  ok: ['Ready', 'Bereit'],
  pending: ['Being checked …', 'Wird geprüft …'],
  warn: ['Not fully set up', 'Nicht ganz eingerichtet'],
  error: ['Not working yet', 'Funktioniert noch nicht'],
};
const CONNECTION = {
  ok: ['Connected', 'Verbunden'],
  pending: ['Connecting …', 'Verbindet …'],
  error: ['Paseo is not answering. Agentbox keeps trying.', 'Paseo antwortet nicht. Agentbox versucht es weiter.'],
};

export const pick = (lang, [en, de]) => (lang === 'de' ? de : en);
export const connectionText = (lang, state) => pick(lang, CONNECTION[state]);

/**
 * A check in plain words. While Paseo is still starting nothing counts as broken: an error shows as pending.
 * @param {{ id: string, state: string, detail?: string|null, action?: object|null }} row  `name`: its key in NAMES
 */
export function plainCheck({ id, name, state, detail, action }, { lang, starting, profile }) {
  const now = starting && state === 'error' ? 'pending' : state;
  const label = pick(lang, NAMES[name]);
  return {
    id,
    label: profile ? `${profile === 'default' ? 'Ace' : profile}: ${label}` : label,
    state: now,
    detail: pick(lang, (name === 'daemon' ? CONNECTION : STATES)[now]),
    tech: detail || null,
    action: action && now === state ? { ...action, label: pick(lang, ['Set up', 'Einrichten']) } : null,
  };
}
