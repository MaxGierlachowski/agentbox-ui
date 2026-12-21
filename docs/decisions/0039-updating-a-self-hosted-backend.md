# 0039 – Updating a self-hosted backend: `agentbox-ui update` and a daily release check

- Status: accepted
- Date: 2026-12-20

## Context

A backend installed from a clone is updated by hand: `git pull`, `npm install`, `npm --prefix app ci`,
`npm run build`, restart the LaunchAgent or systemd unit ([self-hosting.md](../self-hosting.md#updating)). Nothing
tells the user that a release exists, and the steps are easy to get half right (a build that was skipped, a
restart that was forgotten, a `git pull` that merged into local changes). Releases come out often (0.10 to 0.15 in
four days).

Agentbox UI ships in three forms, and each has its own installer:

| Form | Installed by | Updated by |
|---|---|---|
| Git checkout | the user (`git clone`, docs/self-hosting.md) | the user, by hand |
| Release tarball | an agentbox ([agentbox.md](../agentbox.md)) | the agentbox, which pins the version |
| Desktop app (DMG, with the backend as a sidecar) | the user | a new DMG, by hand |

Releases are GitHub Releases of `vX.Y.Z` tags, created as drafts by `release.yml` and published by hand. Every
published 0.x release carries GitHub's "pre-release" flag, so the flag says nothing about stability; the version
does (`X.Y.Z-rc.N` is a pre-release, [releasing.md](../releasing.md#release-vxyz)).

## Decision

1. **`agentbox-ui update` updates a git checkout to the newest release.** It asks the GitHub Releases API of
   `AGENTBOX_UI_UPDATE_REPO` (default the upstream repository) for the newest published `vX.Y.Z` (rc versions
   only with `--pre` / `AGENTBOX_UI_UPDATE_PRERELEASE=on`; drafts, `app-v…` tags and GitHub's pre-release flag
   ignored), compares it with `server/package.json`, then:
   fetch that tag → fast-forward to it (`merge --ff-only` on a branch, `checkout --detach` when detached) →
   `npm ci` (root and `app/`) → `npm run build` → restart the LaunchAgent `io.github.hermes-ui` or the systemd user
   unit `agentbox-ui` when one is running (`--service` for another name, `--no-restart` to leave it).
2. **It never overwrites anything.** Refused: tracked local changes, commits that are not in the release tag (a
   checkout following `main` or carrying own patches; those update by hand), anything that is not a git checkout.
   Untracked files (`data/`, `.env` are git-ignored anyway) do not matter. A lock in `.git` keeps a scheduled and a
   manual run apart.
3. **A failed install or build rolls back.** The checkout goes back to the commit it came from (`reset --keep`,
   safe because the tree was clean) and is reinstalled and rebuilt; the running backend is not restarted.
4. **A daily check tells the user.** A backend running from a git checkout asks GitHub once a day (first a minute
   after the start) and puts one inbox entry per newer release ("Agentbox UI X.Y.Z is available", with the command
   and the release notes). `AGENTBOX_UI_UPDATE_CHECK=off` switches it off. No check in proxy mode (an agentbox
   manages the version) or for tarballs and the desktop sidecar (the command could not update them).
5. **Unattended updates are opt-in and use the OS scheduler.** `server/scripts/update-schedule.mjs` prints a daily
   LaunchAgent or a systemd user service + timer that runs `agentbox-ui update --yes`. The backend never updates
   or restarts itself: the update runs as its own process, and the service manager restarts the backend.

## Consequences

- One command (or one scheduled job) replaces the manual steps; a user who does nothing learns about a release in
  the inbox the day it is published.
- A release reaches backends when it is **published**, not when its tag is pushed: the draft phase stays the
  maintainer's window to check the build.
- Releases marked "**Backend changed.**" in the changelog that need more than a rebuild (a new setting, a migration
  step) still need the user to read the release notes; the command prints the link.
- Unauthenticated GitHub API calls: 60 per hour and address, far above one per day per backend. The check sends
  nothing about the install.
- Updating the code of a running process: `npm ci` replaces `node_modules` under the running backend. It keeps
  what it loaded and is restarted right after; between the two, a lazy `import()` could see the new tree. The
  window is the build's duration.

## Later

- **The desktop app** (since wired up, inactive until the maintainer's key:
  [desktop-app-updates.md](../desktop-app-updates.md)). Tauri's updater plugin with a signed
  archive and a `latest.json` on GitHub Releases ([releasing.md](../releasing.md#desktop-app-macos)). It needs a signing key pair owned by the maintainer (public
  key in `tauri.conf.json`, private key as a repository secret) and `release.yml` to sign the updater archive
  *after* `scripts/sign-adhoc.sh` re-signs the bundle (the archive `tauri build` makes would carry the old
  signature). The bundled backend updates with the app.
- **An "Update now" button in the app**, starting `agentbox-ui update` as a detached process. Not before the
  restart is reliable from inside the service (systemd kills the whole cgroup on restart).

## Alternatives considered

- **`git pull` in the command:** follows `main`, not releases, and merges into local work.
- **Downloading the release tarball into the checkout:** a checkout is a git work tree; overwriting its files
  would leave git and the files disagreeing. Tarball installs belong to their installer.
- **The backend updating and restarting itself (exit and let launchd / systemd restart it):** an update failing
  half way would take the running backend with it, and `Restart=on-failure` units would need a fake failure exit
  code to come back.
- **Git tags instead of GitHub Releases:** a tag exists while its release is still a draft being checked.
