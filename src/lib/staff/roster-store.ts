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
import { removedShifts } from './roster-shape'
import { loadPending, savePending, withPending } from './roster-pending'
import { shiftNoticeParts } from './roster-notify'
import { recordChanges, type Author } from './roster-history'
import { carryAnswers, tombstones } from './shift-answers'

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
  /** TEAM-1 — applied to each shift after staff answers are carried over (publish marks what people were told). */
  stamp?: (s: ShiftEntry) => ShiftEntry
  /** TEAM-5 — true = the owner asked for a published week to be taken back from staff. Without it, saving a draft over one keeps it showing. */
  hide?: boolean
  /** TEAM-5 — whose change this is, for the week's history and the waiting copy. */
  by?: Author
  /**
   * TEAM-7 — true = `shifts` is a page's own copy of the week (the roster screen, the manager app), not a list built on the server just now.
   * Such a save never takes off or overwrites what somebody else did after the page was opened: see `base`.
   */
  guarded?: boolean
  /**
   * TEAM-7 — the week as that page loaded it (or last saved it). With it, the save is put together shift by shift (mergeWeek).
   * Left out by a page from before this existed: that save may add and change shifts, never take one off.
   */
  base?: ShiftEntry[] | null
  /** TEAM-7 — publish: staff are told about this list, so it is refused rather than mixed with changes the publisher has not seen. */
  strict?: boolean
  /** M90 — this save is itself an undo, so it is not written down as something to undo. */
  isUndo?: boolean
  /** TEAM-7 — the week's totals when the saved list is not the one that was sent. */
  totals?: (shifts: ShiftEntry[]) => { total_hours: number; total_cost_cents: number }
}
/** TEAM-7 — why a page's save was refused whole. Nothing was written. */
export interface StaleSave { reason: 'no_version' | 'changed'; /** Shifts on the saved week that the page does not have, or that changed under it. */ shifts: Array<{ shift_id: string; staff_name: string; day: string }> }
export type SaveWeekResult = { ok: true; roster: RosterRow; /** Kept beside the published week, which staff still see as it was. */ waiting?: boolean; /** M90 — set when this draft can be taken back within the hour. */ undo_id?: string; undo_what?: string; /** TEAM-7 — set when what was saved is not exactly what the page sent. */ merged?: WeekMerge } | { ok: false; exists: RosterExists } | { ok: false; error: string; stale?: StaleSave }

/** TEAM-7 — one shift both people changed. The saved week keeps the other person's version and the saver is told. */
export interface WeekClash { shift_id: string; staff_member_id: string; staff_name: string; day: string; text: string }
export interface WeekMerge { shifts: ShiftEntry[]; clashes: WeekClash[]; /** Changes somebody else made since the page was opened (added, changed or taken off), all kept. */ others: number }

/** Did the part of a shift an owner edits change? Asked of withPending, so there is one definition of "changed" (roster-pending's `core`). */
const touched = (a: ShiftEntry, b: ShiftEntry) => withPending([], { base: [a], shifts: [b] }).length > 0
const whose = (s: ShiftEntry, timezone: string | null) => ({ shift_id: s.id, staff_name: s.staff_name || 'Someone', day: shiftNoticeParts(s, timezone, 'short').day })

/**
 * TEAM-7 — a page's copy of the week, put on top of the week as it is now, shift by shift.
 *   base = the week as the page loaded it · now = the week as it is stored · mine = what the page is saving
 * What the saver added, changed or took off applies. Everything else stays as it is now, including what somebody else added,
 * changed or took off meanwhile. A shift both changed keeps the stored version and comes back as a clash, in plain words.
 * A staff answer (confirm, decline, a ticked job) is not a change to the shift: it never clashes, and carryAnswers keeps it.
 */
export function mergeWeek(base: ShiftEntry[], now: ShiftEntry[], mine: ShiftEntry[], timezone: string | null): WeekMerge {
  const was = new Map(base.map(s => [s.id, s])), live = new Map(now.map(s => [s.id, s])), sent = new Set(mine.map(s => s.id))
  const clashes: WeekClash[] = [], out: ShiftEntry[] = []
  const clash = (s: ShiftEntry, text: string) => { const w = whose(s, timezone); clashes.push({ ...w, staff_member_id: s.staff_member_id, text: `${w.staff_name}'s ${w.day} shift ${text}` }) }
  for (const s of mine) {
    const b = was.get(s.id), n = live.get(s.id)
    if (!b) { out.push(s); continue }                       // new on this page
    const mineChanged = touched(b, s)
    if (!n) { if (mineChanged) clash(b, 'was taken off by someone else while you had this page open, so your change to it was not saved.'); continue }
    if (!mineChanged) { out.push(n); continue }             // untouched here: as it is now
    if (!touched(b, n) || !touched(n, s)) { out.push(s); continue }   // only the saver changed it, or both made the same change
    clash(n, 'was changed by someone else while you had this page open, so your change to it was not saved. It is shown as they left it.'); out.push(n)
  }
  for (const b of base) {
    if (sent.has(b.id)) continue                            // the saver took this one off
    const n = live.get(b.id)
    if (n && touched(b, n)) { clash(n, 'was changed by someone else while you had this page open, so it was not taken off.'); out.push(n) }
  }
  for (const n of now) if (!was.has(n.id) && !sent.has(n.id)) out.push(n)   // added by someone else since
  const others = now.filter(n => { const b = was.get(n.id); return !b || touched(b, n) }).length + base.filter(b => !live.has(b.id)).length
  return { shifts: out, clashes, others }
}

/** A save always gets a later stamp than the row it read, so the "nobody wrote in between" check can never be fooled by two saves in one millisecond. */
const laterThan = (was: string | null | undefined) => { const t = Date.now(), w = was ? Date.parse(was) : NaN; return new Date(Number.isFinite(w) && w >= t ? w + 1 : t).toISOString() }
const SAVE_RACE = 'The roster changed while this was being saved. Please try again.'

const own = (s: ShiftEntry) => JSON.stringify([s.staff_member_id, s.start_time.slice(0, 16), s.end_time.slice(0, 16), Number(s.break_minutes) || 0, s.break_at ?? null, s.outlet_id ?? null, s.area_id ?? null, s.role ?? null, s.notes ?? null, s.tasks?.length ? s.tasks : null, s.parts?.length ? s.parts : null, s.absent ?? null, s.pattern ?? null, !!s.locked])
/**
 * TEAM-7 — a locked shift nobody touched goes back exactly as it is stored. Three things used to rewrite it on every save of the week, a build
 * included: it was priced again, its fields were tidied, and empty answer fields were added. The week's total is still worked out from today's
 * prices, so if a rate has changed since, the total is right and only the cost kept on the locked shift itself is the older one.
 */
export function lockedAsStored(stored: unknown, next: ShiftEntry[], timezone: string | null): ShiftEntry[] {
  const was = new Map((Array.isArray(stored) ? stored : []).flatMap(r => { const s = (r as { locked?: unknown } | null)?.locked === true ? usableShifts([r], timezone).shifts[0] : undefined; return s ? [[s.id, { raw: r as ShiftEntry, s }] as const] : [] }))
  return was.size ? next.map(s => { const w = was.get(s.id); return w && own(w.s) === own(s) ? w.raw : s }) : next
}

/** Draft or published, always in the ShiftEntry shape, always under a Monday, always with an outlet. */
export async function saveWeek(db: SupabaseClient, i: SaveWeekInput): Promise<SaveWeekResult> {
  const weekStart = mondayOf(i.weekStart)
  // TEAM-7 — the write lands only on the row that was read. If anyone (a second manager, a staff member answering a shift) saved in
  // between, it is read again and put together again, so their change is never written over. It used to be checked only for replace:false.
  for (let attempt = 0; attempt < 4; attempt++) {
  const now = await readWeek(db, i.businessId, weekStart, i.timezone, i.outletId)
  const exists: RosterExists = { published: now.published, shift_count: now.shifts.length, unreadable: now.skipped }
  if (!i.replace && now.row && (now.stored > 0 || now.published)) return { ok: false, exists }

  const published = i.status === 'published'
  const at = laterThan(now.row?.updated_at)
  // TEAM-7 — a page's copy of the week is compared with the week as it is now (waiting changes included: that is what the page was shown).
  let shifts = i.shifts, merged: WeekMerge | undefined
  if (i.guarded && now.row) {
    let working = now.shifts
    try { const p = now.published ? await loadPending(i.businessId, now.outletId, weekStart) : null; if (p) working = withPending(now.shifts, p) } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'The roster could not be read.' } }
    if (!Array.isArray(i.base)) {
      // A page from before saves carried what they loaded: it cannot say whether a shift it does not have was taken off or never seen.
      const sent = new Set(i.shifts.map(s => s.id)), unseen = working.filter(s => !sent.has(s.id))
      if (unseen.length) {
        const first = whose(unseen[0], i.timezone)
        return { ok: false, stale: { reason: 'no_version', shifts: unseen.map(s => whose(s, i.timezone)) }, error: `This page is out of date, so it cannot take shifts off the roster safely. ${first.staff_name}'s ${first.day} shift${unseen.length > 1 ? ` and ${unseen.length - 1} more` : ''} would have been removed. Nothing was changed. Reload the page, then make your change again.` }
      }
    } else {
      const m = mergeWeek(i.base, working, i.shifts, i.timezone)
      if (i.strict && m.others) {
        const theirs = [...working.filter(n => { const b = i.base!.find(x => x.id === n.id); return !b || touched(b, n) }), ...i.base.filter(b => !working.some(n => n.id === b.id))].map(s => whose(s, i.timezone))
        return { ok: false, stale: { reason: 'changed', shifts: theirs }, error: `This week was changed after you opened this page (${theirs[0].staff_name}'s ${theirs[0].day} shift${theirs.length > 1 ? ` and ${theirs.length - 1} more` : ''}). Nothing was published and nobody was told. Reload the page to see the week as it is now, then publish.` }
      }
      if (m.others || m.clashes.length) { shifts = m.shifts; merged = m }
    }
  }
  // M90 — a draft is written down so it can be undone for an hour. A published week never is: staff have been told.
  const keep = async (waiting: boolean, before: ShiftEntry[], after: ShiftEntry[]) => (published || !i.by || i.isUndo ? {} : (await import('./roster-undo')).keepRosterUndo({ businessId: i.businessId, by: i.by, week: weekStart, outletId: now.outletId, waiting, before, after }))
  const sums = merged && i.totals ? i.totals(shifts) : { total_hours: i.totalHours, total_cost_cents: i.totalCostCents }
  // TEAM-5 — a draft saved over a published week used to hide the week from the whole team. It waits beside it until it is published.
  if (!published && now.published && now.row && !i.hide) {
    let wasWorking = now.shifts
    try { const p = await loadPending(i.businessId, now.outletId, weekStart); if (p) wasWorking = withPending(now.shifts, p); await savePending(i.businessId, now.outletId, weekStart, { base: now.shifts, shifts: lockedAsStored(now.row.shifts, shifts, i.timezone), at, by: i.by?.name ?? '' }) } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'The changes could not be saved.' } }
    return { ok: true, roster: { ...now.row, shifts }, waiting: true, ...(merged ? { merged } : {}), ...(await keep(true, wasWorking, shifts)) }
  }
  // TEAM-1 — a browser sends back the week as it was when the page opened. Confirmations, declines and ticked jobs that
  // arrived since then live only in the stored row, so they are read from there, never from the request.
  const answered = carryAnswers(now.shifts, shifts, { wasPublished: now.published, at }).map(i.stamp ?? (s => s)), carried = published || now.published ? answered : lockedAsStored(now.row?.shifts, answered, i.timezone)
  const gone = tombstones(now.shifts, carried, { wasPublished: now.published, at }, removedShifts(now.row?.shifts))
  const values = {
    business_id: i.businessId, week_start: weekStart, shifts: [...carried, ...gone],
    total_hours: sums.total_hours, total_cost_cents: sums.total_cost_cents,
    published, published_at: published ? at : null, status: i.status, updated_at: at,
    ...(now.outletId ? { outlet_id: now.outletId } : {}),
    ...i.extra,
  }
  const remember = (id: string) => recordChanges({ businessId: i.businessId, rosterId: id, week: weekStart, before: now.shifts, after: carried, published, wasPublished: now.published, by: i.by })
  if (now.row) {
    let q = db.from('pos_rosters').update(values).eq('id', String(now.row.id)).eq('business_id', i.businessId)
    // Someone else may have saved between the read and this write; no save may win that race.
    if (now.row.updated_at) q = q.eq('updated_at', now.row.updated_at)
    const { data, error } = await q.select('*').maybeSingle()
    if (error) return { ok: false, error: error.message }
    if (!data && !i.replace) return { ok: false, exists }
    if (!data && now.row.updated_at) continue   // the row moved on: read it again and put the save together again
    if (!data) return { ok: false, error: 'The roster could not be saved. Reload the page and try again.' }
    // Published, or taken back: nothing is waiting any more. If this fails the week is still right, so it is logged, not reported as a failed save.
    if (now.published || published) await dropPending(i.businessId, now.outletId, weekStart)
    await remember(String(now.row.id))
    return { ok: true, roster: data as RosterRow, ...(merged ? { merged } : {}), ...(now.published ? {} : await keep(false, now.shifts, carried)) }
  }
  const { data, error } = await db.from('pos_rosters').insert(values).select('*').single()
  if (error) {
    if (error.code === '23505' && !i.replace) return { ok: false, exists }
    if (error.code === '23505') continue   // somebody made the week's row first: read it and save onto it
    return { ok: false, error: now.outletId ? error.message : 'Set up an outlet before saving a roster (' + error.message + ')' }
  }
  if (data) await remember(String((data as RosterRow).id))   // the history never undoes a save
  return { ok: true, roster: data as RosterRow, ...(await keep(false, [], carried)) }
  }
  return { ok: false, error: SAVE_RACE }
}

const dropPending = async (businessId: string, outletId: string | null, week: string) => { try { if (await loadPending(businessId, outletId, week)) await savePending(businessId, outletId, week, null) } catch (e) { console.error('[roster-store] waiting changes were not cleared:', e instanceof Error ? e.message : String(e)) } }

/** TEAM-5 — the week as the owner is working on it: what staff see, with the owner's waiting changes on top. */
export async function readWorkingWeek(db: SupabaseClient, businessId: string, weekStart: string, timezone: string | null, outletId?: string | null): Promise<WeekRoster & { waiting: { at: string; by: string } | null }> {
  const now = await readWeek(db, businessId, weekStart, timezone, outletId)
  if (!now.published) return { ...now, waiting: null }
  const p = await loadPending(businessId, now.outletId, mondayOf(weekStart))
  return p ? { ...now, shifts: withPending(now.shifts, p), waiting: { at: p.at, by: p.by } } : { ...now, waiting: null }
}

/** A locked shift keeps the cost it was stored with, so the week's wages come from the total worked out when it was saved, not from adding the shifts up. */
export function lockedTotals<T extends { total_cost_cents: number }>(sums: T, week: { shifts: ShiftEntry[]; row: RosterRow | null; waiting?: unknown }): T {
  const total = week.row?.total_cost_cents
  return !week.waiting && typeof total === 'number' && week.shifts.some(s => s.locked) ? { ...sums, total_cost_cents: total } : sums
}

export type WeekEdit = (shifts: ShiftEntry[], published: boolean) => Promise<ShiftEntry[] | { error: string }> | ShiftEntry[] | { error: string }
export type EditWeekResult = { ok: true; shifts: ShiftEntry[]; published: boolean; /** The site the week belongs to. */ outlet_id: string | null } | { ok: false; error: string; status: number }

/**
 * TEAM-1 — change a saved week in place (an answer, an approved swap, a filled gap) without disturbing anything else in it.
 * The write only lands on the version that was read; if the owner saved meanwhile it reads again. `db` is the service
 * client for a staff member's own answer: the caller has already proved who they are and that the shift is theirs.
 */
export async function editWeek(db: SupabaseClient, businessId: string, weekStart: string, timezone: string | null, holding: string | null, edit: WeekEdit, totals?: (shifts: ShiftEntry[]) => { total_hours: number; total_cost_cents: number }, by?: Author): Promise<EditWeekResult> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await db.from('pos_rosters').select('id,outlet_id,week_start,shifts,status,published,updated_at').eq('business_id', businessId).eq('week_start', weekStart)
    if (error) return { ok: false, error: error.message, status: 500 }
    const rows = (data ?? []) as RosterRow[]
    const row = holding ? rows.find(r => usableShifts(r.shifts, timezone).shifts.some(s => s.id === holding)) : undefined
    if (!row) return { ok: false, error: 'That shift is no longer on the roster.', status: 404 }
    const before = usableShifts(row.shifts, timezone).shifts, next = await edit(before, isPublished(row))
    if ('error' in next) return { ok: false, error: next.error, status: 409 }
    const at = new Date().toISOString()
    const gone = tombstones(usableShifts(row.shifts, timezone).shifts, next, { wasPublished: isPublished(row), at }, removedShifts(row.shifts))
    let q = db.from('pos_rosters').update({ shifts: [...next, ...gone], ...(totals ? totals(next) : {}), updated_at: at }).eq('id', row.id).eq('business_id', businessId)
    if (row.updated_at) q = q.eq('updated_at', row.updated_at)
    const { data: saved, error: writeError } = await q.select('id')
    if (writeError) return { ok: false, error: writeError.message, status: 500 }
    if ((saved as unknown[] | null)?.length) {
      await recordChanges({ businessId, rosterId: row.id, week: row.week_start, before, after: next, published: isPublished(row), wasPublished: isPublished(row), by })
      return { ok: true, shifts: next, published: isPublished(row), outlet_id: row.outlet_id ?? null }
    }
  }
  return { ok: false, error: 'The roster changed while this was being saved. Please try again.', status: 409 }
}

/**
 * TEAM-5 — add to or change a week that nobody has been shown yet, making the draft if there is none. A published week is never touched.
 * Lands only on the version that was read, like editWeek.
 */
export async function changeDraft(db: SupabaseClient, businessId: string, weekStart: string, timezone: string | null, outletId: string | null, edit: (shifts: ShiftEntry[]) => Promise<ShiftEntry[]> | ShiftEntry[], totals: (shifts: ShiftEntry[]) => { total_hours: number; total_cost_cents: number }, by?: Author): Promise<{ ok: true; shifts: ShiftEntry[]; changed: boolean } | { ok: false; published: boolean; error: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = await readWeek(db, businessId, weekStart, timezone, outletId)
    if (now.published) return { ok: false, published: true, error: 'That week is already published, so it was left alone.' }
    const next = await edit(now.shifts)
    if (next === now.shifts) return { ok: true, shifts: next, changed: false }
    const at = new Date().toISOString(), values = { shifts: [...next, ...removedShifts(now.row?.shifts)], ...totals(next), updated_at: at }
    if (now.row) {
      let q = db.from('pos_rosters').update(values).eq('id', now.row.id).eq('business_id', businessId)
      q = now.row.updated_at ? q.eq('updated_at', now.row.updated_at) : q
      const { data, error } = await q.select('id')
      if (error) return { ok: false, published: false, error: error.message }
      if (!(data as unknown[] | null)?.length) continue
      await recordChanges({ businessId, rosterId: now.row.id, week: weekStart, before: now.shifts, after: next, published: false, wasPublished: false, by })
      return { ok: true, shifts: next, changed: true }
    }
    if (!now.outletId) return { ok: false, published: false, error: 'Set up an outlet before saving a roster.' }
    const { data, error } = await db.from('pos_rosters').insert({ business_id: businessId, week_start: weekStart, outlet_id: now.outletId, published: false, status: 'draft', ...values }).select('id').single()
    if (error?.code === '23505') continue
    if (error) return { ok: false, published: false, error: error.message }
    await recordChanges({ businessId, rosterId: String((data as { id: string }).id), week: weekStart, before: [], after: next, published: false, wasPublished: false, by })
    return { ok: true, shifts: next, changed: true }
  }
  return { ok: false, published: false, error: 'The roster changed while this was being saved. Please try again.' }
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
