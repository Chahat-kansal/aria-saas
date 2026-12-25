/**
 * TEAM-7 job 8 — hours are paid once, kept by the database as well as by the code (payroll-once.ts).
 *
 * At approval, and only then, each timesheet on the run is marked with the run that pays it: `payroll_run_id` goes from empty
 * to this run in ONE statement that only touches rows still empty. Two approvals at the same instant cannot both win a row, so
 * the second finds it taken and is refused before anybody's year-to-date moves. Corrections are marked the same way
 * (pay_corrections.paid_in_run_id). Empty = not paid yet. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

const CHUNK = 100
const MARK = { pos_timesheets: 'payroll_run_id', pay_corrections: 'paid_in_run_id' } as const
type Table = keyof typeof MARK
export const correctionIdsOf = (lineItems: unknown): string[] => [...new Set((Array.isArray(lineItems) ? lineItems : []).flatMap(l => ((l as { correction_items?: Array<{ id?: string }> } | null)?.correction_items ?? []).map(c => String(c.id))))]

/** Marks every id for this run. null = all are this run's now. Otherwise the sentence, and nothing is left marked by this call. */
export async function claim(table: Table, businessId: string, runId: string, ids: string[]): Promise<{ words: string; status: number } | null> {
  const col = MARK[table], thing = table === 'pos_timesheets' ? 'timesheet' : 'correction'
  for (let i = 0; i < ids.length; i += CHUNK) {
    const some = ids.slice(i, i + CHUNK)
    const { error } = await supabaseAdmin.from(table).update({ [col]: runId }).eq('business_id', businessId).in('id', some).is(col, null).select('id')
    if (error) { await release(table, businessId, runId); return { words: `This pay run was not approved: its ${thing}s could not be marked as paid (${error.message}). Try again.`, status: 500 } }
    // Read back what is this run's, rather than trusting the count: a second try after a dropped connection finds them already marked.
    const { data, error: readErr } = await supabaseAdmin.from(table).select('id').eq('business_id', businessId).eq(col, runId).in('id', some)
    const mine = new Set(((data ?? []) as Array<{ id: string }>).map(r => String(r.id))), missing = some.filter(id => !mine.has(id)).length
    if (readErr || missing) {
      await release(table, businessId, runId)
      if (readErr) return { words: `This pay run was not approved: ${readErr.message}. Try again.`, status: 500 }
      return { words: `This pay run cannot be approved: ${missing} ${thing}${missing === 1 ? '' : 's'} on it ${missing === 1 ? 'has' : 'have'} already been paid in another pay run, or ${missing === 1 ? 'is' : 'are'} no longer there. Each is only paid once. Cancel this one and make the pay run again.`, status: 409 }
    }
  }
  return null
}

/** Takes this run's marks off again. Only ever called for a run that did not end up approved. */
export async function release(table: Table, businessId: string, runId: string): Promise<string | null> {
  // The same run approved by another request a moment ago (two taps) keeps its marks.
  const { data: run, error: runErr } = await supabaseAdmin.from('payroll_runs').select('status').eq('id', runId).limit(1).maybeSingle()
  if (runErr) return runErr.message
  if (String((run as { status?: string } | null)?.status) === 'approved') return null
  const { error } = await supabaseAdmin.from(table).update({ [MARK[table]]: null }).eq('business_id', businessId).eq(MARK[table], runId)
  if (error) console.error(`[payroll-claim] marks on ${table} could not be taken off run ${runId}:`, error.message)
  return error?.message ?? null
}
