import { zoneAbbreviation } from '@/lib/date-au'

// FIX-HONESTY-1 — say when a UTC cron runs, the way an owner would say it, in the VENUE's clock.
//
// Live bug (phone audit, 20 Dec 2026): Settings › Reports printed "Cron: every Monday at 10 PM AEST
// (0 22 * * 0)". Raw cron syntax shown to an owner, and wrong: the expression is UTC, so it fires
// Sunday 22:00 UTC, which is Monday 9:00 am in Melbourne in summer (AEDT) and 8:00 am in winter
// (AEST). A fixed label cannot be right all year; it is computed from the expression and the zone,
// for the NEXT run, so daylight saving is applied to the date it actually fires on.
//
// Handles the shape this repo uses for weekly/daily jobs: "M H * * D" or "M H * * *" with numeric
// fields (Vercel crons and the dispatcher gates are UTC). Anything else returns null — unknown is
// said as unknown, never guessed.

/**
 * The weekly report's real schedule: dispatched from /api/cron/dispatch/h22 (22:00 UTC) with gate
 * onUTCDay(0). describe-schedule.test.ts pins this constant to that dispatcher entry, so the label
 * on Settings › Reports cannot drift from when the job actually runs.
 */
export const WEEKLY_REPORT_UTC_CRON = '0 22 * * 0'

/**
 * FIX-SWEEP-B — the other owner-facing schedules that UI copy states as a fixed "AEST" time. Each is pinned
 * by describe-schedule.test.ts to the dispatcher entry that really runs it (vercel.json: /api/cron/dispatch/hNN
 * at NN:00 UTC daily).
 *   council-session          → h20 (20:00 UTC: 7:00 am AEDT / 6:00 am AEST)
 *   xero-auto-sync           → h01 (01:00 UTC: 12:00 pm AEDT / 11:00 am AEST)
 *   send-scheduled-reports   → h20 (once a day; a report goes out on the first run after its next_send_at)
 */
export const COUNCIL_UTC_CRON = '0 20 * * *'
export const XERO_AUTO_SYNC_UTC_CRON = '0 1 * * *'
export const SCHEDULED_REPORTS_UTC_CRON = '0 20 * * *'

export interface CronDescription {
  /** e.g. "Mondays at 9:00 am AEDT" or "Every day at 9:00 am AEDT" */
  text: string
  /** The next run as a true UTC instant. */
  nextRunIso: string
}

export function nextUtcCronRun(expr: string, from: Date = new Date()): Date | null {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) return null
  const [mi, h, dom, mon, dow] = f
  if (!/^\d+$/.test(mi) || !/^\d+$/.test(h) || dom !== '*' || mon !== '*') return null
  if (dow !== '*' && !/^[0-7]$/.test(dow)) return null
  const minute = Number(mi), hour = Number(h)
  if (minute > 59 || hour > 23) return null
  const wantDow = dow === '*' ? null : Number(dow) % 7
  for (let i = 0; i <= 8; i++) {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + i, hour, minute, 0))
    if (d.getTime() <= from.getTime()) continue
    if (wantDow === null || d.getUTCDay() === wantDow) return d
  }
  return null
}

export function describeUtcCron(expr: string, tz?: string | null, from: Date = new Date()): CronDescription | null {
  const next = nextUtcCronRun(expr, from)
  if (!next) return null
  const zone = tz || 'Australia/Melbourne'
  const weekly = expr.trim().split(/\s+/)[4] !== '*'
  const weekday = new Intl.DateTimeFormat('en-AU', { timeZone: zone, weekday: 'long' }).format(next)
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(next).replace(/\s?(am|pm)$/i, ' $1').toLowerCase()
  const label = zoneAbbreviation(zone, next)
  return {
    text: (weekly ? weekday + 's' : 'Every day') + ' at ' + time + ' ' + label,
    nextRunIso: next.toISOString(),
  }
}
