---
name: paseo-orchestration
description: Hand coding, repository, browser/console and other long-running work to Paseo coding agents through the paseo MCP tools, follow them through wake notices instead of polling, and keep them on a free account.
version: 1.0.0
metadata:
  managed-by: agentbox-ui plugin paseo
---

# Paseo orchestration

Paseo runs coding agents (Claude Code, Codex, …) on this machine. You orchestrate; they do the hands-on work.

## When to use a Paseo agent
- Anything in a repository: code changes, reviews, tests, builds, refactors, merge requests.
- Browser or console work, research that needs many steps, anything that runs longer than a few minutes.
- Do small lookups and answers yourself.

## How
1. Write the task into a file `PROMPT.md` in the working folder (goal, context, constraints, definition of done) and give the agent a one-line instruction that points to it.
2. Start it with `paseo_create_agent`: `cwd` (the repository), `worktree_branch` for code changes (one worktree per task), a short `title`, and `labels: { "origin_ref": "$HERMES_SESSION_ID" }` (your session id) so its events and its card come back to this chat.
3. Do not poll. When the agent finishes, fails, hits a limit or needs a permission, a wake notice arrives in this chat (hermes-paseo-bridge). Then read what it did with `paseo_read_timeline`.
4. Steer with `paseo_send_message` (`when_running: steer` adds to the running turn, `interrupt` restarts it with your message; use that only to stop wrong work). Answer its permission requests with `paseo_respond_permission` only when you are sure; otherwise ask the user.
5. Archive agents that are done with `paseo_archive_agent`.

## Accounts (paseo-multi-account)
- `paseo_list_accounts` shows the Claude accounts and their usage. Start new agents on a free one; never on one at its limit.
- When an agent stops on a usage limit, do not start the same work twice: it continues once its account is free, or start a successor on a free account and say so.

## Rules
- Never put secrets into a prompt or a label.
- Report results to the user in your own words, with links to merge requests or files.
