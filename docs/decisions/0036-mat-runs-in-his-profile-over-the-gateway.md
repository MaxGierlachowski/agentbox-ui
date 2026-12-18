# 0036 – Mat's runs over the gateway: every call names his profile; refusals pause the runs

- Status: accepted (amends [0032](0032-system-bot.md) and [0035](0035-mat-least-privilege-own-memory.md))
- Date: 2026-12-18

## Context

Since 0.11.0 every run of Mat on a real Hermes gateway failed with `permission_denied` (the backend log showed
`system-bot: card:<id>: permission_denied` right after the profile was created). Every test used a fake gateway
that did not bind sessions to profiles.

Hermes (read only, `~/.hermes/hermes-agent`, `gateway/session_controls.py`): the backend's WebSocket is opened
with a session ticket for the served profile with `scope: host`. `AuthorityConnection.dispatch` routes a request
to a sibling profile's authority **only when the request names it** (`params.profile`, `_sibling_for`: "Only a
host-scoped grant … reaches a sibling"). Without it, every verb goes to the served profile's authority.
`session.create … profile: "<p>-mat"` was routed correctly and made the session there. Every later call
(`prompt.submit`, `session.resume`, `approval.respond`, `clarify.respond`, `slash.exec`) carried only the
`session_id`, so it went to the served profile, which does not know that session. `prompt.submit` is refused
there with `permission_denied` (4001), `session.info` with `not_found`.

Live probe on the real gateway (2026-12-18): create with `profile` → ok; submit without it → 4001
`permission_denied`; submit with it → the run streams in the bot's profile and the events reach the same socket.

## Decision

1. **Every gateway call about a session of another profile names that profile.** `HermesGateway` records the
   profile at `createSession({ profile })` (`bindSession`) and adds `profile` to every call whose `session_id`
   is bound. After a backend restart the backend looks up its own bot sessions (`gateway.profileOf`: the
   bot's sessions while it has its own profile), so a conversation goes on in its session. No second socket
   is needed: this is the routing the gateway provides for host-scoped grants.
2. **The fake gateway enforces it** (`server/test/helpers/fake-gateway.mjs`): sessions created in another
   profile are only known there; a call without `profile` is refused like Hermes refuses it (4001 with
   `data.reason`). The 0.11.1 client fails the run tests against it.
3. **Refusals are readable and do not hammer.** A gateway refusal (4001) is logged as "Hermes refused the run
   (<code>) – <what it means>" and carries `refusal: { code, detail }`; the app shows it in German ("Hermes hat
   den Lauf abgelehnt (permission_denied): …"). After 3 refusals in a row the runs pause (events stay queued):
   15 min, then doubling up to 6 h while the next try is refused too. One log line, a note in Settings → Mat and
   one inbox entry per streak. A change of the settings, the profile being created, or a data source change
   resumes right away; a run that goes through ends the streak. `runtime_draining` (a restarting gateway or
   profile) never pauses.

## Also in 0.11.2

- **Datenquellen:** every row opens its tool list in every state ("Tools ansehen"): the read tools it grants or
  would grant and the ones that never are, with the reason, from Hermes' cache with a reload. *Nur lesen* opens
  the same list with checkboxes. A server that marks every tool as writing (`readOnlyHint: false`) says so in its
  row ("Server markiert alle Tools als schreibend"); nothing changes in the classification.
- **Bot profiles are skipped by every plugin setup that writes into Hermes profiles.** The Paseo plugin's setup
  (0033) never chooses a bot profile, not even when named, and undoes what it put there before (its skill).
- **USER.md is entirely the user's.** The migration of a 0.11.0 profile empties it (backup kept) instead of
  removing only entries identical to the served profile's. A profile already migrated by 0.11.1 loses what was
  left once (`backup-0.11.1/USER.md.leftover`, an existing file there is kept); idempotent, also when it was
  emptied by hand.

## Consequences

- Mat's runs, conversations and reviews reach his profile on a real gateway.
- A future verb about a bot session gets `profile` automatically; one that rejects unknown params would need it
  in its contract (all verbs used today accept it or have it stripped by the gateway).
- A gateway that keeps refusing costs at most a few runs per backoff step instead of one per event.
