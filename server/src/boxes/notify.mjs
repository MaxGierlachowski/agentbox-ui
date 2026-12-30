// Pushes about questions of connected boxes. They go to whoever is responsible, never to everybody who may read it.
import { t } from '../i18n.mjs';
import { previewText } from '../notify.mjs';

const urlOf = (q) => `#/boxes/${encodeURIComponent(q.box)}/${encodeURIComponent(q.id)}`;
const event = (q, people, title, text, category = 'approval') => ({
  about: { people }, category, source: 'agentbox', title, body: previewText(text, 160), tag: `box:${q.id}`, url: urlOf(q), ttl: 86400,
});

/** A question for us, or what they added to it. */
export function asked(q, box, people) {
  const last = q.messages.findLast((m) => m.side === 'there');
  const { kind, name } = (last ?? q).from;
  return event(q, people, kind === 'ace' ? t('nBoxAsks', { box: box.name }) : t('nBoxPersonAsks', { name, box: box.name }), last?.text ?? q.text);
}

/** What came back for a question of ours. */
export function cameBack(q, box, people) {
  const m = q.messages.at(-1);
  const names = { name: m.from.name, box: box.name };
  if (m.type === 'text') return event(q, people, t('nBoxAsksBack', names), m.text);
  if (m.type === 'decline') return event(q, people, t('nBoxDeclined', names), q.text, 'done');
  const decided = m.decision && t(m.decision === 'yes' ? 'boxYes' : 'boxNo');
  return event(q, people, t('nBoxAnswered', names), [decided, m.text].filter(Boolean).join(': '), 'done');
}

export const reminder = (q, box, people) => event(q, people, t('nBoxWaits', { box: box.name }), q.text);
