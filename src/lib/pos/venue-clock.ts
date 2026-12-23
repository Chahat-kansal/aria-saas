import { businessToday, resolveTimezone } from '@/lib/date-au'

/**
 * POS-1 — what the clock on the shop's wall says. The server runs on UTC: a 5pm to 7pm happy hour asked
 * `getHours()` and ran from 3am (4am in summer). Every "is it on now?" for a price or an offer asks here.
 */
export interface VenueClock { /** 0 = Sunday */ dow: number; hour: number; minute: number; hhmm: string; /** YYYY-MM-DD */ date: string }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function venueClock(timezone?: string | null, at: Date = new Date()): VenueClock {
  const tz = resolveTimezone(null, timezone)
  // h23, not hour12:false: that one can write midnight as 24:00.
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map(p => [p.type, p.value]))
  const hour = Number(parts.hour), minute = Number(parts.minute)
  return { dow: Math.max(0, DAYS.indexOf(String(parts.weekday).slice(0, 3))), hour, minute, hhmm: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, date: businessToday(tz, at) }
}

const mins = (t: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''))
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * Is the clock inside start–end on one of these days? The end minute is out: 5pm to 7pm stops at 7pm.
 * A window over midnight (10pm to 2am) belongs to the day it STARTED on, so Friday's runs into Saturday.
 */
export function inWindow(clock: Pick<VenueClock, 'dow' | 'hour' | 'minute'>, days: number[] | null | undefined, start: string | null | undefined, end: string | null | undefined): boolean {
  const s = mins(start), e = mins(end), now = clock.hour * 60 + clock.minute
  const on = (d: number) => !days?.length || days.includes(d)
  if (s === null || e === null || s === e) return on(clock.dow)
  if (s < e) return on(clock.dow) && now >= s && now < e
  return (on(clock.dow) && now >= s) || (on((clock.dow + 6) % 7) && now < e)
}
