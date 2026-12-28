# 0043 – Ace asks a hidden helper, and picks the project of what he creates

- Status: accepted
- Date: 2026-12-22, changed 2026-12-28 (Ace picks the project himself)
- Builds on: [0032](0032-system-bot.md), [0035](0035-ace-least-privilege-own-memory.md),
  [0036](0036-ace-runs-in-his-profile-over-the-gateway.md), [0037](0037-ace-as-an-assistant-built-in-policy.md),
  [0038](0038-projects-and-labels.md)

## Context

Ace sees the board, not the facts behind it. When a decision hangs on something another Hermes profile knows or can
look up (a "support bot" with access to "billing data"), he could only ask the user, or start a real chat, which
puts a card on the board for a question nobody else needs to see.

Everything Ace or a chat created also landed in the *Default* project.

## Decision

### Asking

1. **`agent_ask { question, profile?, context?, cardId?, project? }`** (Ace's tools only) returns at once with an id.
   The backend opens a **hidden session** in the recipient's profile and sends the question. `agent_list` names the
   recipients (the Hermes profiles without Ace's own or another board's bot), open questions and what is left today.
2. **The answer wakes Ace** through his normal queue (event `consult.answer`, never dropped as a repeat) with the
   question, the context he gave, what it was about and the answer as data. He then acts, posts, asks the user or
   stays silent. A question from a conversation with him continues that conversation, as a turn that is **not** the
   user's word. A run that already did something is never repeated; one without a decision is tried three times.
3. **Every end is a result:** answered, empty, timeout, error, refused, approval left open. An answer given although
   an approval stayed open counts as *approval left open*. A question the helper asks back is answered with
   "nobody can answer here" and handed to Ace.
4. **Autonomy:** *Full* asks on his own. *Normal* asks only when the user asked for it, otherwise he offers it as a
   button of a post (`do: "consult"`). *Cautious* never asks, not even through a button of an older post.
5. **Limits** (`systemBot.consult`): per day, at the same time, run time (waiting for an approval does not count),
   the same question to the same profile, answer length. Fixed: one question per run and one follow-up per answer.
6. **Hidden everywhere:** board, Chat tab, search, inbox, push, unread counts, Ace's own events. The one exception is
   an approval. *Settings → Ace → Log* shows question, answer, status, duration, tokens and what Ace did then.

### Read-only is enforced in the tool call

A prompt is no boundary, and a profile's own tool set is too much. Three layers, each closed by default:

- **Pinned tool sets.** The session is created with only the MCP servers that have a usable tool, plus `skills` and
  `session_search`. No terminal, files, code, browser, messaging, cron, delegation or memory.
- **A policy in the recipient's profile.** The backend installs a small Hermes plugin, `agentbox-consult`
  (`server/hermes-plugin/agentbox-consult`), and gives it a policy per helper session. Its `pre_tool_call` hook judges
  each call: read tools run; write tools ask the user, once per call; secrets, destructive tools and everything the
  policy does not name are blocked. Tools are sorted by the classification Ace's own sources use. Of `agentbox-ui`
  only read tools; asking a helper is never among them. Hermes blocks a call when the hook raises or times out.
- **A handshake.** The question goes out only after the plugin confirmed the policy for exactly this session. No
  plugin, another version, a gateway that does not serve the profile, an unreadable config: the consult is
  **refused** with the reason. There is no fallback to the profile's normal tools.

The policy is a file (`<profile home>/agentbox-ui-consult/<session>.json`), so it survives a gateway restart. When a
question ends it says *closed*, which blocks every further call in that session. Other chats of the profile have no
such file and are not touched. The plugin is loaded into the running gateway; no gateway restart.

**Approvals go to the user**, in the inbox and as a push ("Ace's helper …"), with *once* or *deny* only. Ace has no
tool to answer them.

**An approval nobody answers is not lost.** Hermes gives up after `approvals.timeout` (300 s unless the profile sets
it; not changed by us), the call does not run and the helper goes on. The backend, not Ace, then keeps the request as an
**unread inbox entry**: who asked, for what, which tool and arguments, that it ran out and nothing was executed. It is the
request's own entry, so there is only one, and it is written too when the approval ran out while the backend was down, when
the turn was cancelled, or when the user's answer came too late (Hermes answers `already_resolved`: never counted as
allowed). No tool token, so neither Ace nor a chat, can clear it away.

- Ace does not post about it: a push replaces the one that asked.
- Ace posts: the post itself names the call that was not executed, the entry is marked read, no second push. When that
  post is withdrawn, the entry is unread again.
- **Ask again** on the entry has the same question asked once more, in a new session with a new policy. The helper is
  told that this is no approval; if it still needs the call, a **new approval** appears. The button executes nothing. It
  ignores only the pause for the same question; every other limit, and *Cautious*, stays. A button of Ace's post with the
  same question counts the same. When asking again ends without an answer or a new request, the button is back.

When Hermes is set to skip approvals (`approvals.mode: off`, yolo, an allow-list), the plugin
blocks the write instead.

### The project of what Ace creates

**Ace picks the project himself** (since 2026-12-28; before, everything went into the default unless the user or the
card named another one). In this order: the project the user names → the one whose name, folder or repository the task
is about → the project of the card it comes from. The default is only for what fits none of them. He says which project
he took, and asks only when two fit equally well and the wrong one would matter. For that his prompt lists the projects
with their folder names (never paths), and the context of a card has its project. This is the model's judgment: the
backend checks that the project exists, not that it fits.

`card_create`, `chat_start` and `agent_ask` take an optional `project` (name or id); `project_list` names them. The
backend's order: the project named → for Ace `systemBot.project` (Settings → Ace) → *Default*. An unknown project is an error with the
list. When the chosen default was archived or deleted, a call without a project fails and Settings says so; it never
falls back to *Default* silently. Other chats use the parameter too; without it nothing changed for them. A card's
folder decides its project (ADR 0038), so the reply says so when the board shows another one. A helper gets the
project's folder as its working directory.

## Known limits

- A server that marks a write tool as read-only gets it run. The classification trusts `readOnlyHint` and names.
- Tools come from Hermes' schema cache. A server it never listed is left out, and Ace is told which.
- While someone else reloads the plugins of that profile, the hook is missing for a moment; the pinned tool sets stay.
- An external memory provider of the recipient's profile may store the exchange like any other session.
- *Ask again* repeats the whole question, not the single call: the helper decides anew what it needs.
- A profile renamed or deleted while its helper runs ends that question with an error or at its time limit.

## Alternatives considered

- **Hermes' delegation:** the child runs with the parent's tools in the parent's turn, so Ace would hold what he
  must not have, and would wait.
- **Tool sets alone:** they are per server, not per tool; a server with one write tool would be all or nothing.
- **Deciding approvals in the backend only:** Hermes asks for approval for few tools; most MCP writes just run.
- **A read-only copy of the profile:** loses its memory and logins, or has to keep them in sync.

## Consequences

- The backend writes a plugin into the profiles Ace asks, and only once he asks one.
- `scripts/ace-replay.mjs` has two more cases: ask when a fact is missing, do not when it is there. Three more
  (2026-12-28) are about the project: found by its repository, by its folder, and none that fits.
