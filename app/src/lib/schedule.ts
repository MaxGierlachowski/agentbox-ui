type Translate = (key: string, vars?: Record<string, string | number>) => string

const pad = (n: number) => String(n).padStart(2, '0')
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
// 4 January 2026 is a Sunday.
export const weekday = (n: number, locale: string, style: 'long' | 'short' = 'long') => new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2026, 0, 4 + n))

/** Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0]
type Plan = { repeat: 'daily' | 'weekdays' | 'weekly' | 'monthly'; time: string; day?: number; days?: number[] }
export const daysOf = ({ day = 1, days }: Pick<Plan, 'day' | 'days'>) => (days?.length ? WEEK.filter((d) => days.includes(d)) : [day])
/** When a routine of the box runs: "Mo, Mi um 08:30". */
export function planText(plan: Plan, t: Translate, locale: string) {
  const { repeat, time } = plan
  if (repeat === 'daily') return t('Täglich um {time}', { time })
  if (repeat === 'weekdays') return t('Werktags um {time}', { time })
  if (repeat === 'monthly') return t('Am {day}. im Monat um {time}', { day: 1, time })
  return t('{days} um {time}', { days: daysOf(plan).map((d) => weekday(d, locale, 'short')).join(', '), time })
}

/** A cron expression in words where it is a common one ("Werktags um 08:00"), everything else as it is. */
export function scheduleText(schedule: string | null, t: Translate, locale: string) {
  const [minute, hour, day, month, dow, more] = (schedule || '').trim().split(/\s+/)
  if (!schedule || !dow || more || month !== '*') return schedule
  const every = minute.match(/^\*\/(\d+)$/)
  if (every && hour === '*' && day === '*' && dow === '*') return t('Alle {n} Minuten', { n: every[1] })
  if (!/^\d+$/.test(minute)) return schedule
  if (minute === '0' && hour === '*' && day === '*' && dow === '*') return t('Jede Stunde')
  if (!/^\d+$/.test(hour)) return schedule
  const time = `${pad(Number(hour))}:${pad(Number(minute))}`
  if (day !== '*') return dow === '*' && /^\d+$/.test(day) ? t('Am {day}. im Monat um {time}', { day, time }) : schedule
  if (dow === '*') return t('Täglich um {time}', { time })
  if (/^(1-5|MON-FRI)$/i.test(dow)) return t('Werktags um {time}', { time })
  const n = /^[0-7]$/.test(dow) ? Number(dow) % 7 : WEEKDAYS.indexOf(dow.toUpperCase())
  return n < 0 ? schedule : t('Jeden {day} um {time}', { day: weekday(n, locale), time })
}
