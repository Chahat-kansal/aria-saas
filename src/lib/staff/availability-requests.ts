/**
 * TEAM-7 — a "can't work" as a request. Works two ways, by what the database can hold:
 *   - staff_availability has no `status` column (a database without file 26): what staff save counts at once and there is nothing to approve.
 *   - the column is there (docs/aria/ddl-pack/26_availability_requests.sql, in production since 26 Dec 2026): what staff save waits as 'pending', the roster keeps using what was
 *     approved, and the owner's yes swaps it in. What the owner sets themselves is approved as it is saved.
 * A repeating week is one request, however many days it has. Server only; the caller has checked who is asking.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { cantWords } from './availability-rules'
import type { AvailabilityRow } from './roster-shape'

export interface StoredAvailability extends AvailabilityRow { id: string; is_recurring: boolean | null; reason: string | null; created_at?: string | null; status?: string | null }
let has: boolean | null = null, asked = 0
/** Is there somewhere to keep a request? Yes is remembered; no is asked again after a minute, so applying the change needs no restart. */
export async function availabilityIsAsked(now = Date.now()): Promise<boolean> {
  if (has || (has === false && now - asked < 60_000)) return has!
  const { error } = await supabaseAdmin.from('staff_availability').select('id').eq('status', 'pending').limit(1)
  if (error && (error as { code?: string }).code !== '42703') throw new Error('staff_availability read failed: ' + error.message)
  asked = now; has = !error
  return has
}
/** For tests. */
export const forgetAvailability = () => { has = null; asked = 0 }

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const hours = (r: AvailabilityRow) => { const w = cantWords(r); return w === 'All day' ? '' : ' ' + w.replace(/^[FU]/, c => c.toLowerCase()) }
export function availabilityWords(rows: StoredAvailability[]): string {
  if (rows[0].specific_date) return `can’t work ${new Date(rows[0].specific_date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}${hours(rows[0])}`
  return 'can’t work every week on ' + [...rows].sort((a, b) => ((Number(a.day_of_week) + 6) % 7) - ((Number(b.day_of_week) + 6) % 7)).map(r => DAY[Number(r.day_of_week)] + hours(r)).join(', ')
}
export interface AvailabilityAsk { id: string; staff_id: string; words: string; reason: string | null; rows: StoredAvailability[] }
/** What is waiting: one for each date, and one for each person's repeating week. A date that has gone by needs no answer. */
export function groupAsks(rows: StoredAvailability[], today: string): AvailabilityAsk[] {
  const by = new Map<string, StoredAvailability[]>()
  for (const r of rows) if (r.status === 'pending' && !(r.specific_date && r.specific_date < today)) { const k = r.specific_date ? r.id : 'week ' + r.staff_member_id; by.set(k, [...(by.get(k) ?? []), r]) }
  return [...by.values()].map(g => ({ id: g.map(r => r.id).sort()[0], staff_id: g[0].staff_member_id, words: availabilityWords(g), reason: [...new Set(g.map(r => r.reason?.trim()).filter(Boolean))].join('; ') || null, rows: g }))
}
export async function loadAvailabilityAsks(businessId: string, today: string): Promise<AvailabilityAsk[]> {
  if (!(await availabilityIsAsked())) return []
  const { data, error } = await supabaseAdmin.from('staff_availability').select('*').eq('business_id', businessId).eq('status', 'pending').order('created_at').limit(500)
  if (error) throw new Error('staff_availability read failed: ' + error.message)
  return groupAsks((data ?? []) as StoredAvailability[], today)
}

/** The requests answered since then, for the person's own inbox. What the owner enters themselves has no `decided_at`, so it is never news. */
export async function loadAnswered(businessId: string, since: string): Promise<Array<{ id: string; staff_id: string; at: string; yes: boolean; when: string | null; date: string | null }>> {
  if (!(await availabilityIsAsked())) return []
  const { data, error } = await supabaseAdmin.from('staff_availability').select('*').eq('business_id', businessId).in('status', ['approved', 'declined']).gte('decided_at', since).order('id').limit(500)
  if (error) throw new Error('staff_availability read failed: ' + error.message)
  const by = new Map<string, Array<StoredAvailability & { decided_at: string }>>()
  for (const r of (data ?? []) as Array<StoredAvailability & { decided_at: string }>) { const k = r.specific_date ? r.id : `week ${r.staff_member_id} ${r.decided_at}`; by.set(k, [...(by.get(k) ?? []), r]) }
  const WD = DAY.map(d => d.slice(0, 3)), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return [...by.values()].map(([r]) => {
    const d = r.specific_date ? new Date(r.specific_date.slice(0, 10) + 'T12:00:00Z') : null, all = cantWords(r) === 'All day'
    // Written like every other notice: "Tue 29 Dec 17:00–24:00".
    const when = d ? `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}${all ? '' : ` ${(r.unavailable_from ?? '00:00').slice(0, 5)}–${/^23:59/.test(r.unavailable_until ?? '23:59') ? '24:00' : r.unavailable_until!.slice(0, 5)}`}` : null
    return { id: r.id, staff_id: r.staff_member_id, at: r.decided_at, yes: r.status === 'approved', when, date: r.specific_date ?? null }
  })
}

/** The owner's yes or no. Yes to a repeating week replaces the approved one; until every new day is in, the old week still stands. */
export async function decideAvailability(businessId: string, id: string, approve: boolean, by: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const no = (error: string, status = 409) => ({ ok: false as const, error, status })
  if (!(await availabilityIsAsked())) return no('Availability is not kept as a request yet, so there is nothing to answer.', 404)
  const { data, error } = await supabaseAdmin.from('staff_availability').select('*').eq('business_id', businessId).eq('id', id).maybeSingle()
  if (error) return no(error.message, 500)
  const row = data as StoredAvailability | null
  if (!row) return no('That request is no longer there.', 404)
  if (row.status !== 'pending') return no('That has already been decided.')
  const mine = async (status: string) => { const q = await supabaseAdmin.from('staff_availability').select('id').eq('business_id', businessId).eq('staff_member_id', row.staff_member_id).eq('is_recurring', true).eq('status', status); if (q.error) throw new Error('staff_availability read failed: ' + q.error.message); return ((q.data ?? []) as Array<{ id: string }>).map(x => x.id) }
  const ids = row.is_recurring ? await mine('pending') : [row.id], old = row.is_recurring && approve ? await mine('approved') : []
  const { data: set, error: e } = await supabaseAdmin.from('staff_availability').update({ status: approve ? 'approved' : 'declined', decided_by: by, decided_at: new Date().toISOString() }).eq('business_id', businessId).in('id', ids).eq('status', 'pending').select('id')
  if (e) return no(e.message, 500)
  if (!set?.length) return no('That has just changed. Refresh to see it.')
  if (old.length) {
    const { error: d } = await supabaseAdmin.from('staff_availability').delete().eq('business_id', businessId).in('id', old)
    // Both weeks now stand, which only ever marks someone busier than they are. Said, not hidden.
    if (d) return no('Approved, but their old days could not be cleared, so both count. Fix them on the roster.', 500)
  }
  return { ok: true }
}
