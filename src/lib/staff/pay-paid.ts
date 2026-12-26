/**
 * TEAM-8 (bar 17) — when a pay run was really paid. Approving a run works out the money; it does not move any. Until a person says the money
 * has gone, a pay slip says it has not been marked as paid.
 *
 * The day is one line in the run's own notes ("Marked as paid on 2027-02-12"), which every reader uses, and since 26 Dec 2026 it is also kept in
 * payroll_runs.paid_on with who said so and when, so it can be searched and outlives an edit of the notes.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from './schedule-week'

const LINE = /^Marked as paid on (\d{4}-\d{2}-\d{2})$/
const linesOf = (notes: unknown) => String(notes ?? '').split('\n')
export const paidOn = (notes: unknown): string | null => linesOf(notes).map(l => l.match(LINE)?.[1]).filter((x): x is string => !!x).pop() ?? null
export const withPaid = (notes: unknown, on: string): string => [...linesOf(notes).filter(l => l && !LINE.test(l)), `Marked as paid on ${on}`].join('\n')

/** null = done. The route has checked who is asking. */
export async function markPaid(businessId: string, runId: string, on: string, now = new Date(), by: string | null = null): Promise<{ error: string; status: number } | null> {
  const today = venueToday(await resolveBusinessTimezone(businessId), now)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on))) return { error: 'Pick the day it was paid.', status: 400 }
  if (on > today) return { error: 'That day has not come yet. Mark it once the money has gone.', status: 400 }
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('id,status,period_start,notes').eq('id', runId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'That pay run was not found.', status: 404 }
  const run = data as { status: string; period_start: string; notes: string | null }
  if (run.status !== 'approved') return { error: 'Approve the pay run first.', status: 409 }
  if (on < run.period_start.slice(0, 10)) return { error: 'That is before the first day of this pay.', status: 400 }
  const { data: done, error: e } = await supabaseAdmin.from('payroll_runs').update({ notes: withPaid(run.notes, on), paid_on: on, paid_marked_by: by, paid_marked_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', runId).eq('business_id', businessId).eq('status', 'approved').select('id')
  return e ? { error: e.message, status: 500 } : (done ?? []).length ? null : { error: 'That pay run has just changed. Reload and try again.', status: 409 }
}
