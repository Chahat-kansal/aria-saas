/**
 * TEAM-7 job 8 — the record of every change to a timesheet, in the timesheet_edits table: one row per field changed, with the
 * old value, the new one, who, when and why. Rows are only ever added. Server only.
 *
 * The older history, entries of type 'edit' inside pos_timesheets.allowances, is still written (it lands in the same write as
 * the change, so a change can never be saved with no record at all) and still read. A change that is in both is shown once:
 * the two carry the same moment. What only the table can hold is the record of a timesheet that was removed.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'

export interface EditRow { id?: string; timesheet_id: string | null; staff_member_id: string | null; field: string; old_value: string | null; new_value: string | null; reason: string | null; edited_by_name: string | null; edited_at: string }
export interface Change { field: string; old: unknown; new: unknown }
const text = (v: unknown) => (v == null ? null : String(v))

/** One row per change, all or none. Returns the error in words, or null. */
export async function writeEdits(businessId: string, e: { sheetId: string | null; staffId: string | null; by: string | null; byName: string | null; at: string; reason?: string | null; changes: Change[] }): Promise<string | null> {
  if (!e.changes.length) return null
  const { error } = await supabaseAdmin.from('timesheet_edits').insert(e.changes.map(c => ({
    business_id: businessId, timesheet_id: e.sheetId, staff_member_id: e.staffId, field: c.field, old_value: text(c.old), new_value: text(c.new),
    reason: String(e.reason ?? '').trim().slice(0, 300) || null, edited_by: e.by, edited_by_name: e.byName, edited_at: e.at,
  })))
  if (error) console.error('[timesheet-edits] a change was not written to timesheet_edits:', e.sheetId, error.message)
  return error?.message ?? null
}

export async function readEdits(businessId: string, staffId?: string): Promise<EditRow[]> {
  let q = supabaseAdmin.from('timesheet_edits').select('id,timesheet_id,staff_member_id,field,old_value,new_value,reason,edited_by_name,edited_at').eq('business_id', businessId)
  if (staffId) q = q.eq('staff_member_id', staffId)
  const { data, error } = await allRows<EditRow>(q.order('edited_at').order('id'))
  if (error) throw new Error('timesheet_edits read failed: ' + error.message)
  return (data ?? []) as EditRow[]
}

/** Rows written together (same timesheet, same moment) as one change. */
export function groupEdits(rows: EditRow[]): EditRow[][] {
  const g = new Map<string, EditRow[]>()
  for (const r of rows) { const k = `${r.timesheet_id ?? r.staff_member_id}|${Date.parse(r.edited_at)}`; g.set(k, [...(g.get(k) ?? []), r]) }
  return [...g.values()]
}

/** A group of table rows as the entry historyLines (timesheet-check-load.ts) already puts into words. null = not a timesheet change (a correction, or a removal). */
export function asEntry(rows: EditRow[]): Record<string, unknown> | null {
  const first = rows[0], get = (f: string, side: 'old_value' | 'new_value') => rows.find(r => r.field === f)?.[side] ?? null
  if (rows.some(r => r.field === 'added')) return { type: 'added', at: first.edited_at, by_name: first.edited_by_name ?? undefined, why: first.reason ?? undefined }
  const fields = ['clock_in', 'clock_out', 'break_minutes'].filter(f => rows.some(r => r.field === f))
  if (!fields.length) return null
  const side = (s: 'old_value' | 'new_value') => Object.fromEntries(fields.map(f => [f, f === 'break_minutes' ? Number(get(f, s)) || 0 : get(f, s)]))
  return { type: 'edit', at: first.edited_at, by_name: first.edited_by_name ?? undefined, was: side('old_value'), now: side('new_value'), why: first.reason ?? undefined }
}
