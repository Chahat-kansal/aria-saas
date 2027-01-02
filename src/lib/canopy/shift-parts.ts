/**
 * CANOPY-SHIFT-1 — what a day is made of. Each part of the business reads itself and says one sentence; the screen only
 * draws what comes back. A shop gets the parts that fit it (no kitchen in a bottle shop), and a new part is one entry in
 * PARTS, not a new screen. A part that cannot be read says so: it never says "all good" on a guess (RULE 7).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, toAESTEnd, toAESTStart } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { listBills } from '@/lib/pos/open-bills'
import { servesFood } from '@/lib/pos/kitchen-text'
import { formatAuTime } from '@/lib/trading-hours'
import { teamNow, wagesOn } from './shift-live'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'

export type PartState = 'ok' | 'look' | 'todo' | 'unknown'
export type Phase = 'before' | 'running' | 'closed'
export interface PartResult { state: PartState; line: string; href?: string; go?: string }
export interface Part extends PartResult { id: string; title: string }
export interface PartContext { db: SupabaseClient; businessId: string; industry: string | null; tz: string; date: string; phase: Phase }

interface PartDef { id: string; title: string; fits?: (c: PartContext) => boolean; read: (c: PartContext) => Promise<PartResult> }

type Res<T> = { data: T[] | null; error: { message: string } | null }
const rows = async <T>(q: PromiseLike<Res<unknown>>): Promise<T[]> => { const r = await q; if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[] }
export const some = (n: number, one: string, many: string) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`
/** "Maya", "Maya and Leo", "Maya, Leo and 3 others" */
export function names(list: string[]): string {
  const l = [...new Set(list)]
  if (l.length <= 2) return l.join(' and ')
  return l.length === 3 ? `${l[0]}, ${l[1]} and ${l[2]}` : `${l[0]}, ${l[1]} and ${l.length - 2} others`
}

export interface OnClock { id: string; staff_name: string | null; staff_member_id: string | null; clock_in: string }
export async function peopleOnClock(businessId: string): Promise<Array<OnClock & { name: string }>> {
  const sheets = await rows<OnClock>(allRows(supabaseAdmin.from('pos_timesheets').select('id, staff_name, staff_member_id, clock_in').eq('business_id', businessId).is('clock_out', null).order('id')))
  const need = [...new Set(sheets.filter(s => !s.staff_name && s.staff_member_id).map(s => s.staff_member_id as string))]
  const who = new Map((need.length ? await rows<{ id: string; first_name: string | null }>(supabaseAdmin.from('staff_members').select('id, first_name').eq('business_id', businessId).in('id', need)) : []).map(p => [p.id, p.first_name]))
  return sheets.map(s => ({ ...s, name: s.staff_name || who.get(s.staff_member_id ?? '') || 'Someone' }))
}

export async function rosteredOn(c: Pick<PartContext, 'businessId' | 'tz'>, date: string): Promise<Array<{ name: string; start_time: string }>> {
  const shifts = await rows<{ staff_name: string | null; staff_member_id: string | null; start_time: string; status: string | null }>(allRows(supabaseAdmin.from('staff_shifts')
    .select('id, staff_name, staff_member_id, start_time, status').eq('business_id', c.businessId).gte('start_time', toAESTStart(date, c.tz)).lte('start_time', toAESTEnd(date, c.tz)).order('id')))
  const live = shifts.filter(s => s.status !== 'cancelled')
  const need = [...new Set(live.filter(s => !s.staff_name && s.staff_member_id).map(s => s.staff_member_id as string))]
  const who = new Map((need.length ? await rows<{ id: string; first_name: string | null }>(supabaseAdmin.from('staff_members').select('id, first_name').eq('business_id', c.businessId).in('id', need)) : []).map(p => [p.id, p.first_name]))
  return live.map(s => ({ name: s.staff_name || who.get(s.staff_member_id ?? '') || 'Someone', start_time: s.start_time })).sort((a, b) => a.start_time.localeCompare(b.start_time))
}

export async function bookingsOn(businessId: string, date: string): Promise<Array<{ booking_time: string | null; party_size: number | null; status: string | null }>> {
  const all = await rows<{ booking_time: string | null; party_size: number | null; status: string | null }>(allRows(supabaseAdmin.from('bookings')
    .select('id, booking_time, party_size, status').eq('business_id', businessId).gte('booking_date', date).lt('booking_date', addDaysYmd(date, 1)).neq('status', 'cancelled').order('id')))
  return all.sort((a, b) => String(a.booking_time ?? '').localeCompare(String(b.booking_time ?? '')))
}

/** Products at or under the level the owner set. `watched` = how many have a level at all: with none, silence is not "all fine". */
export async function runningLow(businessId: string): Promise<{ low: string[]; watched: number }> {
  const inv = await rows<{ items_on_hand: number | null; items_reorder_level: number | null; pos_products: (StockFlags & { name: string; is_active: boolean | null; reorder_point: number | null }) | null }>(allRows(supabaseAdmin.from('pos_outlet_inventory')
    .select('id, items_on_hand, items_reorder_level, pos_products!inner(name, is_active, track_stock, track_inventory, reorder_point)').eq('business_id', businessId).order('id'))), level = (r: (typeof inv)[number]) => Number(r.items_reorder_level) || Number(r.pos_products?.reorder_point) || 0 // the shelf's own level, or else the product's, which is where the order list keeps it
  const live = inv.filter(r => level(r) > 0 && r.pos_products?.is_active !== false && isStockTracked(r.pos_products ?? {})) // a flat white is made, not counted
  return { watched: live.length, low: [...new Set(live.filter(r => Number(r.items_on_hand ?? 0) <= level(r)).map(r => r.pos_products?.name ?? 'Item'))] }
}

export const PARTS: PartDef[] = [
  {
    id: 'till', title: 'Till', async read(c) {
      const open = await rows<{ id: string; opened_at: string; opening_float: number | null }>(c.db.from('pos_cash_sessions').select('id, opened_at, opening_float').eq('business_id', c.businessId).eq('status', 'open').order('opened_at', { ascending: false }))
      const link = { href: '/pos/terminal', go: 'Open the till' }
      if (!open.length) return c.phase === 'running' ? { state: 'todo', line: 'Closed. Open it to take payments.', ...link } : { state: 'ok', line: c.phase === 'closed' ? 'Closed and counted.' : 'Opens with the shop.' }
      const old = open.filter(s => s.opened_at < toAESTStart(c.date, c.tz))
      if (old.length) { const d = new Date(old[old.length - 1].opened_at).toLocaleDateString('en-AU', { timeZone: c.tz, weekday: 'long', day: 'numeric', month: 'long' }); return { state: 'look', line: `Still open from ${d}. Its cash has not been counted.`, href: '/pos/close', go: 'Count and close it' } }
      return { state: 'ok', line: `${some(open.length, 'till', 'tills')} open, started with $${(Number(open[0].opening_float) || 0).toFixed(2)}.`, ...link }
    },
  },
  {
    id: 'people', title: 'People', async read(c) {
      const [on, due] = await Promise.all([peopleOnClock(c.businessId), rosteredOn(c, c.date)])
      const link = { href: '/dashboard/staff', go: 'See the roster' }
      if (c.phase === 'closed') return on.length ? { state: 'look', line: `${names(on.map(p => p.name))} still on the clock.`, ...link } : { state: 'ok', line: 'Everyone has clocked out.' }
      if (c.phase === 'running') {
        const t = await teamNow(c.businessId), at = (iso: string) => new Date(iso).toLocaleTimeString('en-AU', { timeZone: c.tz, hour: 'numeric', minute: '2-digit' })
        const say = [...t.missing.slice(0, 3).map(x => x + '.'), ...(t.missing.length > 3 ? [`${t.missing.length - 3} more not in yet.`] : []), ...t.breaks.slice(0, 3).map(b => b.over ? `${b.name} should have had a meal break by ${at(b.by)}.` : `${b.name} needs a meal break by ${at(b.by)}.`)]
        if (say.length) return { state: 'look', line: `${on.length ? `${names(on.map(p => p.name))} on the clock. ` : ''}${say.join(' ')}`, href: '/dashboard/staff', go: 'See who’s in' }
      }
      if (!on.length && !due.length) return { state: 'look', line: 'Nobody is rostered today.', ...link }
      if (!on.length) return { state: c.phase === 'running' ? 'look' : 'ok', line: `${names(due.map(p => p.name))} rostered, first at ${new Date(due[0].start_time).toLocaleTimeString('en-AU', { timeZone: c.tz, hour: 'numeric', minute: '2-digit' })}.`, ...link }
      return { state: 'ok', line: `${names(on.map(p => p.name))} on the clock${due.length ? `, ${some(due.length, 'person', 'people')} rostered` : ''}.`, ...link }
    },
  },
  {
    id: 'wages', title: 'Wages', fits: c => c.phase === 'running', async read(c) {
      const w = await wagesOn(c.businessId, c.date, c.tz), link = { href: '/dashboard/staff/timesheets', go: 'See timesheets' }
      const gap = w.unknown_pay ? ` ${some(w.unknown_pay, 'shift has', 'shifts have')} no pay rate on file, so ${w.unknown_pay === 1 ? 'it isn’t' : 'they aren’t'} counted.` : ''
      if (!w.wages_cents) return w.unknown_pay ? { state: 'look', line: gap.trim(), ...link } : { state: 'ok', line: 'None yet today.' }
      return { state: w.unknown_pay ? 'look' : 'ok', line: `$${(w.wages_cents / 100).toFixed(2)} so far${w.pct === null ? '' : `, ${w.pct}% of sales`}.${gap}`, ...link }
    },
  },
  {
    id: 'bills', title: 'Open tables', fits: c => servesFood(c.industry) && c.phase === 'running', async read(c) {
      const bills = await listBills(c.businessId)
      return bills.length ? { state: 'ok', line: `${some(bills.length, 'bill', 'bills')} open.`, href: '/pos/terminal', go: 'Open the till' } : { state: 'ok', line: 'None open.' }
    },
  },
  {
    id: 'kitchen', title: 'Kitchen', fits: c => servesFood(c.industry) && c.phase === 'running', async read(c) {
      const t = await rows<{ fired_at: string | null }>(allRows(supabaseAdmin.from('pos_kds_tickets').select('id, fired_at').eq('business_id', c.businessId).in('status', ['fired', 'in_progress', 'preparing']).gte('fired_at', toAESTStart(c.date, c.tz)).order('id')))
      const late = t.filter(x => x.fired_at && Date.now() - new Date(x.fired_at).getTime() > 15 * 60_000).length
      return { state: late ? 'look' : 'ok', line: t.length ? `${some(t.length, 'item', 'items')} being made${late ? `, ${late} waiting over 15 minutes` : ''}.` : 'Nothing waiting.', href: '/pos/kitchen', go: 'See the kitchen' }
    },
  },
  {
    id: 'bookings', title: 'Bookings', fits: c => c.phase !== 'closed', async read(c) {
      const b = await bookingsOn(c.businessId, c.date), people = b.reduce((s, x) => s + (Number(x.party_size) || 0), 0)
      const first = b.find(x => x.booking_time)?.booking_time
      return { state: 'ok', line: b.length ? `${some(b.length, 'booking', 'bookings')}${people ? ` for ${some(people, 'person', 'people')}` : ''}${first ? `, first at ${formatAuTime(first.slice(0, 5))}` : ''}.` : 'None today.', href: '/dashboard/bookings', go: 'See bookings' }
    },
  },
  {
    id: 'stock', title: 'Stock', async read(c) {
      const [{ low, watched }, waiting] = await Promise.all([runningLow(c.businessId), supabaseAdmin.from('inventory_review_queue').select('id', { count: 'exact', head: true }).eq('business_id', c.businessId).eq('status', 'open')])
      if (waiting.error) throw new Error(waiting.error.message)
      const count = waiting.count ?? 0
      const say = [low.length ? `${names(low)} running low.` : watched ? 'Nothing under its reorder level.' : 'No reorder levels set, so low stock can’t be spotted.', count ? `${some(count, 'count difference waits', 'count differences wait')} for you.` : '']
      return { state: low.length || count || !watched ? 'look' : 'ok', line: say.filter(Boolean).join(' '), href: '/dashboard/inventory', go: 'See stock' }
    },
  },
  {
    id: 'decisions', title: 'Your say', async read(c) {
      const r = await c.db.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', c.businessId).eq('status', 'pending')
      if (r.error) throw new Error(r.error.message)
      return r.count ? { state: 'look', line: `Aria has ${some(r.count, 'thing', 'things')} waiting for your yes or no.`, href: '/dashboard/approvals', go: 'Decide' } : { state: 'ok', line: 'Nothing waiting for you.' }
    },
  },
]

/** Every part that fits this shop now, read side by side. One that fails is shown as unread, and never holds up the others. */
export async function readParts(c: PartContext, defs: PartDef[] = PARTS): Promise<Part[]> {
  return Promise.all(defs.filter(d => !d.fits || d.fits(c)).map(async d => {
    try { return { id: d.id, title: d.title, ...await d.read(c) } }
    catch (e) { console.error(`[canopy] ${d.id} could not be read:`, (e as Error).message); return { id: d.id, title: d.title, state: 'unknown' as const, line: 'Couldn’t be read just now.' } }
  }))
}
