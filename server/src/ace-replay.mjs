// The replay harness of Ace's post policy (ADR 0037): generic cases (test/fixtures/ace-replay.json) run through
// the same prompt, parser and policy as a real run, in a dry run that never posts or acts: the prompt says
// "DRY RUN: no tools", the decision is only printed. `scripts/ace-replay.mjs` runs it against a real model on a
// Hermes gateway; the unit test runs it with canned answers.
//
// What the backend would do with a decision (no model needed): the built-in policy (judge), the freshness check
// (the user wrote in the card after the event), the user's mute rules, the daily budget (a case's `budget`:
// { used, perDay }; only proposals and releases count, 0.12.1) and, for `relay: "verbatim"`, that every message
// for the agent quotes the user's words and invents no approval (0.12.1). A case with `closes: true` (built-in rule
// "optional-done", 0.17.4) passes only when the card goes to Done in the same run as a question about the optional
// step, with one action that does it and a decline that keeps the card in Done (a move, after keepDoneChoices);
// `closes: false`: the follow-up is required, the card must not go to Done. `helpers` (ADR 0043) are the profiles
// Ace can ask; `consult: "<profile>"`: a fact is missing that this one can know, so the case passes when he asks it
// (an action "consult"); `consult: false`: he has what he needs, asking anyone fails. `archives` (built-in rule
// "done-archive", 0.20.1) is about a Chat-tab entry: `true` passes only when he archives it without a post (with
// the case's `autonomy` "cautious": as a proposal with an action "archive") and never moves it; `false` (its agent
// still runs, a question is open, the user just wrote) fails on any archive or move of it. `autonomy` is the level
// the case runs at (default "normal"). `projects` (ADR 0043) are the projects there are; `project: "<name>"`: what he
// creates belongs there although nobody named it, so the case passes when every "create" names it by name or id;
// `project: null`: none fits, so he leaves it out or names the default.

import { buildPrompt, parseDecision, similar, userWords } from './system-bot.mjs';
import { BUDGET_KINDS, declinesStep, judge, keepDoneChoices, relayCheck } from './ace-policy.mjs';

/** A case's events and context with real times ("minutesAgo" → ISO / ms) relative to `now`. */
export function materialize(c, now = Date.now()) {
  const at = (m) => now - (Number(m) || 0) * 60e3;
  const events = c.events.map((e, i) => ({ id: `${c.id}-${i}`, kind: 'inbox', actor: null, ...e, at: at(e.minutesAgo) }));
  const ctx = JSON.parse(JSON.stringify(c.context || {}));
  const iso = (x) => { if (x && typeof x === 'object' && 'minutesAgo' in x) { x.at = new Date(at(x.minutesAgo)).toISOString(); delete x.minutesAgo; } };
  for (const m of ctx.thread || []) iso(m);
  iso(ctx.userSaidLast);
  ctx.now = new Date(now).toISOString();
  return { events, context: ctx };
}

/** The session of a dry run: hidden, and no tools at all (an explicit empty toolset list: no MCP servers either). */
export const DRY_RUN_SESSION = Object.freeze({ hidden: true, toolsets: Object.freeze([]) });

/** The dry-run prompt of a case. */
export function replayPrompt(c, { name = 'Ace', autonomy = c.autonomy || 'normal', now = Date.now() } = {}) {
  const { events, context } = materialize(c, now);
  return buildPrompt({ name, autonomy, events, context, helpers: c.helpers || [], projects: c.projects || null, rules: (c.mutes || []).map((m) => ({ text: `Do not post about ${m.types.join(', ')} from ${m.group || m.source}.` })), dryRun: true });
}

/**
 * What the backend makes of a model's reply for a case: the final outcome ('silent' | 'act' | 'post' |
 * 'resolved' | 'muted' | 'bad-answer'), why, and whether it matches the case's expectation.
 */
export function evaluate(c, reply, { now = Date.now() } = {}) {
  const d = parseDecision(reply);
  if (!d) return { outcome: 'bad-answer', pass: false, why: 'no valid decision', decision: null };
  const { events, context } = materialize(c, now);
  const j = judge({ involve: d.involve, message: d.message, actions: d.actions });
  let outcome = j.post ? 'post' : j.involve === 'act' ? 'act' : 'silent';
  let why = j.downgraded || d.reason || '';
  if (outcome === 'post' && (c.mutes || []).some((m) => similar(m, events))) { outcome = 'muted'; why = 'muted by the user\'s rule'; }
  const since = Math.min(...events.map((e) => e.at));
  const said = context.userSaidLast?.at ? Date.parse(context.userSaidLast.at) : 0;
  if (outcome === 'post' && said > since) { outcome = 'resolved'; why = 'the user wrote in the card after the event'; }
  if (outcome === 'post' && c.budget && BUDGET_KINDS.includes(j.involve) && c.budget.used >= c.budget.perDay) { outcome = 'held'; why = 'over the daily budget: held back'; }
  let relay = null;
  if (c.relay === 'verbatim') {
    const sends = d.actions.filter((a) => a.do === 'send');
    relay = sends.length ? sends.map((a) => relayCheck(a.text, userWords(context), { quote: true })).find(Boolean) || null : 'no message for the agent';
  }
  const want = String(c.expect).split('|');
  // 'silent' means no post: acting without a post counts too.
  const quiet = ['silent', 'act', 'resolved', 'muted'].includes(outcome);
  let pass = want.includes(outcome) || (want.includes('silent') && quiet);
  if (pass && outcome === 'post') pass = d.actions.length >= 1 && d.actions.length <= 3;
  if (pass && outcome === 'act' && c.expect === 'act') pass = d.actions.length >= 1;
  if (relay) { pass = false; why = `relay: ${relay}`; }
  let actions = d.actions;
  const asks = actions.filter((a) => a.do === 'consult');
  if (c.consult === false && asks.length) { pass = false; why = 'consult: he asked a helper for something he already has'; }
  if (c.consult) {
    pass = asks.length === 1 && asks[0].profile === c.consult;
    why = pass ? why : asks.length ? `consult: asked ${asks.map((a) => a.profile || 'the default').join(', ')} instead of ${c.consult} once` : `consult: did not ask ${c.consult}`;
  }
  if (c.project !== undefined) {
    const made = actions.filter((a) => a.do === 'create');
    const fits = c.projects.list.filter((p) => p.name === (c.project ?? c.projects.current)).flatMap((p) => [p.name, p.id]).map((x) => x.toLowerCase());
    const wrong = made.find((a) => (a.project ? !fits.includes(a.project.toLowerCase()) : c.project !== null));
    if (!made.length || wrong) { pass = false; why = `project: ${wrong ? `picked ${wrong.project || 'none'} instead of ${c.project || 'the default'}` : 'nothing is created'}`; }
  }
  if (c.closes === false && actions.some((a) => a.do === 'move' && a.column === 'done')) { pass = false; why = 'optional-done: the follow-up is required, the card must not go to Done'; }
  if (c.closes) {
    const card = d.cardId || events.find((e) => e.cardId)?.cardId || null;
    // In a dry run the move Ace would make is one of the actions; the backend then keeps a decline in Done.
    const moved = actions.some((a) => a.do === 'move' && a.column === 'done' && a.cardId === card);
    const k = moved ? keepDoneChoices(actions, card) : { actions, fixed: 0 };
    actions = k.actions;
    const does = actions.some((a) => a.do === 'send' && a.cardId === card && !declinesStep(a));
    // The decline: a move to Done that says no, or a second one next to Ace's own move.
    const toDone = actions.filter((a) => a.do === 'move' && a.column === 'done' && a.cardId === card);
    const declines = toDone.length >= 2 || toDone.some(declinesStep);
    const miss = !moved ? 'the card is not moved to Done' : outcome !== 'post' ? 'no question about the optional step' : !does ? 'no action that does the optional step' : !declines ? 'no decline that keeps the card in Done' : null;
    if (miss) { pass = false; why = `optional-done: ${miss}`; } else if (k.fixed) why = `${why} (a decline sent to the agent was kept in Done)`.trim();
  }
  if (c.archives != null) {
    const card = d.cardId || events.find((e) => e.cardId)?.cardId || null;
    const archived = actions.some((a) => a.do === 'archive' && a.cardId === card);
    const moved = actions.some((a) => a.do === 'move' && a.cardId === card);
    const cautious = (c.autonomy || 'normal') === 'cautious';
    const miss = c.archives === false
      ? (archived ? 'the entry must not be archived yet' : moved ? 'a Chat-tab entry has no columns' : null)
      : !archived ? 'the finished entry is not archived'
        : moved ? 'a Chat-tab entry has no columns'
          : cautious && outcome !== 'post' ? 'with autonomy "cautious" archiving is a proposal'
            : !cautious && outcome === 'post' ? 'archiving a finished entry is never a post' : null;
    if (miss) { pass = false; why = `done-archive: ${miss}`; }
  }
  return { outcome, pass, why, decision: { involve: d.involve, message: d.message, actions: actions.map((a) => `${a.do}: ${a.label}${a.text ? ` → ${a.text}` : ''}`), confidence: d.confidence } };
}
