// The replay harness of Mat's post policy (ADR 0037): generic cases (test/fixtures/mat-replay.json) run through
// the same prompt, parser and policy as a real run, in a dry run that never posts or acts: the prompt says
// "DRY RUN: no tools", the decision is only printed. `scripts/mat-replay.mjs` runs it against a real model on a
// Hermes gateway; the unit test runs it with canned answers.
//
// What the backend would do with a decision (no model needed): the built-in policy (judge), the freshness check
// (the user wrote in the card after the event), and the user's mute rules.

import { buildPrompt, parseDecision, similar } from './system-bot.mjs';
import { judge } from './mat-policy.mjs';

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

/** The dry-run prompt of a case. */
export function replayPrompt(c, { name = 'Mat', autonomy = 'normal', now = Date.now() } = {}) {
  const { events, context } = materialize(c, now);
  return buildPrompt({ name, autonomy, events, context, rules: (c.mutes || []).map((m) => ({ text: `Do not post about ${m.types.join(', ')} from ${m.group || m.source}.` })), dryRun: true });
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
  const want = String(c.expect).split('|');
  // 'silent' means no post: acting without a post counts too.
  const quiet = ['silent', 'act', 'resolved', 'muted'].includes(outcome);
  let pass = want.includes(outcome) || (want.includes('silent') && quiet);
  if (pass && outcome === 'post') pass = d.actions.length >= 1 && d.actions.length <= 3;
  if (pass && outcome === 'act' && c.expect === 'act') pass = d.actions.length >= 1;
  return { outcome, pass, why, decision: { involve: d.involve, message: d.message, actions: d.actions.map((a) => `${a.do}: ${a.label}`), confidence: d.confidence } };
}
