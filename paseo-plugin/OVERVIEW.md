# Agentbox card

Open a workspace in Paseo and choose **Create Agentbox card from workspace** in the Command Center. Each invocation creates a draft on the default board project. No model runs until you start the draft.

## Setup

1. Enable the Paseo plugin in Agentbox and connect it to the same daemon. Use an Agentbox server with token authentication.
2. On the daemon host, create `~/.config/agentbox-card.json` readable only by the daemon user (mode `0600`). Set `url` to the Agentbox base URL including any path prefix and `token` to the board token. Use HTTPS except on loopback.
3. From the repository root, run `paseo plugin add "$PWD/paseo-plugin"` on the daemon host. Requires Paseo 0.22.3 or later with plugins enabled under Settings → Plugins.

```json
{ "url": "https://board.example.com", "token": "<board token>" }
```

The token grants full board access. Only enable this plugin on a trusted daemon. Connected clients can create cards through the plugin. The daemon reads the file on each request and returns only the card ID to the client.
