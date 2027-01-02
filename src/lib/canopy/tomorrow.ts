/**
 * CANOPY-TOMORROW-1 — at close, the next trading day is already worked out: what to order, from whom, and who is on. Server only.
 * Nothing is a second opinion: levels come from par-levels, orders go out through buying, people through the roster's own steps.
 * Reading never writes. Everything that is sent or saved is in the owner's yes, and each part answers for itself.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { madeHere, loadSuppliers, onOrder, orderLines, putShift } from '@/lib/aria-live/load'
import { crateOf } from '@/lib/aria-live/pack'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { productSupplierMap, supplierCost } from '@/lib/inventory/buying'
import { computeParReadonly } from '@/lib/inventory/par-levels'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { packConversion } from '@/lib/inventory/uom'
import { allRowsFor } from '@/lib/pos/read-all'
import { loadAuto } from '@/lib/staff/auto-roster-store'
import { candidatesFor, findGap, type Candidate } from '@/lib/staff/cover'
import { syncNotices } from '@/lib/staff/notices-store'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { mondayOf } from '@/lib/staff/schedule-week'
import { draftRosterWeek } from '@/lib/staff/scheduler-load'
import { fillOpenShift, loadPicture, reassignShift } from '@/lib/staff/shift-requests-store'
import { nextCutoff } from '@/lib/suppliers/cutoff'
import { usualHours } from './shift'
import { bookingsOn } from './shift-parts'
import { dow, labelFor, nextDelivery, nextTradingDay, span, whyOrder, type PlanDone, type PlanGap, type PlanLine, type PlanOrder, type PlanShift, type PlanYes, type TomorrowPlan } from './tomorrow-plan'

const MOST_LINES = 40
const read = <T>(what: string, r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(`${what} read failed: ${r.error.message}`); return (r.data ?? []) as T }
const first = (name: string) => name.split(' ')[0]

async function planOrders(bid: string, today: string, tz: string): Promise<Pick<TomorrowPlan, 'orders' | 'no_supplier' | 'suppliers' | 'on_the_way' | 'to_ring'>> {
  const [par, going, recipe, suppliers, days] = await Promise.all([computeParReadonly(supabaseAdmin, bid), onOrder(bid), madeHere(bid), loadSuppliers(bid),
    supabaseAdmin.from('pos_suppliers').select('id, delivery_days, order_cutoff_days').eq('business_id', bid).limit(200).then(r => new Map(read<Array<{ id: string; delivery_days: number[] | null; order_cutoff_days: number[] | null }>>('pos_suppliers', r).map(s => [s.id, s])))])
  const low = par.rows.filter(r => r.below_reorder && !r.review && !r.no_history && r.suggested_qty > 0 && !recipe.has(r.product_id)).sort((a, b) => (a.days_of_cover ?? 0) - (b.days_of_cover ?? 0))
  const on_the_way = low.filter(r => going.sent.has(r.product_id)).map(r => r.name), to_ring = low.filter(r => !going.sent.has(r.product_id) && going.kept.has(r.product_id)).map(r => r.name)
  const need = low.filter(r => !going.sent.has(r.product_id) && !going.kept.has(r.product_id)).slice(0, MOST_LINES), ids = need.map(r => r.product_id)
  if (!need.length) return { orders: [], no_supplier: [], suppliers: [], on_the_way, to_ring }
  const [from, costs, packs] = await Promise.all([productSupplierMap(supabaseAdmin, bid, ids, new Map(suppliers.map(s => [s.id, s.name]))), resolveCostBatch(supabaseAdmin, bid, null),
    allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id, unit, purchase_uom, purchase_uom_qty').eq('business_id', bid).in('id', some).order('id')).then(r => new Map(read<Array<{ id: string } & Parameters<typeof packConversion>[0]>>('pos_products', r).map(p => [p.id, p])))])
  const groups = new Map<string, PlanOrder>(), no_supplier: PlanLine[] = [], card = (s: (typeof suppliers)[number]) => ({ supplier_id: s.id, supplier: s.name, has_email: s.has_email && !!process.env.RESEND_API_KEY, takes: ((c) => c && labelFor(c.date, today))(nextCutoff(days.get(s.id)?.order_cutoff_days, tz)), arrives: nextDelivery(days.get(s.id)?.delivery_days, today) })
  const priced = await Promise.all(need.map(async r => { const s = from.get(r.product_id); return { r, s, list: s ? await supplierCost(supabaseAdmin, bid, s.id, r.product_id) : null } }))
  for (const { r, s, list } of priced) {
    const who = s && suppliers.find(x => x.id === s.id)
    const pack = packConversion(packs.get(r.product_id) ?? {} as Parameters<typeof packConversion>[0]), cost = list ?? costs.get(r.product_id)?.cost ?? null, qty = Math.ceil(r.suggested_qty)
    const line: PlanLine = { id: r.product_id, name: r.name, qty, step: crateOf(qty, pack.ok ? pack.factor : null), cost: cost !== null && cost > 0 ? cost : null, why: whyOrder({ on_hand: r.on_hand, per_day: r.units_per_day, sure: r.cover_confidence === 'ok' }) }
    if (!who) { no_supplier.push(line); continue }
    const g = groups.get(who.id) ?? { ...card(who), lines: [] }
    g.lines.push(line); groups.set(who.id, g)
  }
  return { orders: [...groups.values()].sort((a, b) => b.lines.length - a.lines.length), no_supplier, suppliers: no_supplier.length ? suppliers.map(card) : [], on_the_way, to_ring }
}

const picksOf = (l: Candidate[]) => l.filter(c => !c.busy).slice(0, 5).map(c => ({ id: c.id, first: c.first, cost_cents: c.cost_cents, note: [c.over_38 ? `already on ${c.hours_week} hours` : '', c.has_skill === false ? 'other role' : ''].filter(Boolean).join(', ') }))

async function planPeople(bid: string, date: string, tz: string, open: boolean, hours: boolean): Promise<Pick<TomorrowPlan, 'on' | 'usual_people' | 'gaps' | 'build' | 'roster_note'>> {
  const monday = mondayOf(date), sunday = addDaysYmd(monday, 6), [week, past] = await Promise.all([loadPicture(bid, monday, sunday), loadPicture(bid, addDaysYmd(date, -28), addDaysYmd(date, -1))])
  const due = week.days.shifts.filter(s => s.start_time.slice(0, 10) === date && s.source === 'roster'), off = due.filter(s => s.absent || s.decline_reason), on = due.filter(s => !s.absent && !s.decline_reason).sort((a, b) => a.start_time.localeCompare(b.start_time))
  const later = (naive: string) => shiftInstant(naive, tz).getTime() > Date.now()
  const holes = [...week.days.open.filter(o => o.start_time.slice(0, 10) === date && later(o.start_time)).map(o => o.id), ...off.filter(s => later(s.start_time)).map(s => s.id)].slice(0, 6)
  const gaps: PlanGap[] = []
  for (const id of holes) {
    const g = findGap(week, id); if (!g) continue
    const c = await candidatesFor(bid, g, week), role = g.role?.toLowerCase() ?? ''
    gaps.push({ id, title: g.from ? `${first(g.from.name)} can’t work` : role ? `A ${role} shift is empty` : 'A shift is empty', when: span(g.start, g.end), picks: picksOf(c.people) })
  }
  // The same weekday over the last four weeks, days with somebody on. Two such days before it is called usual.
  const counts = [7, 14, 21, 28].map(n => new Set(past.days.shifts.filter(s => !s.absent && s.start_time.slice(0, 10) === addDaysYmd(date, -n)).map(s => s.staff_member_id)).size).filter(Boolean).sort((a, b) => a - b)
  const out = { on: on.map(s => ({ name: s.staff_name, when: span(s.start_time, s.end_time) })), usual_people: counts.length >= 2 ? counts[Math.floor((counts.length - 1) / 2)] : null, gaps, build: [] as PlanShift[], roster_note: null as string | null }
  if (due.length || gaps.length || !open) return out
  // Nobody at all: the day as the roster page would draft it. A week Aria builds by herself is left to her, or one day would stop the whole week being built.
  if (!week.days.shifts.some(s => s.source === 'roster' && s.start_time.slice(0, 10) >= monday && s.start_time.slice(0, 10) <= sunday) && (await loadAuto(bid)).on) return { ...out, roster_note: 'Aria builds this week’s roster by herself. It hasn’t been built yet.' }
  const d = await draftRosterWeek(bid, monday), mine = d.shifts.filter(s => s.start_time.slice(0, 10) === date && later(s.start_time))
  out.build = mine.map((s, i) => ({ key: `${s.staff_member_id}-${i}`, staff_id: s.staff_member_id, name: s.staff_name, start: s.start_time.slice(0, 16), end: s.end_time.slice(0, 16), break_minutes: s.break_minutes, role: s.role, outlet_id: d.outlet_id, cost_cents: s.cost_cents > 0 ? s.cost_cents : null, when: span(s.start_time, s.end_time) }))
  if (!mine.length) out.roster_note = hours ? 'Nobody is rostered, and nobody on the team is free to be put on.' : 'Nobody is rostered. There are no opening hours saved for this day, so I can’t plan who you need.'
  return out
}

/** `after` = the day on screen. Once that day is over, the plan is for today. */
export async function planTomorrow(db: SupabaseClient, bid: string, after: string): Promise<TomorrowPlan> {
  const tz = await resolveBusinessTimezone(bid), today = businessToday(tz), from = addDaysYmd(after, 1) < today ? today : addDaysYmd(after, 1), unread: string[] = []
  const get = async <T>(what: string, f: () => Promise<T>, none: T): Promise<T> => { try { return await f() } catch (e) { console.error(`[canopy] tomorrow, ${what}:`, e instanceof Error ? e.message : String(e)); unread.push(what); return none } }
  const hours = await get('opening hours', async () => read<Array<{ day_of_week: number; is_closed: boolean | null }>>('business_hours', await db.from('business_hours').select('day_of_week, is_closed').eq('business_id', bid).order('day_of_week').limit(50)), [] as Array<{ day_of_week: number; is_closed: boolean | null }>), closed = hours.filter(h => h.is_closed).map(h => Number(h.day_of_week))
  const { date, skipped } = nextTradingDay(from, closed)
  const [stock, people, days, books] = await Promise.all([
    get('stock', () => planOrders(bid, today, tz), { orders: [], no_supplier: [], suppliers: [], on_the_way: [], to_ring: [] }),
    get('the roster', () => planPeople(bid, date, tz, !closed.includes(dow(date)), hours.some(h => Number(h.day_of_week) === dow(date))), { on: [], usual_people: null, gaps: [], build: [], roster_note: null }),
    get('usual sales', () => getRevenueByDay(bid, addDaysYmd(date, -28), addDaysYmd(date, -1), tz), []),
    get('bookings', () => bookingsOn(bid, date), null),
  ])
  const usual = usualHours(days, date)
  return { date, label: labelFor(date, today), skipped, usual: usual.days >= 2 ? usual.total : null, bookings: books && { count: books.length, guests: books.reduce((t, b) => t + (Number(b.party_size) || 0), 0) }, ...stock, ...people, unread }
}

/** The owner's yes. Each order and each person stands alone: one that fails is named, and the rest still happen. */
export async function doTomorrow(bid: string, y: PlanYes): Promise<PlanDone[]> {
  const done: PlanDone[] = [], failed = (e: unknown) => { console.error('[canopy] tomorrow:', e instanceof Error ? e.message : String(e)) }
  for (const o of y.orders) {
    const r = await orderLines(bid, o.supplier_id, o.lines.map(l => ({ product_id: l.id, quantity: l.qty }))).catch((e: unknown) => { failed(e); return { ok: false as const, error: 'An order couldn’t be saved, so it was not sent.' } })
    if (!r.ok) { done.push({ ok: false, text: r.error }); continue }
    const what = `${r.lines} ${r.lines === 1 ? 'item' : 'items'}`, left = r.skipped.length ? ` ${r.skipped.join(', ')} ${r.skipped.length === 1 ? 'was' : 'were'} left out: already on order.` : ''
    done.push(r.sent ? { ok: true, text: `${r.supplier} has your order for ${what} (${r.order_number}).${left}` } : { ok: r.kept, text: r.kept ? `${r.supplier}’s order for ${what} is written up (${r.order_number}). There’s no email for them, so ring it through.${left}` : `${r.supplier}’s order (${r.order_number}) is saved, but the email didn’t go. Ring it through.${left}` })
  }
  const weeks = new Map<string, Awaited<ReturnType<typeof loadPicture>>>()
  for (const f of y.fill) {
    const r = await (async () => {
      const monday = mondayOf(y.date), pic = weeks.get(monday) ?? await loadPicture(bid, monday, addDaysYmd(monday, 6)); weeks.set(monday, pic)
      const g = findGap(pic, f.id); if (!g) return { ok: false as const, error: 'A shift had already been filled or taken off.' }
      // Somebody who can work it is already on it: the same yes again must never take them off.
      const held = pic.days.shifts.find(x => x.id === f.id && x.source === 'roster'); if (held && !held.absent && !held.decline_reason) return { ok: false as const, error: `${first(held.staff_name)} is already on that shift.` }
      return g.kind === 'open' ? fillOpenShift(bid, f.id, f.staff_id, false) : reassignShift(bid, g.week_start, f.id, f.staff_id, { from: g.from?.id, agreed: false })
    })().catch((e: unknown) => { failed(e); return { ok: false as const, error: 'A shift couldn’t be saved. It is still empty.' } })
    done.push(r.ok ? { ok: true, text: `${first(r.name)} is on${r.published ? '.' : ', on a roster you haven’t published yet.'}` } : { ok: false, text: r.error })
  }
  for (const s of y.build) {
    const r = await putShift(bid, s).catch((e: unknown) => { failed(e); return { ok: false as const, error: 'A shift couldn’t be saved.' } })
    done.push(r.ok ? { ok: true, text: `${first(r.name)} is on, ${span(s.start, s.end)}${r.published ? '.' : ', on a roster you haven’t published yet.'}` } : { ok: false, text: r.error })
  }
  if (y.fill.length || y.build.length) try { await syncNotices(bid) } catch (e) { failed(e) }
  return done
}
