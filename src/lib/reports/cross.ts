import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * M269 — two reports that join areas. Completed sales only, real clock-ins only. A figure that cannot be worked out is a dash, never 0.
 */
export interface Section { title: string; columns: string[]; rows: Array<Array<string | number>>; empty?: string; total_row?: Array<string | number> }
type Built = { sections: Section[]; note: string | null }
type Range = { start: string; end: string }
const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const need = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error || !r.data) throw new Error(`${what} could not be read: ${r.error?.message ?? 'no answer'}`); return r.data }

export interface SaleAt { at: string; amount: number }
export interface Shift { in: string; out: string; break_minutes: number }
/** Hours on shift, cut into the shop's own days and hours. A break is taken off evenly, because nobody writes down when it was. */
export function staffedHours(shifts: Shift[], tz: string, range: Range): { byDay: Map<string, number>; byHour: Map<number, number>; total: number } {
  const byDay = new Map<string, number>(), byHour = new Map<number, number>(), from = Date.parse(range.start), to = Math.min(Date.parse(range.end), Date.now())
  let total = 0
  const clock = clockOf(tz)
  for (const s of shifts) {
    const a = Date.parse(s.in), b = Date.parse(s.out); if (!(b > a)) continue
    const worked = Math.max(0, 1 - (Number(s.break_minutes) || 0) * 60_000 / (b - a))
    for (let t = Math.max(a, from); t < Math.min(b, to);) {
      const end = Math.min(t - (t % 1_800_000) + 1_800_000, b, to), h = ((end - t) / 3_600_000) * worked, c = clock(t) // half hours: some places are not a whole hour from UTC
      byDay.set(c.day, (byDay.get(c.day) ?? 0) + h); byHour.set(c.hour, (byHour.get(c.hour) ?? 0) + h); total += h; t = end
    }
  }
  return { byDay, byHour, total }
}
function clockOf(tz: string): (t: number) => { day: string; hour: number } {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  return t => { const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) } }
}

export function salesPerHour(sales: SaleAt[], shifts: Shift[], open: number, tz: string, range: Range): Built {
  const clock = clockOf(tz), day = new Map<string, number>(), hour = new Map<number, number>(), h = staffedHours(shifts, tz, range)
  let all = 0
  for (const s of sales) { const c = clock(Date.parse(s.at)); day.set(c.day, (day.get(c.day) ?? 0) + s.amount); hour.set(c.hour, (hour.get(c.hour) ?? 0) + s.amount); all += s.amount }
  const line = (name: string, took: number, hrs: number) => [name, money(took), hrs > 0 ? Number(hrs.toFixed(2)) : 'None clocked', hrs > 0 ? money(took / hrs) : '—']
  const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const days = [...new Set([...day.keys(), ...h.byDay.keys()])].sort(), hours = [...new Set([...hour.keys(), ...h.byHour.keys()])].sort((a, b) => a - b)
  const hourName = (n: number) => `${n % 12 || 12} ${n < 12 ? 'am' : 'pm'}`
  const columns = ['', 'Takings', 'Hours clocked', 'Takings per hour']
  return {
    sections: [
      { title: 'By day', columns: ['Day', ...columns.slice(1)], rows: days.map(d => line(dayName(d), day.get(d) ?? 0, h.byDay.get(d) ?? 0)), empty: 'No sales and nobody clocked on in these dates.', total_row: days.length > 1 ? line('Total', all, h.total) : undefined },
      { title: 'By hour of the day', columns: ['From', ...columns.slice(1)], rows: hours.map(n => line(hourName(n), hour.get(n) ?? 0, h.byHour.get(n) ?? 0)), empty: 'Nothing to show by hour.' },
    ],
    note: 'Finished sales, after discounts and before refunds, against the hours people were clocked on, less their breaks.' + (open ? ` ${open} ${open === 1 ? 'shift has' : 'shifts have'} no clock-out and ${open === 1 ? 'is' : 'are'} left out.` : '') + (h.total === 0 ? ' Nobody was clocked on in these dates, so there is no figure per hour.' : ''),
  }
}

export async function rSalesPerHour(sb: SupabaseClient, bid: string, outletId: string | null, range: Range): Promise<Built> {
  const tz = await resolveBusinessTimezone(bid), main = outletId ? await resolveOutletId(sb, bid) : null, here = (o: string | null) => !outletId || (o ?? main) === outletId
  const [sales, sheets] = await Promise.all([
    allRows(sb.from('pos_sales').select('id, created_at, total_amount, outlet_id').eq('business_id', bid).eq('status', 'completed').gte('created_at', range.start).lte('created_at', range.end).order('id')),
    // A shift that began the evening before still has hours in this range.
    allRows(sb.from('pos_timesheets').select('id, clock_in, clock_out, break_minutes, outlet_id').eq('business_id', bid).gte('clock_in', new Date(Date.parse(range.start) - 86400_000).toISOString()).lte('clock_in', range.end).order('id')),
  ])
  const rows = (need(sheets, 'hours') as Array<{ clock_in: string; clock_out: string | null; break_minutes: number | null; outlet_id: string | null }>).filter(t => here(t.outlet_id))
  const took = (need(sales, 'sales') as Array<{ created_at: string; total_amount: number; outlet_id: string | null }>).filter(s => here(s.outlet_id)).map(s => ({ at: s.created_at, amount: Number(s.total_amount) || 0 }))
  return salesPerHour(took, rows.filter(t => t.clock_out).map(t => ({ in: t.clock_in, out: t.clock_out!, break_minutes: Number(t.break_minutes) || 0 })), rows.filter(t => !t.clock_out && t.clock_in >= range.start).length, tz, range)
}

export interface ItemLine { name: string; category: string; sold: number; took: number; wasted: number; cost_cents: number; uncosted: number }
export function wasteVsSales(items: ItemLine[], category: string | null): Built {
  const rows = items.filter(i => (i.sold > 0 || i.wasted > 0) && (!category || i.category === category)).sort((a, b) => b.cost_cents - a.cost_cents || b.wasted - a.wasted || b.took - a.took)
  const cost = (i: Pick<ItemLine, 'cost_cents' | 'uncosted' | 'wasted'>) => (i.wasted === 0 ? '—' : i.cost_cents === 0 && i.uncosted ? 'Not known' : money(i.cost_cents / 100) + (i.uncosted ? ' or more' : ''))
  const share = (w: number, s: number) => (w + s > 0 ? ((w / (w + s)) * 100).toFixed(1) + '%' : '—'), n = (x: number) => Number(x.toFixed(2))
  let sold = 0, took = 0, wasted = 0, cents = 0, uncosted = 0
  for (const i of rows) { sold += i.sold; took += i.took; wasted += i.wasted; cents += i.cost_cents; uncosted += i.uncosted }
  return {
    sections: [{
      title: category ? `Waste against sales: ${category}` : 'Waste against sales', columns: ['Item', 'Sold', 'Takings', 'Thrown away', 'Share thrown away', 'What it cost'],
      rows: rows.map(i => [i.name, n(i.sold), money(i.took), n(i.wasted), share(i.wasted, i.sold), cost(i)]), empty: 'Nothing was sold or thrown away in these dates.',
      total_row: rows.length > 1 ? ['Total', n(sold), money(took), n(wasted), share(wasted, sold), cost({ cost_cents: cents, uncosted, wasted })] : undefined,
    }],
    note: 'Finished sales, less what was returned. Waste is what was written down as waste.' + (uncosted ? ` ${uncosted} waste ${uncosted === 1 ? 'entry has' : 'entries have'} no cost on record, so the real cost is higher.` : ''),
  }
}

export async function rWasteVsSales(sb: SupabaseClient, bid: string, range: Range, category: string | null): Promise<Built> {
  const [lines, waste] = await Promise.all([
    allRows(sb.from('pos_sale_items').select('id, product_id, product_name, quantity, returned_quantity, line_total, pos_sales!inner(business_id, created_at, status)').eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', range.start).lte('pos_sales.created_at', range.end).order('id')),
    allRows(sb.from('pos_waste_log').select('id, product_id, product_name, quantity, cost_cents').eq('business_id', bid).gte('recorded_at', range.start).lte('recorded_at', range.end).order('id')),
  ])
  const by = new Map<string, ItemLine>(), at = (id: string | null, name: string | null) => { const k = id ?? 'n:' + (name ?? 'Item'); const l = by.get(k) ?? { name: name ?? 'Item', category: '', sold: 0, took: 0, wasted: 0, cost_cents: 0, uncosted: 0 }; by.set(k, l); return l }
  for (const r of need(lines, 'sales') as unknown as Array<{ product_id: string | null; product_name: string | null; quantity: number | null; returned_quantity: number | null; line_total: number | null }>) {
    const q = Number(r.quantity) || 0, net = q - (Number(r.returned_quantity) || 0); if (net <= 0) continue
    const l = at(r.product_id, r.product_name); l.sold += net; l.took += (Number(r.line_total) || 0) * net / q
  }
  for (const w of need(waste, 'waste') as Array<{ product_id: string | null; product_name: string | null; quantity: number | null; cost_cents: number | null }>) {
    const l = at(w.product_id, w.product_name); l.wasted += Number(w.quantity) || 0; if (w.cost_cents == null) l.uncosted++; else l.cost_cents += Number(w.cost_cents)
  }
  const ids = [...by.keys()].filter(k => !k.startsWith('n:'))
  if (ids.length) for (const p of need(await allRowsFor(ids, some => sb.from('pos_products').select('id, name, category').eq('business_id', bid).in('id', some).order('id')), 'products') as Array<{ id: string; name: string | null; category: string | null }>) { const l = by.get(p.id)!; l.name = p.name ?? l.name; l.category = (p.category ?? '').trim() }
  return wasteVsSales([...by.values()], category)
}
