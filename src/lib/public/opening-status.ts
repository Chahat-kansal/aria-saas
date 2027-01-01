/**
 * EXTERNAL-1 — is the venue open right now, and if not, when next? One answer for every page a customer
 * can open (menu, locations, store, hub). Reads business_hours rows in the VENUE's time zone, never the
 * customer's phone clock. No rows = 'unknown': a page says nothing rather than guess.
 */
import { toAESTWallClock } from '@/lib/date-au'
import { DAY_NAMES, daySpan, formatAuTime, lastNight, normaliseTime, type HoursRow } from '@/lib/trading-hours'

export type OpeningStatus = {
  state: 'open' | 'closed' | 'unknown'
  /** 'Open until 5:00 pm' · 'Closed now, opens 9:00 am' · 'Closed today, opens Monday 9:00 am' · '' */
  label: string
  closesAt: string | null
  /** 0 = Sunday, in the venue's zone */
  today: number
}

const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

export function openingStatus(rows: HoursRow[] | null | undefined, timezone?: string | null, at: Date = new Date()): OpeningStatus {
  const wall = toAESTWallClock(at.toISOString(), timezone)
  const today = wall.getUTCDay()
  const now = wall.getUTCHours() * 60 + wall.getUTCMinutes()
  const hours = (dow: number) => {
    const r = (rows ?? []).find(x => Number(x.day_of_week) === dow)
    if (!r || r.is_closed) return null
    const open = normaliseTime(r.open_time), close = normaliseTime(r.close_time)
    return open && close ? { open, close, ends: daySpan(r)!.close } : null
  }
  if (!(rows ?? []).some(r => r.is_closed || (normaliseTime(r.open_time) && normaliseTime(r.close_time)))) {
    return { state: 'unknown', label: '', closesAt: null, today }
  }
  // A bar at 1 am is still in last night's hours.
  const late = lastNight(rows ?? [], today, now)
  if (late) { const close = normaliseTime(late.row.close_time)!; return { state: 'open', label: 'Open until ' + formatAuTime(close), closesAt: close, today } }
  const t = hours(today)
  if (t && now >= mins(t.open) && now < t.ends) {
    return { state: 'open', label: 'Open until ' + formatAuTime(t.close), closesAt: t.close, today }
  }
  if (t && now < mins(t.open)) return { state: 'closed', label: 'Closed now, opens ' + formatAuTime(t.open), closesAt: null, today }
  const todayKnown = (rows ?? []).some(r => Number(r.day_of_week) === today)
  if (!todayKnown) return { state: 'unknown', label: '', closesAt: null, today }
  const lead = t ? 'Closed now' : 'Closed today'
  for (let i = 1; i <= 7; i++) {
    const d = (today + i) % 7, h = hours(d)
    if (h) return { state: 'closed', label: `${lead}, opens ${i === 1 ? 'tomorrow' : DAY_NAMES[d]} ${formatAuTime(h.open)}`, closesAt: null, today }
  }
  return { state: 'closed', label: lead, closesAt: null, today }
}
