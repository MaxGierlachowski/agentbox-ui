// Snooze's quick picks (ADR 0026), like Gmail's: computed on the device in its own time zone, sent to the
// backend as an absolute time (unix seconds). No runtime imports: node runs this file as it is (tests).

export type SnoozePickId = 'later' | 'tomorrow' | 'week' | 'next-week'
export type SnoozePick = { id: SnoozePickId; at: Date }

const at = (d: Date, days: number, hour: number, minute = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour, minute)

/**
 * Later today: 18:00 before 15:00, else in three hours (on the full hour) while that is still today.
 * Tomorrow 09:00. Later this week: two days on, 09:00, Monday to Wednesday (so Wednesday to Friday).
 * Next week: Monday 09:00. Picks at the same time as an earlier one are left out (Sunday: tomorrow = Monday).
 */
export function snoozePicks(now: Date): SnoozePick[] {
  const out: SnoozePick[] = []
  const later = now.getHours() < 15 ? at(now, 0, 18) : at(now, 0, now.getHours() + 3 + (now.getMinutes() > 0 ? 1 : 0))
  if (later.getDate() === now.getDate() && later.getTime() - now.getTime() >= 30 * 60_000) out.push({ id: 'later', at: later })
  out.push({ id: 'tomorrow', at: at(now, 1, 9) })
  const day = now.getDay() // 0 Sunday … 6 Saturday
  if (day >= 1 && day <= 3) out.push({ id: 'week', at: at(now, 2, 9) })
  out.push({ id: 'next-week', at: at(now, ((8 - day) % 7) || 7, 9) })
  return out.filter((p, i) => out.findIndex((q) => q.at.getTime() === p.at.getTime()) === i)
}

/** "HH:MM" → [hour, minute], or null. */
export function parseClock(s: string): [number, number] | null {
  const m = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/.exec(s)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? [h, min] : null
}
