import { businessNow, zoneAbbreviation, zoneOffsetMinutes, addDaysYmd, ymdDiffDays } from '@/lib/date-au'
import { greetingForHour, type Greeting } from '@/lib/greeting'
import { AU_HOLIDAYS_2026 } from '@/lib/external-apis'
import { auPublicHolidaysFor, normaliseAuState } from '@/lib/au-public-holidays'

// BRAIN-QUALITY-3 PHASE 2 — THE VENUE CLOCK, as a FACT for prompts.
//
// Live bugs (19 Dec 2026, Melbourne, a Saturday): the Daily Brief said "A Saturday with zero revenue
// 4 days before Christmas" (it was 6), and Ask Aria wrote "Last sync: today at 05:01 AEST" (December
// is AEDT). Both are arithmetic and labelling the model was left to do itself from a UTC timestamp
// and prompt text that literally said "AEST". RULE 19: hand it the computed fact instead — the
// venue's local date, weekday, time, the correct zone label, and days-until for the dates that
// matter to trade, all computed here in code.
//
// No new date algorithm: every calendar answer comes from date-au (businessNow / addDaysYmd /
// zoneAbbreviation) and the greeting from lib/greeting — this module only assembles them.

/** Fixed-date occasions, projected into any year — AU_HOLIDAYS_2026 only covers 2026. */
const FIXED_OCCASIONS: Array<{ name: string; md: string }> = [
  { name: "New Year's Day", md: '01-01' },
  { name: 'Australia Day', md: '01-26' },
  { name: 'ANZAC Day', md: '04-25' },
  { name: 'Christmas Eve', md: '12-24' },
  { name: 'Christmas Day', md: '12-25' },
  { name: 'Boxing Day', md: '12-26' },
  { name: "New Year's Eve", md: '12-31' },
]

export interface UpcomingDate { name: string; date: string; days_until: number }

export interface VenueClock {
  local_date: string
  day_name: string
  local_time: string
  timezone: string
  /** "AEDT" / "AEST" / "AWST" … — correct for the date, never hard-coded. */
  tz_label: string
  /** e.g. "+11:00" */
  utc_offset: string
  greeting: Greeting
  /** Within the next `horizonDays`, soonest first. days_until is whole venue-calendar days. */
  upcoming_dates: UpcomingDate[]
}

/** Pure: upcoming trading occasions from `today` (YYYY-MM-DD), within `horizonDays`. */
export function upcomingOccasions(today: string, state = 'VIC', horizonDays = 21): UpcomingDate[] {
  const year = Number(today.slice(0, 4))
  const seen = new Set<string>()
  const out: UpcomingDate[] = []
  const add = (name: string, date: string) => {
    const key = name + '|' + date
    if (seen.has(key)) return
    seen.add(key)
    const d = ymdDiffDays(today, date)
    if (d >= 0 && d <= horizonDays) out.push({ name, date, days_until: d })
  }
  for (const y of [year, year + 1]) for (const o of FIXED_OCCASIONS) add(o.name, `${y}-${o.md}`)
  for (const h of AU_HOLIDAYS_2026) {
    if (h.states.includes('ALL') || h.states.includes(state)) add(h.name, h.date)
  }
  // FIX-MONEY-1 — the official per-state public holidays (2026–2027 every state, 2028 VIC), so the
  // venue clock no longer goes blind on substitute days, Easter and state holidays after 2026. A
  // date already named above is not repeated under a second spelling (ANZAC/Anzac, Queen's/King's).
  const st = normaliseAuState(state)
  if (st) {
    const taken = new Set(out.map(o => o.date))
    for (const h of auPublicHolidaysFor(st)) if (!taken.has(h.date)) add(h.name, h.date)
  }
  return out.sort((a, b) => a.days_until - b.days_until || a.name.localeCompare(b.name))
}

export function venueClock(tz?: string | null, at: Date = new Date(), state = 'VIC'): VenueClock {
  const now = businessNow(tz, at)
  const off = zoneOffsetMinutes(now.timezone, at)
  const sign = off >= 0 ? '+' : '-'
  const utc_offset = `${sign}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`
  const hour = Number(new Intl.DateTimeFormat('en-AU', { timeZone: now.timezone, hour: 'numeric', hourCycle: 'h23' }).format(at)) % 24
  return {
    local_date: now.date,
    day_name: now.dayName,
    local_time: now.time,
    timezone: now.timezone,
    tz_label: zoneAbbreviation(now.timezone, at),
    utc_offset,
    greeting: greetingForHour(hour),
    upcoming_dates: upcomingOccasions(now.date, state),
  }
}

/**
 * An instant, said the way an owner says it, in the VENUE's clock with the correct label:
 * "today at 5:01 pm AEDT", "yesterday at 9:12 am AEDT", "Tue 16 Dec at 2:40 pm AEDT".
 * null in → null out (unknown stays unknown).
 */
export function formatVenueInstant(iso: string | null | undefined, tz?: string | null, now: Date = new Date()): string | null {
  if (!iso) return null
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  const t = businessNow(tz, at)
  const today = businessNow(tz, now).date
  const label = zoneAbbreviation(t.timezone, at)
  let day: string
  if (t.date === today) day = 'today'
  else if (t.date === addDaysYmd(today, -1)) day = 'yesterday'
  else day = new Intl.DateTimeFormat('en-AU', { timeZone: t.timezone, weekday: 'short', day: 'numeric', month: 'short' }).format(at).replace(',', '')
  return `${day} at ${t.time} ${label}`
}

/**
 * ASK-MOBILE-3 (C) — names whose day count must always be in the line when they fall inside the
 * horizon. A live council answer said "Christmas trading kicks in (5 days away)" and "Christmas
 * (6 days)" in the same reply: the old line stopped at four occasions, so the model was left to
 * work some counts out itself. RULE 19: hand it every count it might say, never a cap.
 */
export const TRADE_PEAK_NAMES = ['Christmas Eve', 'Christmas Day', 'Boxing Day', "New Year's Eve", "New Year's Day"] as const

/** One plain line for a prompt. Every number in it was computed above, not by the model. */
export function venueClockLine(c: VenueClock): string {
  const peak = new Set<string>(TRADE_PEAK_NAMES)
  // the four soonest occasions as before, plus EVERY trade-peak date in the horizon
  const picked = c.upcoming_dates.filter((u, i) => i < 4 || peak.has(u.name))
  const occ = picked
    .map(u => `${u.name} ${u.days_until === 0 ? 'is today' : u.days_until === 1 ? 'is tomorrow' : `is in ${u.days_until} days`} (${u.date})`)
  return `Venue local time: ${c.day_name} ${c.local_date}, ${c.local_time} ${c.tz_label} (UTC${c.utc_offset}, ${c.timezone}).`
    + (occ.length
      ? ` Upcoming: ${occ.join('; ')}. These day counts are computed — quote them exactly and never work one out yourself; "Christmas" on its own means Christmas Day.`
      : '')
}
