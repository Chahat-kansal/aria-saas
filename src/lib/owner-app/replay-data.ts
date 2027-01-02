import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueByDay, getRevenueForWindow, readMoneySales } from '@/lib/aria/revenue-snapshot'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, toAESTEnd, toAESTStart, toAESTWallClock, todayAEST } from '@/lib/date-au'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { bookingsOn, rosteredOn } from '@/lib/canopy/shift-parts'
import { daySpan, type HoursRow } from '@/lib/trading-hours'
import { dayName } from '@/lib/owner-phone/space'
import { forecast, frame, hourlyBy, takenBy, whatOf, type Film, type FilmSale } from '@/lib/owner-phone/replay'

/** ARIA-PHONE-7 — what the Time machine plays. Read only; the takings are the same completed sales every other screen adds up; a failed read throws. */
const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(what + ' failed: ' + r.error.message); return (r.data ?? []) as T }
const dow = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()
const BACK = 182

/** Every day with a sale in the last half year, oldest first, and the next day the shop is open. */
export async function loadDays(businessId: string): Promise<{ today: string; next: string | null; days: { date: string; revenue: number; sales: number }[] }> {
  const tz = await resolveBusinessTimezone(businessId), today = todayAEST(tz)
  const [days, hours] = await Promise.all([getRevenueByDay(businessId, addDaysYmd(today, -BACK - 180), today, tz), supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId)])
  const rows = must(hours, 'opening hours') as HoursRow[], ahead = Array.from({ length: 7 }, (_, i) => addDaysYmd(today, i + 1))
  return { today, next: rows.length ? ahead.find(d => daySpan(rows.find(r => Number(r.day_of_week) === dow(d)))) ?? null : ahead[0], days: days.map(d => ({ date: d.date, revenue: d.revenue, sales: d.transaction_count })) }
}

export async function loadFilm(businessId: string, date: string, now = new Date()): Promise<Film> {
  const tz = await resolveBusinessTimezone(businessId), today = todayAEST(tz)
  if (date > today) return loadNext(businessId, date, tz)
  const start = toAESTStart(date, tz), end = toAESTEnd(date, tz), minute = (iso: string) => (Date.parse(toAESTWallClock(iso, tz).toISOString()) - Date.parse(date + 'T00:00:00Z')) / 60_000
  const [money, sold, sheets, moves, before, took] = await Promise.all([
    readMoneySales(businessId, start, end),
    allRows<Record<string, unknown>>(supabaseAdmin.from('pos_sales').select('id, sale_completed_at, table_id').eq('business_id', businessId).eq('status', 'completed').gte('created_at', start).lte('created_at', end).order('id')),
    allRows<Record<string, unknown>>(supabaseAdmin.from('pos_timesheets').select('id, staff_name, staff_member_id, clock_in, clock_out').eq('business_id', businessId).gte('clock_in', start).lte('clock_in', end).order('id')),
    allRows<Record<string, unknown>>(supabaseAdmin.from('stock_movements').select('id, item_id, created_at').eq('business_id', businessId).lte('new_stock', 0).eq('movement_type', 'sale').gte('created_at', start).lte('created_at', end).order('id')),
    getRevenueByDay(businessId, addDaysYmd(date, -BACK), addDaysYmd(date, -1), tz),
    getRevenueForWindow(businessId, start, end), // the day's total, from where every other screen gets it
  ])
  const more = new Map(must(sold, 'sales').map(s => [String(s.id), s])), paid = money.filter(s => !s.refund), ids = paid.map(s => s.id), lines = new Map<string, { name: string; qty: number }[]>()
  if (ids.length) for (const i of must(await allRowsFor<Record<string, unknown>>(ids, some => supabaseAdmin.from('pos_sale_items').select('id, sale_id, product_name, quantity').eq('business_id', businessId).in('sale_id', some).order('id')), 'items')) { const k = String(i.sale_id); lines.set(k, [...(lines.get(k) ?? []), { name: String(i.product_name ?? 'Item'), qty: Number(i.quantity ?? 0) }]) }
  const people = must(sheets, 'time sheets'), nameless = [...new Set(people.filter(p => !p.staff_name && p.staff_member_id).map(p => String(p.staff_member_id)))]
  const who = new Map((nameless.length ? must(await allRowsFor<{ id: string; first_name: string | null }>(nameless, some => supabaseAdmin.from('staff_members').select('id, first_name').eq('business_id', businessId).in('id', some).order('id')), 'staff') : []).map(p => [p.id, p.first_name]))
  const empty = must(moves, 'stock'), items = [...new Set(empty.map(m => m.item_id).filter((v): v is string => typeof v === 'string'))]
  const named = new Map((items.length ? must(await allRowsFor<{ id: string; name: string }>(items, some => supabaseAdmin.from('pos_products').select('id, name').eq('business_id', businessId).in('id', some).order('id')), 'products') : []).map(p => [p.id, p.name]))

  const sales: FilmSale[] = paid.map(s => {
    const m = more.get(s.id), opened = minute(s.created_at), done = m?.sale_completed_at ? minute(String(m.sale_completed_at)) : opened, at = done >= opened && done - opened < 12 * 60 ? done : opened, table = typeof m?.table_id === 'string' ? m.table_id : null
    return { id: s.id, at, from: table && at - opened > 2 ? opened : null, total: Number(s.total_amount) || 0, what: whatOf(lines.get(s.id) ?? []), table }
  }).sort((a, b) => a.at - b.at)
  const isToday = date === today, nowAt = isToday ? minute(now.toISOString()) : null
  const shifts = people.map(p => ({ name: String(p.staff_name || who.get(String(p.staff_member_id ?? '')) || 'Someone').split(' ')[0], in: minute(String(p.clock_in)), out: p.clock_out ? minute(String(p.clock_out)) : null })).sort((a, b) => a.in - b.in)
  // a clock nobody stopped says when they came and not when they left: they stay until the last sale, never through the night
  const last = Math.max(...sales.map(s => s.at), ...shifts.map(s => s.in), 0)
  const same = before.filter(d => d.transaction_count > 0 && dow(d.date) === dow(date)), four = same.slice(-4), by: Record<string, number> = {}
  for (const d of four) for (const [h, v] of Object.entries(d.by_hour)) by[h] = (by[h] ?? 0) + Number(v) / four.length
  const top = [...same].sort((a, b) => b.revenue - a.revenue)[0] ?? null, name = dayName(date)
  const marks = [...sales.map(s => s.at), ...shifts.map(s => s.in), ...shifts.map(s => s.out ?? NaN).filter(v => v < 30 * 60)]
  return {
    date, kind: isToday ? 'today' : 'past', now: nowAt, ...frame(marks, nowAt && sales.length ? nowAt : null), sales, total: Math.round(took.revenue * 100) / 100,
    refunds: money.filter(s => s.refund).length, shifts: shifts.map(s => ({ ...s, out: s.out ?? (isToday ? null : last) })),
    out: [...new Map(empty.flatMap(m => { const n = named.get(String(m.item_id)); return n ? [[n, { at: minute(String(m.created_at)), name: n }] as const] : [] })).values()],
    usual: four.length >= 2 ? { label: 'a usual ' + name, by_hour: by, total: hourlyBy(by, Infinity), days: four.length } : null,
    best: top ? { label: 'your best ' + name, by_hour: top.by_hour as Record<string, number>, total: top.revenue, date: top.date } : null,
    tables_known: sales.filter(s => s.table).length,
  }
}

/** A day that has not happened. What is booked and who is rostered is certain; the rest is drawn from the same weekday before, or not at all. */
async function loadNext(businessId: string, date: string, tz: string): Promise<Film> {
  const back = Array.from({ length: 8 }, (_, i) => addDaysYmd(date, -7 * (i + 1))).filter(d => d < todayAEST(tz))
  const [days, roster, booked] = await Promise.all([
    Promise.all(back.map(async d => (await readMoneySales(businessId, toAESTStart(d, tz), toAESTEnd(d, tz))).filter(s => !s.refund).map(s => ({ at: (Date.parse(toAESTWallClock(s.created_at, tz).toISOString()) - Date.parse(d + 'T00:00:00Z')) / 60_000, total: Number(s.total_amount) || 0 })))),
    rosteredOn({ businessId, tz }, date), bookingsOn(businessId, date),
  ])
  const used = days.filter(d => d.length).slice(0, 4), sales = forecast(used) ?? []
  const shifts = roster.map(r => ({ name: r.name.split(' ')[0], in: (Date.parse(toAESTWallClock(r.start_time, tz).toISOString()) - Date.parse(date + 'T00:00:00Z')) / 60_000, out: null }))
  let guests = 0; for (const b of booked) guests += Number(b.party_size) || 0
  return { date, kind: 'next', now: null, ...frame([...sales.map(s => s.at), ...shifts.map(s => s.in)], null), sales, total: Math.round(takenBy({ sales }, Infinity).sum), refunds: 0, shifts, out: [], usual: null, best: null, basis: used.length, booked: { count: booked.length, guests }, tables_known: 0 }
}
