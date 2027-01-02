/**
 * CANOPY-SHIFT-1 — the day as one thing: open the business, run it, close it. The till is opened and closed by the till's
 * own route (/api/pos/sessions), so cash is counted in one place only; this keeps the day itself and writes its closing record.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessToday, toAESTEnd, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { getRevenueByDay, getRevenueForWindow, readMoneySales } from '@/lib/aria/revenue-snapshot'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { sumSales } from '@/lib/pos/revenue'
import { topProducts } from '@/lib/pos/sales-stats'
import { listBills } from '@/lib/pos/open-bills'
import { DAY_NAMES, daySpan } from '@/lib/trading-hours'
import { unusual, wagesOn } from './shift-live'
import { bookingsOn, peopleOnClock, readParts, rosteredOn, runningLow, type Part, type Phase } from './shift-parts'

export interface ShiftRow { id: string; business_id: string; business_date: string; status: 'open' | 'closed'; opened_at: string; closed_at: string | null; record: ClosingRecord | null }
export interface ClosingRecord {
  sales: { total: number; count: number; usual: number | null }
  tills: Array<{ expected: number | null; counted: number | null; difference: number | null }>
  refunds: { count: number; total: number }; voids: number
  people: { hours: number; names: string[]; still_on: string[] }
  waste: { count: number; cost: number }
  stock: { low: string[]; differences: number }
  tomorrow: { date: string; people: string[]; bookings: number; guests: number; closed: boolean | null }
  open_bills: number; note: string
  /** CANOPY-SHIFT-2 — not on days closed before 26 Dec 2026. */
  wages?: { cost: number; pct: number | null; missing_rates: number } | null
  unusual?: string[]
  /** What could not be read when the day was closed. Named, so a missing figure is never taken for a zero. */
  unread: string[]
}
export interface ShiftView {
  business: { id: string; name: string; industry: string | null }; date: string; phase: Phase; ready: boolean
  shift: ShiftRow | null
  /** The day on screen is an earlier one that was never closed. */
  overdue: boolean
  hours: { open: number; close: number } | null
  now_hour: number
  sales: { total: number; count: number; by_hour: Record<number, number>; usual_by_hour: Record<number, number>; usual_days: number; usual_total: number } | null
  /** The last seven days, the day on screen last. A day with no sale is a real zero; null when the sales could not be read. */
  week: Array<{ date: string; total: number }> | null
  parts: Part[]
  closing: { bills: number; still_on: string[]; till: { id: string; opening_float: number } | null } | null
  last_float: number | null
}

export const TABLE_MISSING = new Set(['42P01', 'PGRST205'])
const dayOfWeek = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()

/** The usual day: the last four of the same weekday that had any sales, averaged hour by hour. */
export function usualHours(days: Array<{ date: string; by_hour: Record<number, number> }>, date: string): { by_hour: Record<number, number>; days: number; total: number } {
  const same = days.filter(d => d.date < date && dayOfWeek(d.date) === dayOfWeek(date)), out: Record<number, number> = {}
  for (const d of same) for (const [h, v] of Object.entries(d.by_hour)) out[Number(h)] = (out[Number(h)] ?? 0) + v / same.length
  let cents = 0
  for (const v of Object.values(out)) cents += v * 100
  return { by_hour: Object.fromEntries(Object.entries(out).map(([h, v]) => [h, Math.round(v * 100) / 100])), days: same.length, total: Math.round(cents) / 100 }
}

/** Seven days ending on this one. */
export const lastDays = (days: Array<{ date: string; revenue: number }>, date: string) => [6, 5, 4, 3, 2, 1, 0].map(n => { const d = addDaysYmd(date, -n); return { date: d, total: days.find(x => x.date === d)?.revenue ?? 0 } })

async function currentShift(db: SupabaseClient, businessId: string, today: string): Promise<{ row: ShiftRow | null; ready: boolean }> {
  const r = await db.from('canopy_shifts').select('id, business_id, business_date, status, opened_at, closed_at, record').eq('business_id', businessId).order('opened_at', { ascending: false }).limit(1).maybeSingle()
  if (r.error) { if (TABLE_MISSING.has(r.error.code)) return { row: null, ready: false }; throw new Error(r.error.message) }
  const row = r.data as ShiftRow | null
  // An open day stays the day on screen past midnight, until it is closed.
  return { row: row && (row.status === 'open' || row.business_date === today) ? row : null, ready: true }
}

export async function readShift(db: SupabaseClient, businessId: string): Promise<ShiftView> {
  const biz = await db.from('businesses').select('name, industry, timezone').eq('id', businessId).maybeSingle()
  if (biz.error || !biz.data) throw new Error(biz.error?.message ?? 'Business not found')
  const tz = (biz.data.timezone as string | null) || 'Australia/Melbourne', today = businessToday(tz)
  const { row, ready } = await currentShift(db, businessId, today)
  const phase: Phase = !row ? 'before' : row.status === 'open' ? 'running' : 'closed', date = row?.business_date ?? today
  const [hoursRes, days, parts, tills, last, bills, on] = await Promise.all([
    db.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId).eq('day_of_week', dayOfWeek(date)).limit(1).maybeSingle(),
    getRevenueByDay(businessId, addDaysYmd(date, -28), date, tz).catch(e => { console.error('[canopy] sales could not be read:', (e as Error).message); return null }),
    readParts({ db, businessId, industry: biz.data.industry as string | null, tz, date: today, phase }),
    db.from('pos_cash_sessions').select('id, opening_float').eq('business_id', businessId).eq('status', 'open').order('opened_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('pos_cash_sessions').select('opening_float').eq('business_id', businessId).order('opened_at', { ascending: false }).limit(1).maybeSingle(),
    phase === 'running' ? listBills(businessId).then(b => b.length).catch(() => 0) : 0,
    phase === 'running' ? peopleOnClock(businessId).then(p => p.map(x => x.name)).catch(() => []) : [],
  ])
  if (hoursRes.error) console.error('[canopy] opening hours not read:', hoursRes.error.message)
  if (tills.error) throw new Error(tills.error.message)
  if (last.error) console.error('[canopy] last float not read:', last.error.message)
  const open = daySpan(hoursRes.data)
  const day = days?.find(d => d.date === date), usual = days ? usualHours(days, date) : null, wall = toAESTWallClock(new Date().toISOString(), tz)
  return {
    business: { id: businessId, name: biz.data.name as string, industry: biz.data.industry as string | null }, date, phase, ready, shift: row, overdue: phase === 'running' && date < today,
    hours: open ? { open: open.open / 60, close: open.close / 60 } : null,
    now_hour: wall.getUTCHours() + wall.getUTCMinutes() / 60,
    sales: days && usual ? { total: day?.revenue ?? 0, count: day?.transaction_count ?? 0, by_hour: day?.by_hour ?? {}, usual_by_hour: usual.by_hour, usual_days: usual.days, usual_total: usual.total } : null,
    week: days ? lastDays(days, date) : null,
    parts,
    closing: phase === 'running' ? { bills, still_on: on, till: tills.data ? { id: tills.data.id as string, opening_float: Number(tills.data.opening_float) || 0 } : null } : null,
    last_float: last.data ? Number(last.data.opening_float) || 0 : null,
  }
}

export type ShiftAnswer = { ok: true } | { ok: false; status: number; error: string }
const NOT_READY: ShiftAnswer = { ok: false, status: 503, error: 'Opening from Canopy isn’t switched on yet.' }

export async function openShift(db: SupabaseClient, businessId: string, userId: string, tz: string): Promise<ShiftAnswer> {
  const { row, ready } = await currentShift(db, businessId, businessToday(tz))
  if (!ready) return NOT_READY
  if (row?.status === 'open') return { ok: true } // a second tap, or a second screen
  if (row) { // closed earlier today: the same day carries on, and its record is written again at the next close
    const { data, error } = await db.from('canopy_shifts').update({ status: 'open', closed_at: null, closed_by: null }).eq('id', row.id).eq('business_id', businessId).eq('status', 'closed').select('id')
    if (error && error.code !== '23505') return { ok: false, status: 500, error: 'The day couldn’t be opened. Try again.' }
    return data || error ? { ok: true } : { ok: false, status: 500, error: 'The day couldn’t be opened. Try again.' }
  }
  const { error } = await db.from('canopy_shifts').insert({ business_id: businessId, business_date: businessToday(tz), opened_by: userId, opened_at: new Date().toISOString(), status: 'open' })
  if (error && error.code !== '23505') { console.error('[canopy] day not opened:', error.message); return { ok: false, status: 500, error: 'The day couldn’t be opened. Try again.' } }
  return { ok: true }
}

async function buildRecord(db: SupabaseClient, businessId: string, row: ShiftRow, tz: string, note: string): Promise<ClosingRecord> {
  const now = new Date().toISOString(), midnight = toAESTStart(row.business_date, tz), from = row.opened_at < midnight ? row.opened_at : midnight, next = addDaysYmd(row.business_date, 1), unread: string[] = []
  const get = async <T>(what: string, f: () => Promise<T>, none: T): Promise<T> => { try { return await f() } catch (e) { console.error(`[canopy] closing record, ${what}:`, (e as Error).message); unread.push(what); return none } }
  const list = async <T>(q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) => { const r = await q; if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[] }
  const [sales, days, tills, back, sheets, on, waste, low, differences, due, books, hours, bills, wages, backBefore] = await Promise.all([
    get('sales', () => getRevenueForWindow(businessId, from, now), { revenue: 0, transaction_count: 0 }),
    get('usual sales', () => getRevenueByDay(businessId, addDaysYmd(row.business_date, -28), addDaysYmd(row.business_date, -1), tz), []),
    get('cash', () => list<{ expected_cash_cents: number | null; actual_cash_cents: number | null; variance_cents: number | null }>(db.from('pos_cash_sessions').select('expected_cash_cents, actual_cash_cents, variance_cents').eq('business_id', businessId).eq('status', 'closed').gte('closed_at', from).lte('closed_at', now).order('closed_at')), []),
    get('refunds and voids', () => list<{ status: string; total_amount: number | null }>(allRows(supabaseAdmin.from('pos_sales').select('id, status, total_amount').eq('business_id', businessId).in('status', ['refunded', 'voided']).gte('created_at', from).lte('created_at', now).order('id'))), []),
    get('hours worked', () => list<{ staff_name: string | null; hours_worked: number | null }>(allRows(supabaseAdmin.from('pos_timesheets').select('id, staff_name, hours_worked').eq('business_id', businessId).gte('clock_in', from).lte('clock_in', now).order('id'))), []),
    get('who is on the clock', () => peopleOnClock(businessId), []),
    get('waste', () => list<{ cost_cents: number | null }>(allRows(supabaseAdmin.from('pos_waste_log').select('id, cost_cents').eq('business_id', businessId).gte('recorded_at', from).lte('recorded_at', now).order('id'))), []),
    get('stock levels', () => runningLow(businessId), { low: [], watched: 0 }),
    get('stock differences', async () => { const r = await supabaseAdmin.from('inventory_review_queue').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'open'); if (r.error) throw new Error(r.error.message); return r.count ?? 0 }, 0),
    get('tomorrow’s roster', () => rosteredOn({ businessId, tz }, next), []),
    get('tomorrow’s bookings', () => bookingsOn(businessId, next), []),
    get('tomorrow’s hours', () => list<{ is_closed: boolean | null }>(db.from('business_hours').select('is_closed').eq('business_id', businessId).eq('day_of_week', dayOfWeek(next)).limit(1)), []),
    get('open tables', async () => (await listBills(businessId)).length, 0),
    get('wages', () => wagesOn(businessId, row.business_date, tz), null),
    get('earlier refunds', async () => { const r = await supabaseAdmin.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', businessId).in('status', ['refunded', 'voided']).gte('created_at', toAESTStart(addDaysYmd(row.business_date, -28), tz)).lt('created_at', from); if (r.error) throw new Error(r.error.message); return r.count ?? 0 }, 0),
  ])
  const usual = usualHours(days, row.business_date), refunds = back.filter(b => b.status === 'refunded'), d = (n: number | null) => n === null ? null : n / 100
  let hoursWorked = 0, wasteCents = 0, guests = 0
  for (const b of books) guests += Number(b.party_size) || 0
  for (const w of waste) wasteCents += Number(w.cost_cents) || 0
  for (const t of sheets) hoursWorked += Number(t.hours_worked) || 0
  return {
    sales: { total: sales.revenue, count: sales.transaction_count, usual: usual.days ? usual.total : null },
    tills: tills.map(t => ({ expected: d(t.expected_cash_cents), counted: d(t.actual_cash_cents), difference: d(t.variance_cents) })),
    refunds: { count: refunds.length, total: Math.round(sumSales(back).deductions * 100) / 100 }, voids: back.length - refunds.length,
    people: { hours: Math.round(hoursWorked * 10) / 10, names: [...new Set(sheets.map(s => s.staff_name).filter((n): n is string => !!n))], still_on: on.map(p => p.name) },
    waste: { count: waste.length, cost: wasteCents / 100 },
    stock: { low: low.low, differences },
    tomorrow: { date: next, people: [...new Set(due.map(x => x.name))], bookings: books.length, guests, closed: hours.length ? hours[0].is_closed === true : null },
    open_bills: bills, note,
    wages: wages && { cost: wages.wages_cents / 100, pct: wages.pct, missing_rates: wages.unknown_pay },
    unusual: unusual({ back: back.length, back_before: backBefore, days_before: unread.includes('earlier refunds') ? 0 : days.filter(x => x.transaction_count > 0).length, cash: tills.map(t => d(t.variance_cents)), sales: sales.revenue, usual: usual.days >= 2 && !unread.includes('sales') ? usual.total : null }),
    unread,
  }
}

export async function closeShift(db: SupabaseClient, businessId: string, userId: string, tz: string, o: { note: string; leave_bills: boolean }): Promise<ShiftAnswer> {
  const { row, ready } = await currentShift(db, businessId, businessToday(tz))
  if (!ready) return NOT_READY
  if (!row) return { ok: false, status: 409, error: 'The shop isn’t open.' }
  if (row.status === 'closed') return { ok: true }
  const till = await db.from('pos_cash_sessions').select('id').eq('business_id', businessId).eq('status', 'open').limit(1)
  if (till.error) return { ok: false, status: 500, error: 'The till couldn’t be checked, so the day is still open. Try again.' }
  if (till.data?.length) return { ok: false, status: 409, error: 'A till is still open. Count its cash first.' }
  const record = await buildRecord(db, businessId, row, tz, o.note)
  if (record.open_bills && !o.leave_bills) return { ok: false, status: 409, error: `${record.open_bills === 1 ? 'A table is' : record.open_bills + ' tables are'} still unpaid.` }
  const { data, error } = await db.from('canopy_shifts').update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: userId, record }).eq('id', row.id).eq('business_id', businessId).eq('status', 'open').select('id')
  if (error || !data) { console.error('[canopy] day not closed:', error?.message); return { ok: false, status: 500, error: 'The day couldn’t be closed. Your count is saved. Try again.' } }
  return { ok: true }
}

/** CANOPY-AIR-4 — what sold on the day on screen, most money first. The same completed sales the total is added up from. A page that cannot be read throws: a short list is never passed off as the whole one. */
export async function soldItems(db: SupabaseClient, businessId: string, tz: string, limit = 7): Promise<Array<{ name: string; units: number; total: number }>> {
  const today = businessToday(tz), date = (await currentShift(db, businessId, today)).row?.business_date ?? today
  const sales = await readMoneySales(businessId, toAESTStart(date, tz), toAESTEnd(date, tz)), ids = sales.filter(x => !x.refund).map(x => x.id)
  if (!ids.length) return []
  const r = await allRowsFor(ids, some => supabaseAdmin.from('pos_sale_items').select('id, product_id, product_name, quantity, line_total').in('sale_id', some).order('id'))
  if (r.error) throw new Error(r.error.message)
  return topProducts((r.data ?? []) as unknown as Parameters<typeof topProducts>[0], limit).map(p => ({ name: p.product_name || 'No name', units: p.units, total: p.revenue }))
}
