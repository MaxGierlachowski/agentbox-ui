# 0029 – A plugin's network host from a URL setting

- Status: accepted (extends [0024](0024-plugins-with-network-and-oauth.md)'s `net:<host>`)
- Date: 2026-12-15

## Context

`net:<host>` ([ADR 0024](0024-plugins-with-network-and-oauth.md)) names the host in the manifest. That fits one
well-known API (`gmail.googleapis.com`), not a product that runs anywhere: Plane is Plane Cloud
(`api.plane.so`) or a self-hosted instance under any address, and the same holds for GitLab, Gitea, Jira Data
Center and most tools a board would mirror. A plugin cannot list hosts it does not know, and a wildcard
(`net:*`) would make the consent dialog say nothing.

How Plane is connected decides what else the host must offer. Plane offers OAuth apps (Cloud, and its
marketplace) and **personal API tokens** (header `X-API-Key`, every edition, the Community Edition included). An
OAuth app needs a registered, fixed redirect URI and a client secret; Agentbox UI backends run under changing
addresses (localhost, a box in the LAN, iroh), and an open-source plugin cannot ship a secret. A personal token
works the same on Cloud and every self-hosted instance, needs no registration, and comments made with it still
appear under the user's name.

## Decision

1. **`net:setting:<key>`: the host comes from a URL setting.** The capability names a `string` setting of the
   plugin (`net:setting:instanceUrl`); `ctx.http.fetch` may reach the host of that setting's current value (only
   that host, any path below it). Everything else of `net:` applies: https only, redirects only to reachable
   hosts, the same limits and header rules. The manifest is refused if the key is not a string setting.
2. **Consent names the concrete host and is bound to it.** The consent dialog and the capability list in
   Settings show "talk to `plane.example.com` (from the setting *Plane instance URL*)", or "no server entered
   yet". Granting stores the host with the grant (`config.plugins.<id>.hosts`, `PluginInfo.hosts`). A grant
   counts only while the setting's host is the stored one; while the setting is empty the capability is
   dormant and counts as granted (nothing can be reached).
3. **Another host means consent again.** Saving a URL with another host drops that grant; the plugin stays
   on but its fetches to the new host are refused until the user agrees: its settings show the capability with
   the new host as missing and an *Agree* button (`PUT /api/plugins/:id { consent, consentHosts }`). `consentHosts` is the host the
   user saw in the dialog: if the URL changed in between (another device), the backend answers 409 "agree
   again" instead of granting a host nobody saw. The same path or a path change on the same host keeps the
   grant.
4. **Secrets bound to the host (`forHost`).** A `secret` setting may say `"forHost": "<url setting>"` (only
   with the matching `net:setting:` capability). When that setting's host changes, the secret is cleared, so a
   token for one server is never sent to another. A new secret in the same request is kept (a new URL and its
   token in one save).
5. **http only for a local instance in development.** A dynamic host is https unless
   `AGENTBOX_UI_PLUGINS_HTTP_LOCALHOST=on` (`--plugins-http-localhost`), and then http only to `localhost`,
   `127.0.0.1` and `[::1]`. Static `net:<host>` capabilities stay https-only. URLs with credentials, a query or a
   fragment are not a base URL.
6. **Plane connects with a personal API token.** Setup = instance URL + workspace slug + API token (secret,
   `forHost: instanceUrl`). The plugin checks the token right after saving (`/users/me/` and the workspace's
   projects) and shows "Connected as … · workspace …" in Settings or a clear error (token refused, workspace
   not found or no access, server unreachable). No OAuth code in the plugin.

## Consequences

- One manifest serves Plane Cloud and any self-hosted Plane; the user sees and approves the actual server.
- The trust model is unchanged in kind: a plugin still reaches only hosts the user saw by name. What is new is
  that the name comes from a setting, so changing the setting is a consent event (and clears bound tokens).
- The OAuth host flows of ADR 0024 stay for providers with fixed hosts (Google); the two do not mix: a plugin
  with `net:setting:` uses a secret, not `oauth`.
- Personal tokens are long-lived and as powerful as the user in that workspace. They are stored like every
  secret (`data/plugins/secrets.json`, 0600, write-only in the API) and sent only to the bound host.

## Later

- **OAuth / a public Plane marketplace app.** It would remove pasting a token, but needs a fixed redirect URI
  that does not depend on where a backend runs (e.g. a small static relay page on GitHub Pages that forwards
  `code` and `state` to the backend the user started from) and a client per Plane instance or a public app on
  Plane Cloud. Not before there is such a relay; tokens stay the primary way either way, because self-hosted
  instances have no marketplace.

## Alternatives considered

- **`net:*` or a host list in the settings:** the consent dialog could not name what it grants.
- **A free-form `net:<host>` written into the manifest at install time:** every user would need their own copy
  of the plugin, and updates would overwrite it.
- **OAuth with a loopback redirect (as for Google):** Plane's OAuth apps need a registered redirect URI and a
  client secret; neither fits an open-source plugin on backends with changing addresses.
