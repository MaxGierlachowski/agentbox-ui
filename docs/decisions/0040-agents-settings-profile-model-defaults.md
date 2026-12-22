# 0040 – Settings → Agents: the Hermes profiles and their default model

- Status: accepted (point 5 superseded by [0042](0042-agents-profile-lifecycle-and-soul.md))
- Date: 2026-12-22

## Context

A Hermes home holds several profiles: the one this backend serves, Ace's own (`<profile>-ace`, ADR 0035/0036),
bot profiles that run as one-shot chats or cron jobs (e.g. `support`, `data`), and leftovers (e.g. `<profile>-mat`
after the rename to Ace). Each has its own default model (`model.default` + `model.provider` in
`profiles/<p>/config.yaml`). Agentbox UI showed none of them; the only way to change one was
`hermes -p <p> config set model.default <id>`.

Hermes' own bot settings take their models from a static catalog that lags behind: a model the chat picker
already offers (from the live `model.options`) can be missing there, so it cannot be made a bot's default.

## Decision

1. **Settings → Agents lists every profile of the Hermes home**, one compact row each: name, kind (*main* = the
   served profile, *Ace*, *bot* = any other profile with sessions or a Hermes bot entry in `profile.yaml`,
   *unused* = neither), a line about it (`profile.yaml` `description`, else the first line of `SOUL.md`), the
   default model and the last session (`state.db`, read-only). Read straight from each profile's files on every
   request; nothing cached, nothing written (`server/src/hermes-profiles.mjs`, `GET /api/hermes/profiles`).
   A profile is what Hermes counts as one: a valid id, one of its identity files (`config.yaml`, `SOUL.md`, …) and
   no tombstone in `profiles/.deleted/`. A profile Hermes deleted can leave its directory behind (Hermes then
   refuses every CLI call in it); it is not listed. The board-tools MCP setup (`mcp-register.mjs`) uses the same
   rule, so it no longer writes a `config.yaml` into such a shell, which used to bring it back as a "profile".
2. **The model list of a row is Hermes' `model.options` of that profile** (`GET /api/hermes/profiles/:name/models`),
   the same live list the new-chat picker uses, so new models appear without waiting for Hermes' catalog. The
   gateway routes a call to a sibling profile only when it names it, so every call names `profile` (the served
   one: none, like the new-chat picker). Each list is cached like the picker's. A profile the gateway does not
   serve gets no list; its row still takes a **custom model id**, which every row offers too.
3. **Writes go through Hermes' CLI** (`hermes-admin.mjs` `setModel`, ADR 0037's fixed argv with the profile's
   `HERMES_HOME`): `config set model.provider` (Hermes drops the old provider's `base_url`/`api_mode` on a switch),
   then `config set model.default`. The value is read back from the file and returned with the one before it;
   the row offers **undo** (the previous pair, or both keys unset when there was none). Ids and provider slugs are
   checked against a strict pattern first (never a leading dash). People only: tool tokens get 403.
4. **Ace's row is the same value as Settings → Ace** (his profile is the one source, ADR 0035/0036); the row also
   updates the copy the settings keep for the fallback mode. Settings → Ace links to the new section.
5. **Out of scope** (now in scope, [ADR 0042](0042-agents-profile-lifecycle-and-soul.md)): creating, renaming or deleting profiles, editing SOUL.md; bot profiles stay off the board
   (ADR 0020).

## Paseo

*Superseded by [ADR 0041](0041-plugin-settings-sections-and-paseo-config.md): Settings → Paseo now sets it through Paseo's config API. The finding as it stood:*

Paseo takes an agent's default model from its provider catalog: the entry marked `isDefault` (for Claude the
built-in entry with the highest priority). It can be overridden per provider in `~/.paseo/config.json`
(`agents.providers.<id>.models` / `additionalModels`, entries `{ id, label, isDefault }`, schema in
`@getpaseo/protocol` `provider-config`), written through the daemon's `set_daemon_config_request`. Verified by
hand (2026-12-22): `paseo daemon config set agents.providers '<json>'` with the **whole** `agents.providers`
object, then `paseo daemon reload`, works (e.g. `claude-opus-5-6` as an `additionalModels` entry with
`isDefault: true`); setting a sub-path such as `agents.providers.claude.additionalModels` is rejected. Claude
Code's `settings.json` `model` is offered as a choice but never
becomes the default. None of this is in Paseo's user docs, and writing Paseo's config would break the
read-only Paseo integration (ADR 0002). So the Paseo plugin gets **no** default-model setting; the finding is
documented in features.md (Paseo) for a later, documented API.

## Consequences

- One place to see and set every profile's default model, with the list the chat offers.
- A wrong id is caught by Hermes or by the read-back (502 with Hermes' message), not silently stored.
- Listing costs one `model.options` call per profile when the section opens (cached afterwards).
