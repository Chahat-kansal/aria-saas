/**
 * ROSTER-ONE — the ONE place a week's pos_rosters row is found and written.
 *
 * LIVE (23 Dec 2026): UNIQUE (business_id, outlet_id, week_start), outlet_id NOT NULL. The roster routes
 * looked a week up by business + week with .maybeSingle(), which ERRORS as soon as two outlets have a row
 * (Sip has two for every week), and inserted without an outlet, which the NOT NULL refuses — so the grid
 * could neither load nor save such a week.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { mondayOf } from './schedule-week'
import { usableShifts, type UsableShifts } from './roster-shape'
import type { ShiftEntry } from './roster'

export interface RosterRow {
  id: string
  outlet_id: string | null
  week_start: string
  shifts: unknown
  status: string | null
  published: boolean | null
  updated_at: string | null
  [key: string]: unknown
}

export interface WeekRoster extends UsableShifts {
  row: RosterRow | null
  /** The outlet this week's roster belongs to: the row's, else the business's default. */
  outletId: string | null
  /** Rows stored, readable or not. */
  stored: number
  published: boolean
}

const isPublished = (r: RosterRow) => r.published === true || r.status === 'published'

/** The week's roster. With several outlets and none asked for: published, then readable shifts, then the default outlet. */
export async function readWeek(db: SupabaseClient, businessId: string, weekStart: string, timezone: string | null, outletId?: string | null): Promise<WeekRoster> {
  const [{ data, error }, home] = await Promise.all([
    db.from('pos_rosters').select('*').eq('business_id', businessId).eq('week_start', weekStart),
    resolveOutletId(db, businessId, outletId ?? null),
  ])
  if (error) throw new Error('pos_rosters read failed: ' + error.message)
  const rows = ([] as RosterRow[]).concat((data ?? []) as RosterRow[])
    .filter(r => !outletId || r.outlet_id === outletId)
    .map(r => ({ r, ...usableShifts(r.shifts, timezone) }))
  const rank = (x: typeof rows[number]) => [
    isPublished(x.r) && x.shifts.length ? 0 : 1, x.shifts.length ? 0 : 1, x.r.outlet_id === home ? 0 : 1,
  ].join('')
  rows.sort((a, b) => rank(a).localeCompare(rank(b)) || String(b.r.updated_at ?? '').localeCompare(String(a.r.updated_at ?? '')))
  const pick = rows[0]
  return {
    row: pick?.r ?? null, shifts: pick?.shifts ?? [], skipped: pick?.skipped ?? 0,
    outletId: pick?.r.outlet_id ?? home,
    stored: Array.isArray(pick?.r.shifts) ? (pick.r.shifts as unknown[]).length : 0,
    published: pick ? isPublished(pick.r) : false,
  }
}

export interface RosterExists { published: boolean; shift_count: number; unreadable: number }

export interface SaveWeekInput {
  businessId: string
  weekStart: string
  timezone: string | null
  shifts: ShiftEntry[]
  totalHours: number
  totalCostCents: number
  status: string
  outletId?: string | null
  /** false = refuse when the week already has anything in it or is published. */
  replace: boolean
  extra?: Record<string, unknown>
}
export type SaveWeekResult = { ok: true; roster: RosterRow } | { ok: false; exists: RosterExists } | { ok: false; error: string }

/** Draft or published, always in the ShiftEntry shape, always under a Monday, always with an outlet. */
export async function saveWeek(db: SupabaseClient, i: SaveWeekInput): Promise<SaveWeekResult> {
  const weekStart = mondayOf(i.weekStart)
  const now = await readWeek(db, i.businessId, weekStart, i.timezone, i.outletId)
  const exists: RosterExists = { published: now.published, shift_count: now.shifts.length, unreadable: now.skipped }
  if (!i.replace && now.row && (now.stored > 0 || now.published)) return { ok: false, exists }

  const published = i.status === 'published'
  const at = new Date().toISOString()
  const values = {
    business_id: i.businessId, week_start: weekStart, shifts: i.shifts,
    total_hours: i.totalHours, total_cost_cents: i.totalCostCents,
    published, published_at: published ? at : null, status: i.status, updated_at: at,
    ...(now.outletId ? { outlet_id: now.outletId } : {}),
    ...i.extra,
  }
  if (now.row) {
    let q = db.from('pos_rosters').update(values).eq('id', String(now.row.id)).eq('business_id', i.businessId)
    // Someone else may have saved between the check and this write; a guarded save must not win that race.
    if (!i.replace && now.row.updated_at) q = q.eq('updated_at', now.row.updated_at)
    const { data, error } = await q.select('*').maybeSingle()
    if (error) return { ok: false, error: error.message }
    if (!data && !i.replace) return { ok: false, exists }
    if (!data) return { ok: false, error: 'The roster could not be saved. Reload the page and try again.' }
    return { ok: true, roster: data as RosterRow }
  }
  const { data, error } = await db.from('pos_rosters').insert(values).select('*').single()
  if (error) {
    if (error.code === '23505' && !i.replace) return { ok: false, exists }
    return { ok: false, error: now.outletId ? error.message : 'Set up an outlet before saving a roster (' + error.message + ')' }
  }
  return { ok: true, roster: data as RosterRow }
}

export function existsMessage(e: RosterExists): string {
  if (e.published) return `This week already has a published roster with ${e.shift_count} shifts.`
  if (e.shift_count) return `This week already has a draft roster with ${e.shift_count} shifts.`
  return 'This week already has an older automatic draft that can\'t be shown on the roster.'
}

/** Approve → published. The row must hold shifts staff can actually read. */
export async function publishStoredWeek(db: SupabaseClient, businessId: string, weekStart: string, outletId: string | null, timezone: string | null): Promise<{ ok: true; shifts: ShiftEntry[] } | { ok: false; error: string }> {
  const { data, error } = await db.from('pos_rosters').select('*').eq('business_id', businessId).eq('outlet_id', outletId ?? '').eq('week_start', weekStart).maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: `No roster is saved for the week of ${weekStart}.` }
  const { shifts } = usableShifts((data as RosterRow).shifts, timezone)
  if (!shifts.length || weekStart !== mondayOf(weekStart)) return { ok: false, error: 'This draft was made by an older version and staff could not read it. Generate the roster again, then publish.' }
  const at = new Date().toISOString()
  const { error: writeError } = await db.from('pos_rosters')
    .update({ shifts, published: true, status: 'published', published_at: at, updated_at: at })
    .eq('id', String((data as RosterRow).id)).eq('business_id', businessId)
  if (writeError) return { ok: false, error: writeError.message }
  return { ok: true, shifts }
}
