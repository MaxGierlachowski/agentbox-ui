# 0041 – Plugins add Settings sections; Settings → Paseo writes Paseo's config through its API

- Status: accepted (amended by [0054](0054-paseo-phone-pairing.md): the relay is switched there, the pairing code shown on demand)
- Date: 2026-12-22
- Amends: [0002](0002-paseo-integration-read-only.md) (Paseo is no longer read-only: its config can be changed
  here), [0033](0033-paseo-as-a-bundled-plugin.md), the Paseo part of [0040](0040-agents-settings-profile-model-defaults.md#paseo)

## Context

Paseo's default model per provider (and which providers are on) lives in the daemon's `~/.paseo/config.json`
(`agents.providers.<id>`). Making a new model such as `claude-opus-5-6` the default meant editing that file or
`paseo daemon config set agents.providers '<whole object>'` + `paseo daemon reload` by hand. The wish: configure
Paseo from Agentbox UI, in a Settings section of its own that comes with the Paseo plugin and goes with it.

A plugin's settings so far were a form from its manifest plus status checks, one page inside Settings → Plugins.

## Decision

1. **Generic extension point: a host part may add Settings sections.** Its `start()` handle lists `sections`:
   `{ id, label, description, icon, view(lang), action(id, input, actor) }`. While the plugin runs (`ok` or
   `setup`), `PluginInfo.sections` names them and Settings shows each in its nav after *Agents*
   (`ext:<plugin>:<section>`, desktop and phone alike); switched off, the section is gone.
   `GET /api/plugins/:id/sections/:sid` answers its view, `POST …/sections/:sid/actions/:action` `{ input }` runs an
   action and answers `{ ok, message?, view }`. The view is declarative (`shared/plugins.ts PluginSectionView`:
   a notice with one button, groups of rows with a switch, a select with a "custom …" entry, a button or a
   value) and cut to that shape by the core; the app renders it with Settings' own building blocks. Only
   bundled plugins have host parts (ADR 0033), so only they can add sections.
2. **Settings → Paseo** (`server/plugins/paseo/config-section.mjs`): providers on/off; per provider the
   **default model** from the provider's catalog in Paseo (`providers.snapshot`) or a **custom model id** (with an
   optional label); the custom models (`additionalModels`) with remove; the agent switches `idleRuntimeCleanup`,
   `resumeOnStartup`, `autoArchiveAfterMerge`. Relay, MCP injection, Paseo plugins and the names of the provider
   options are shown, not changed.
3. **Written only through Paseo's own API:** `config.get` / `config.patch` of `@getpaseo/client` (the daemon's
   `get_daemon_config_request` / `set_daemon_config_request`, what Paseo's app uses). The daemon validates the
   patch, merges it per provider and applies it live, so no reload is needed and no `restartRequiredPaths` arise;
   the CLI route (`paseo daemon config set` on the whole containing object + `paseo daemon reload`) is the manual
   fallback. Read fresh right before each write; a patch names one provider and only `enabled` or
   `additionalModels`, or one agent switch — never `env`, `options`, auth, relay or plugins.
4. **A default model is an `additionalModels` entry with `isDefault`.** Paseo merges additional models into the
   catalog by id, so a catalog model only gets the flag (with its catalog label); other entries keep theirs, the
   flag is cleared from them. *Paseo default* clears the flag and keeps the entries. Entries made by hand (e.g.
   `claude-opus-5-6` / "Opus 5.6") are shown and kept.
5. **Backup and undo:** before each write the daemon's `config.json` is copied to
   `<data-dir>/plugins/paseo/config-backups/` (last 10; skipped with a log line when the daemon runs as another OS
   user). The last change can be undone (the changed fields as they were), from the notice at the top.
6. Consent: the section rides on `host.agents` (the daemon connection the plugin already has); the plugin's
   consent note says that Settings → Paseo changes Paseo's configuration when used.

## Consequences

- Other bundled plugins can bring their own Settings section without app changes.
- Agentbox UI now writes Paseo's config, but only on a user's action in that section, through Paseo's API, with
  a backup and undo. Paseo's own schema stays the authority (a patch it rejects is an error in the section).
- Verified against Paseo 0.21.4 (`@getpaseo/protocol` 0.15): a real read of the section on a live daemon; the
  write path is tested against a fake daemon only.
