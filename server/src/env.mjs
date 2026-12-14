// Environment variable names. The settings are called AGENTBOX_UI_* (since 0.9.0, when Hermes UI became
// Agentbox UI); every one of them still answers to its older names, so existing .env files, systemd units
// and scripts keep working unchanged:
//   AGENTBOX_UI_<NAME>  →  HERMES_UI_<NAME> (0.1–0.8)  →  KANBAN_* (the first releases, a few names only)
// Everything that reads a setting goes through envValue(); config.mjs is the only place that calls it with
// the user's environment and .env file.

export const PREFIX = 'AGENTBOX_UI_';
export const LEGACY_PREFIX = 'HERMES_UI_';

// Names from before HERMES_UI_*, keyed by the suffix after the prefix.
const KANBAN = {
  ENV_FILE: 'KANBAN_ENV_FILE',
  TOKEN: 'KANBAN_TOKEN',
  PORT: 'KANBAN_PORT',
  DATA_DIR: 'KANBAN_DATA_DIR',
  LANG: 'KANBAN_LANG',
  SERVE_UI: 'KANBAN_UI',
  DIR: 'KANBAN_UI_DIR',
  URL: 'KANBAN_UI_URL',
  REMOTE: 'KANBAN_REMOTE',
  PASEO: 'KANBAN_PASEO',
};

/** 'AGENTBOX_UI_PORT' → ['AGENTBOX_UI_PORT', 'HERMES_UI_PORT', 'KANBAN_PORT']; other names → [name]. */
export function envNames(name) {
  if (!name.startsWith(PREFIX)) return [name];
  const suffix = name.slice(PREFIX.length);
  return [name, LEGACY_PREFIX + suffix, ...(KANBAN[suffix] ? [KANBAN[suffix]] : [])];
}

/** The value of `name` in `src` (process.env, a parsed .env file), falling back to its older names. */
export function envValue(src, name) {
  for (const n of envNames(name)) if (src[n] !== undefined) return src[n];
  return undefined;
}
