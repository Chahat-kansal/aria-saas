// LIVE-REPAIR-2 — the two rules both senders of `aria_scheduled_reports` must agree on.
//
// Two jobs read that table: the deliverable-aware one (api/crons/aria-intelligence, run from
// cron/dispatch/h08) and the generic one (lib/reports/send-scheduled-reports, run from h20).
// Before this file they shared nothing, so:
//   - a "weekly" deliverable would have been generated and emailed EVERY DAY, because the
//     deliverable-aware job never read `frequency`; and
//   - the generic job would have emailed a generic sales PDF for a deliverable row as well.
// Neither happened only because no deliverable schedule could be saved at all (the route refused
// every one — see api/aria/intelligence/schedules).

export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly'

/** The stored value, or null when it is not one of the three the senders understand. */
export function normalizeFrequency(raw: unknown): ScheduleFrequency | null {
  if (typeof raw !== 'string') return null
  const f = raw.trim().toLowerCase()
  return f === 'daily' || f === 'weekly' || f === 'monthly' ? f : null
}

const DAY_MS = 86_400_000

/**
 * Has enough time passed since the last send for this frequency?
 *
 * Half a day of slack on purpose: a daily cron does not start at the same millisecond each day,
 * and "exactly 7 days" compared against a run that began two seconds earlier than last week's
 * would read as 6.99998 days, skip, and turn weekly into every eight days.
 *
 * `daily` (and any value that is not weekly / monthly) is always due here — the senders keep
 * their own "already sent today" check for that.
 */
export function isDueByFrequency(frequency: unknown, lastSentAt: string | Date | null | undefined, now: Date): boolean {
  const f = normalizeFrequency(frequency)
  if (f !== 'weekly' && f !== 'monthly') return true
  if (!lastSentAt) return true
  const last = lastSentAt instanceof Date ? lastSentAt : new Date(String(lastSentAt))
  if (Number.isNaN(last.getTime())) return true
  const days = (now.getTime() - last.getTime()) / DAY_MS
  return f === 'weekly' ? days >= 6.5 : days >= 27.5
}

/** A deliverable schedule belongs to the deliverable-aware sender and to no other. */
export function isDeliverableSchedule(reportType: unknown): boolean {
  return String(reportType ?? '') === 'deliverable'
}

/** TEAM-3 — a staff report (lib/staff/report-store.ts) is built and sent by api/crons/aria-intelligence only. */
export const STAFF_REPORT = 'staff_report'

/** BRAIN-8: `artifact_id` (additive) — a scheduled artifact is REFRESHED (same design, today's figures). */
export type DeliverableSpec = { task_prompt: string; output_kind?: string; artifact_id?: string }

/**
 * What the route stores for a deliverable schedule. Returns null when there is nothing a sender
 * could run — a deliverable with no task is a schedule that can never produce anything.
 */
export function readDeliverableSpec(raw: unknown): DeliverableSpec | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const spec = raw as Record<string, unknown>
  const task = typeof spec.task_prompt === 'string' ? spec.task_prompt.trim() : ''
  if (!task) return null
  const out: DeliverableSpec = { task_prompt: task.slice(0, 500) }
  if (typeof spec.output_kind === 'string' && spec.output_kind.trim()) out.output_kind = spec.output_kind.trim()
  if (typeof spec.artifact_id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(spec.artifact_id)) out.artifact_id = spec.artifact_id
  return out
}
