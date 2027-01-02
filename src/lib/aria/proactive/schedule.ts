import { businessNow, resolveTimezone } from '@/lib/date-au'

/**
 * PARITY-12 P2 — "/schedule": a cadence said in chat becomes a standing job in the venue's timezone.
 *
 * STORAGE IS THE EXISTING ONE. `aria_user_tasks.schedule` (text) already holds `mon_07:00` and
 * `quarterly` (owner-app/jobs.ts). This adds three shapes beside them, never replacing them:
 *   daily_HH:MM · weekdays_HH:MM (Mon–Fri) · monthly_DD_HH:MM (DD 01–28)
 * and the due check becomes HOUR-aware and VENUE-local (it was UTC-day-level, which ran "Monday 7am" at
 * Monday 5pm Melbourne — the h06 UTC dispatcher). The time is the venue's wall clock: "7am" in Perth is
 * 7am in Perth, and DST is the zone's business, not an offset's.
 *
 * Pure apart from reading the zone rail. No model call ($0).
 */

export type ScheduleKind = 'report' | 'prepared_draft'
export type DraftKind = 'supplier_order' | 'roster' | 'review_replies' | 'invoice_chase' | 'other'

export interface ParsedSchedule {
  schedule: string
  /** "every Monday at 7am" — the owner-facing read-back. */
  label: string
  kind: ScheduleKind
  draft: DraftKind | null
  /** The work itself, with the cadence words removed ("send me takings vs last week"). */
  task: string
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_RE = /\b(sun|mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?)(day)?s?\b/i

const CADENCE_RE = /\b(every|each)\s+(day|morning|night|evening|week|weekday|month|(sun|mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?)(day)?)\b|\b(daily|weekly|monthly|nightly|on weekdays|weekdays at|on (sun|mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?)days)\b|\b(first|1st) of (the|every) month\b/i
const DOING_RE = /\b(send|email|text|sms|message|remind|draft|prepare|give me|show me|tell me|report|summar\w*|check|compare|get .* ready|put together|run|do)\b/i
const QUESTION_LEAD = /^\s*(how (much|many)|what (did|was|were|is)|did i|do i|when (did|do)|why|which)\b/i

/** Parse "7am", "7:30 pm", "19:00", "at 7", "morning". Returns minutes past midnight, or null. */
export function parseClock(s: string): number | null {
  const m = s.match(/\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i)
  if (m) {
    let h = Number(m[1]) % 12
    if (/p/i.test(m[3])) h += 12
    const min = Number(m[2] ?? 0)
    if (h > 23 || min > 59) return null
    return h * 60 + min
  }
  const h24 = s.match(/\b(?:at\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)\b/)
  if (h24) return Number(h24[1]) * 60 + Number(h24[2])
  const bare = s.match(/\bat\s+(\d{1,2})\b(?!\s*(?:%|days?|weeks?|items?|units?))/i)
  if (bare) {
    const n = Number(bare[1])
    if (n >= 1 && n <= 12) {
      // A café's "at 7" is the morning; "at 3" is the afternoon. 12 is noon.
      const h = n === 12 ? 12 : n <= 5 ? n + 12 : n
      return h * 60
    }
  }
  if (/\b(lunch|midday|noon)\b/i.test(s)) return 12 * 60
  if (/\b(evening|after close|end of (the )?day)\b/i.test(s)) return 18 * 60
  if (/\b(night|nightly|tonight)\b/i.test(s)) return 20 * 60
  if (/\b(morning|before (we )?open)\b/i.test(s)) return 7 * 60
  return null
}

const hhmm = (min: number) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')
function clockLabel(min: number): string {
  const h = Math.floor(min / 60), m = min % 60
  return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm')
}

function dayIndex(word: string): number {
  const w = word.toLowerCase().slice(0, 3)
  return DAYS.indexOf(w as (typeof DAYS)[number])
}

function draftKind(s: string): DraftKind | null {
  if (!/\b(draft|prepare|get .* ready|put together|line up)\b/i.test(s)) return null
  if (/\b(supplier|re-?order|purchase order|\bpo\b|stock order|order)\b/i.test(s)) return 'supplier_order'
  if (/\b(roster|shifts?)\b/i.test(s)) return 'roster'
  if (/\breview\b/i.test(s)) return 'review_replies'
  if (/\binvoice/i.test(s)) return 'invoice_chase'
  return 'other'
}

/**
 * A recurring request, or null. Questions ("how much did I make every Monday?") are not requests; a
 * cadence alone is not a request; "fortnightly" is not supported and returns null rather than a wrong
 * cadence.
 */
export function parseScheduleRequest(message: string): ParsedSchedule | null {
  const s = message.trim()
  if (s.length < 8 || s.length > 400) return null
  if (QUESTION_LEAD.test(s)) return null
  if (/\bfortnight(ly)?\b|\bevery (other|second|2nd) /i.test(s)) return null
  if (!CADENCE_RE.test(s) || !DOING_RE.test(s)) return null

  const clock = parseClock(s) ?? 7 * 60
  const t = hhmm(clock)
  let schedule: string
  let label: string
  const monthDay = s.match(/\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)? of (?:the|every|each) month\b/i)
  const day = s.match(DAY_RE)
  if (/\b(first|1st) of (the|every) month\b|\bevery month\b|\bmonthly\b/i.test(s) || monthDay) {
    const dd = monthDay ? Number(monthDay[1]) : 1
    if (dd < 1 || dd > 28) return null
    schedule = 'monthly_' + String(dd).padStart(2, '0') + '_' + t
    label = 'on the ' + ordinal(dd) + ' of every month at ' + clockLabel(clock)
  } else if (/\bweekdays?\b/i.test(s)) {
    schedule = 'weekdays_' + t
    label = 'every weekday at ' + clockLabel(clock)
  } else if (day && !/\bevery day\b/i.test(s)) {
    const di = dayIndex(day[1])
    if (di < 0) return null
    schedule = DAYS[di] + '_' + t
    label = 'every ' + DAY_FULL[di] + ' at ' + clockLabel(clock)
  } else if (/\b(every|each)\s+week\b|\bweekly\b/i.test(s)) {
    schedule = 'mon_' + t
    label = 'every Monday at ' + clockLabel(clock)
  } else {
    schedule = 'daily_' + t
    label = 'every day at ' + clockLabel(clock)
  }

  const draft = draftKind(s)
  const task = s
    .replace(/\b(every|each)\s+(day|morning|night|evening|week|weekday|month|\w+day)\b/gi, '')
    .replace(/\b(daily|weekly|monthly|nightly|on weekdays)\b/gi, '')
    .replace(/\b(?:at\s+)?\d{1,2}(?:[:.]\d{2})?\s*(am|pm)\b/gi, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '')
  return { schedule, label, kind: draft ? 'prepared_draft' : 'report', draft, task: task || s }
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

/** M45 — started by something happening, not a clock. Never due by time (isScheduleDueNow); agents/events.ts looks for them. */
export const EVENT_WORDS: Record<string, string> = { on_low_stock: 'When something runs low', on_new_review: 'When a new review comes in', on_supplier_bill: 'When a supplier bill arrives', on_missed_clock_in: 'When someone has not clocked in' }

/** Owner-facing label for any stored schedule (old shapes included). */
export function describeSchedule(schedule: string | null): string {
  if (!schedule) return ''
  if (schedule === 'quarterly') return 'Quarterly'
  if (schedule in EVENT_WORDS) return EVENT_WORDS[schedule]
  let m = schedule.match(/^(daily|weekdays)_(\d{2}):(\d{2})$/)
  if (m) return (m[1] === 'daily' ? 'Every day ' : 'Weekdays ') + clockLabel(Number(m[2]) * 60 + Number(m[3]))
  m = schedule.match(/^monthly_(\d{2})_(\d{2}):(\d{2})$/)
  if (m) return ordinal(Number(m[1])) + ' of the month ' + clockLabel(Number(m[2]) * 60 + Number(m[3]))
  m = schedule.match(/^([a-z]{3})_(\d{2}):(\d{2})$/)
  if (m) { const di = dayIndex(m[1]); return (di >= 0 ? DAY_FULL[di] : m[1]) + ' ' + clockLabel(Number(m[2]) * 60 + Number(m[3])) }
  return schedule
}

/** The venue's wall clock: date, weekday (0 Sun), minutes past midnight. */
export function venueClock(tz: string | null | undefined, now: Date): { date: string; weekday: number; minutes: number; dayOfMonth: number; month: number } {
  const zone = resolveTimezone(null, tz ?? null)
  const bn = businessNow(zone, now)
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const hour = Number(parts.find(p => p.type === 'hour')?.value ?? 0) % 24
  const minute = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  return {
    date: bn.date, weekday: dayIndex(bn.dayShort), minutes: hour * 60 + minute,
    dayOfMonth: Number(bn.date.slice(8, 10)), month: Number(bn.date.slice(5, 7)) - 1,
  }
}

/**
 * Due NOW in the venue's zone: the right day, at or after the stated time, and not already run on this
 * venue-local date. Ticks are hourly, so a 7:00 job fires on the first tick at/after 7am local.
 */
export function isScheduleDueNow(job: { schedule: string | null; enabled: boolean; last_run_at: string | null }, tz: string | null | undefined, now = new Date()): boolean {
  if (!job.enabled || !job.schedule) return false
  const c = venueClock(tz, now)
  if (job.last_run_at && venueClock(tz, new Date(job.last_run_at)).date === c.date) return false
  if (job.schedule === 'quarterly') return c.dayOfMonth === 1 && [0, 3, 6, 9].includes(c.month) && c.minutes >= 7 * 60
  let at: number
  let dayOk: boolean
  let m = job.schedule.match(/^(daily|weekdays)_(\d{2}):(\d{2})$/)
  if (m) {
    at = Number(m[2]) * 60 + Number(m[3])
    dayOk = m[1] === 'daily' || (c.weekday >= 1 && c.weekday <= 5)
  } else if ((m = job.schedule.match(/^monthly_(\d{2})_(\d{2}):(\d{2})$/))) {
    at = Number(m[2]) * 60 + Number(m[3])
    dayOk = c.dayOfMonth === Number(m[1])
  } else if ((m = job.schedule.match(/^([a-z]{3})_(\d{2}):(\d{2})$/))) {
    at = Number(m[2]) * 60 + Number(m[3])
    dayOk = c.weekday === dayIndex(m[1])
  } else return false
  return dayOk && c.minutes >= at
}

/** PARITY-12 P3 — inside the owner's quiet window (venue wall clock)? Handles windows that cross midnight. */
export function inQuietHours(q: { start: number; end: number }, tz: string | null, now: Date): boolean {
  if (q.start === q.end) return false
  const h = Math.floor(venueClock(tz, now).minutes / 60)
  return q.start > q.end ? (h >= q.start || h < q.end) : (h >= q.start && h < q.end)
}
