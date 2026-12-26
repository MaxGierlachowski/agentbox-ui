// Same texts as the web UI: German source strings are the keys, English (shared/i18n-en.ts) the translation.
import { EN } from '@shared/i18n-en'

export type Lang = 'de' | 'en'
export const deviceLocale = (() => { try { return Intl.DateTimeFormat().resolvedOptions().locale || 'en' } catch { return 'en' } })()
export const lang: Lang = deviceLocale.toLowerCase().startsWith('de') ? 'de' : 'en'
// The page is built once for both: a screen reader picks its voice by this.
if (typeof document !== 'undefined') document.documentElement.lang = lang

export function t(key: string, vars: Record<string, string | number> = {}) {
  // A missing key (e.g. a lookup for a value the app does not know yet) must not take the screen down.
  if (typeof key !== 'string') return ''
  // "Weiter@@tour": the same German word with its own translation where it means something else ("Next", not "Continuing").
  const de = key.includes('@@') ? key.slice(0, key.indexOf('@@')) : key
  const s = lang === 'de' ? de : (EN[key] ?? de)
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
}

export function relTime(ts?: number) {
  if (!ts) return ''
  const d = Date.now() / 1000 - ts
  if (d < 60) return t('gerade')
  if (d < 3600) return `${Math.floor(d / 60)} min`
  if (d < 86400) return `${Math.floor(d / 3600)} h`
  return SHORT_DATE.format(ts * 1000)
}
// Created once: toLocale…String builds a new formatter on every call (once per message in a long thread).
export const LOCALE = lang === 'de' ? 'de-DE' : 'en-GB'
const SHORT_DATE = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit' })
const CLOCK = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'short', timeStyle: 'short' })
export const clock = (ts?: number) => (ts ? CLOCK.format(ts * 1000) : '')
const HM = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' })
const WEEKDAY_HM = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
/** The time of day, "14:05" (the Chat tab's messages). */
export const hm = (ts?: number) => (ts ? HM.format(ts * 1000) : '')
const DAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })
const FULL_DATE = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' })
/** A calendar date ("2026-12-24"): "24.12.2026", "24 Dec 2026". */
export const fullDate = (iso: string) => FULL_DATE.format(new Date(iso))
/** A day divider: "Heute", "Gestern", else "Mittwoch, 2. Dezember". */
export function dayLabel(ts: number, nowMs = Date.now()) {
  const d = new Date(ts * 1000)
  const today = new Date(nowMs)
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000)
  return days === 0 ? t('Heute') : days === 1 ? t('Gestern') : DAY.format(d)
}
/** A time ahead: "15:00" today, "morgen 09:00", later "Mi., 09:00". */
export function atTime(ts: number, nowMs = Date.now()) {
  const d = new Date(ts * 1000)
  const today = new Date(nowMs)
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000)
  if (days <= 0) return HM.format(d)
  if (days === 1) return t('morgen {time}', { time: HM.format(d) })
  return WEEKDAY_HM.format(d)
}
/** A snooze pick's time: "18:00" today, else "Mo., 09:00". */
export function pickTime(ts: number, nowMs = Date.now()) {
  const d = new Date(ts * 1000)
  return d.toDateString() === new Date(nowMs).toDateString() ? HM.format(d) : WEEKDAY_HM.format(d)
}
/** A calendar's month heading, "Dezember 2026"; its weekday heads, Monday first ("Mo", "Di" …). */
const MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' })
export const monthLabel = (d: Date) => MONTH.format(d)
const WEEKDAY_SHORT = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' })
export const weekdayHeads = () => Array.from({ length: 7 }, (_, i) => WEEKDAY_SHORT.format(new Date(2024, 0, 1 + i)).replace('.', ''))
/** Time left: "2 h 10 min", "45 min", "< 1 min". */
export function timeLeft(ts: number, nowMs = Date.now()) {
  const m = Math.ceil((ts * 1000 - nowMs) / 60000)
  if (m <= 0) return ''
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h >= 48) return t('{d} Tagen', { d: Math.round(h / 24) })
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}
