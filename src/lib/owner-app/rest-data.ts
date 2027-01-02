/**
 * ARIA-PHONE-7 — Clock off. Reads the shop the way an owner would before leaving it, keeps the rest itself (one agent_settings document, no table of its own), and
 * every five minutes wakes an owner who is off, once for each thing they chose. Nothing here changes the shop. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, toAESTHourStart, toAESTStart, toAESTWallClock, todayAEST } from '@/lib/date-au'
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { salesToday } from '@/lib/money/trading-day'
import { allRows } from '@/lib/pos/read-all'
import { listBills } from '@/lib/pos/open-bills'
import { names, peopleOnClock, rosteredOn, runningLow, some } from '@/lib/canopy/shift-parts'
import { LONGEST_SHIFT_HOURS } from '@/lib/staff/time-clock'
import { daySpan, lastNight, spanAt, type HoursRow } from '@/lib/trading-hours'
import { loadPhoneActions } from './phone-data'
import { pushToDevices } from '@/lib/push/notifyOwner'
import { dayName } from '@/lib/owner-phone/space'
import { clockOf } from '@/lib/owner-phone/replay'
import { BLIND, BLIND_AFTER, howLong, normaliseRest, resting, wakesIn, type Check, type Facts, type RestDoc, type Until, type WakeSet, type Woke } from '@/lib/owner-phone/rest'

const KEY = 'owner_rest' as const
const must = <T>(r: { data: unknown; error: { message: string } | null }, what: string): T[] => { if (r.error) throw new Error(what + ' not read: ' + r.error.message); return (r.data ?? []) as T[] }
const $ = (n: number) => '$' + Math.round(n).toLocaleString('en-AU')
export const loadRest = async (bid: string) => normaliseRest((await loadDoc(bid, KEY)).config)

interface Hours { known: boolean; open: boolean; open_for: number | null; shut_for: number | null; today: string; tz: string; tomorrow: { date: string; open: boolean | null } }
async function hoursNow(bid: string, now: Date): Promise<Hours> {
  const tz = await resolveBusinessTimezone(bid), today = todayAEST(tz), wall = toAESTWallClock(now.toISOString(), tz), dow = wall.getUTCDay(), m = wall.getUTCHours() * 60 + wall.getUTCMinutes()
  const rows = must<HoursRow>(await supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', bid), 'opening hours'), run = spanAt(rows, dow, m), day = daySpan(rows.find(r => Number(r.day_of_week) === dow)), late = lastNight(rows, dow, m, 360), next = rows.find(r => Number(r.day_of_week) === (dow + 1) % 7)
  return {
    known: rows.length > 0, open: !!run, open_for: run ? (run.dow === dow ? m : m + 1440) - run.span.open : null,
    shut_for: run ? null : day && m >= day.close ? m - day.close : late && late.minute >= late.span.close ? late.minute - late.span.close : null,
    today, tz, tomorrow: { date: addDaysYmd(today, 1), open: next ? !!daySpan(next) : null },
  }
}
const waitingOrders = async (bid: string, now: number) => must<{ id: string; order_number: string | null; created_at: string }>(await allRows(supabaseAdmin.from('pos_online_orders').select('id, order_number, created_at').eq('business_id', bid).eq('status', 'pending').gte('created_at', new Date(now - 2 * 864e5).toISOString()).order('id')), 'online orders')
const openTills = async (bid: string) => must<{ id: string; opened_at: string }>(await supabaseAdmin.from('pos_cash_sessions').select('id, opened_at').eq('business_id', bid).eq('status', 'open'), 'tills')
const lastSale = async (bid: string) => { const r = must<{ created_at: string }>(await supabaseAdmin.from('pos_sales').select('created_at').eq('business_id', bid).eq('status', 'completed').not('is_training', 'is', true).order('created_at', { ascending: false }).limit(1), 'the last sale'); return r[0] ? Date.parse(r[0].created_at) : null }

/** Everything an owner would look at before going home, side by side. One that cannot be read says so. */
export async function checkShop(bid: string, slug: string, name: string, now = new Date()): Promise<{ checks: Check[]; open: boolean | null }> {
  const t = now.getTime()
  let h: Hours | null = null; try { h = await hoursNow(bid, now) } catch (e) { console.error('[rest] hours:', (e as Error).message) }
  const open = h?.known ? h.open : null, tz = h?.tz ?? 'Australia/Melbourne', at = (iso: string) => new Date(iso).toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' })
  const one = async (id: string, title: string, f: () => Promise<Omit<Check, 'id' | 'title'>>): Promise<Check> => { try { return { id, title, ...(await f()) } } catch (e) { console.error('[rest] ' + id + ':', (e as Error).message); return { id, title, state: 'unknown', line: 'I could not read this just now.' } } }
  const checks = await Promise.all([
    one('sales', 'Sales', async () => {
      const [d, last] = await Promise.all([salesToday(bid, now), lastSale(bid)]), gone = last ? Math.floor((t - last) / 60_000) : null, sum = d.transaction_count ? $(d.revenue) + ' from ' + some(d.transaction_count, 'sale', 'sales') : 'No sales today'
      if (open && h!.open_for! >= 60 && (gone === null || gone >= 60)) return { state: 'look', line: sum + '. ' + (d.transaction_count ? 'The last one was ' + howLong(gone! * 60_000) + ' ago.' : 'You have been open ' + howLong(h!.open_for! * 60_000) + '.'), href: '/owner/' + slug + '/live', go: 'See sales' }
      return { state: 'ok', line: sum + (open && d.transaction_count && gone !== null ? '. The last one was ' + (gone < 1 ? 'just now' : howLong(gone * 60_000) + ' ago') : '') + '.' }
    }),
    one('till', 'The till', async () => {
      const l = await openTills(bid)
      if (!l.length) return { state: 'ok', line: open ? 'No till is open.' : 'Closed and counted.' }
      const old = l.filter(x => Date.parse(x.opened_at) < Date.parse(toAESTStart(todayAEST(tz), tz)) && !open)
      if (old.length || open === false) return { state: 'look', line: (l.length === 1 ? 'Still open, and its cash has' : l.length + ' are still open, and their cash has') + ' not been counted.', href: '/pos/close', go: 'Count it' }
      return { state: 'ok', line: some(l.length, 'till is', 'tills are') + ' open.' }
    }),
    one('bills', 'Tables', async () => { const n = (await listBills(bid)).length; return !n ? { state: 'ok', line: 'No open bills.' } : open === false ? { state: 'look', line: some(n, 'bill is', 'bills are') + ' not paid, and you are closed.', href: '/owner/' + slug + '/space/shop', go: 'See them' } : { state: 'ok', line: some(n, 'bill', 'bills') + ' open. They are being served.' } }),
    one('people', 'Your team', async () => {
      const [on, acts] = await Promise.all([peopleOnClock(bid), loadPhoneActions(bid, name, now)]), stuck = on.filter(p => t - Date.parse(p.clock_in) > LONGEST_SHIFT_HOURS * 36e5), link = { href: '/dashboard/staff', go: 'See the team' }
      if (acts.late_staff.length) return { state: 'look', line: names(acts.late_staff.map(l => l.name)) + ' should be there and ' + (acts.late_staff.length === 1 ? 'has' : 'have') + ' not clocked in.', ...link }
      if (stuck.length) return { state: 'look', line: names(stuck.map(p => p.name)) + (stuck.length === 1 ? ' has' : ' have') + ' been on the clock since ' + new Date(stuck[0].clock_in).toLocaleDateString('en-AU', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }) + '. It may have been forgotten.', ...link }
      if (on.length && open === false && (h!.shut_for ?? 999) >= 60) return { state: 'look', line: names(on.map(p => p.name)) + ' still on the clock after closing.', ...link }
      return { state: 'ok', line: on.length ? names(on.map(p => p.name)) + (on.length === 1 ? ' is' : ' are') + ' there.' : open ? 'Nobody is on the clock, and nobody is late.' : 'Everyone has clocked out.' }
    }),
    one('orders', 'Online orders', async () => { const l = await waitingOrders(bid, t); return l.length ? { state: 'look', line: some(l.length, 'order is', 'orders are') + ' waiting for somebody to take ' + (l.length === 1 ? 'it' : 'them') + '.', href: '/pos/online-orders', go: 'See orders' } : { state: 'ok', line: 'None waiting.' } }),
    one('tomorrow', 'Tomorrow', async () => {
      const d = h ?? await hoursNow(bid, now), who = await rosteredOn({ businessId: bid, tz }, d.tomorrow.date), ever = who.length > 0 || (await supabaseAdmin.from('staff_shifts').select('id', { count: 'exact', head: true }).eq('business_id', bid).gte('start_time', new Date(t - 28 * 864e5).toISOString()).then(r => { if (r.error) throw new Error(r.error.message); return (r.count ?? 0) > 0 }))
      if (d.tomorrow.open === false && !who.length) return { state: 'ok', line: 'You are closed.' }
      if (who.length) return { state: 'ok', line: names(who.map(w => w.name)) + ' from ' + at(who[0].start_time) + '.' }
      // a shop that never rosters anybody is not missing anybody
      return ever ? { state: 'look', line: 'You open on ' + dayName(d.tomorrow.date) + ' and nobody is rostered.', href: '/dashboard/staff', go: 'Open the roster' } : { state: 'ok', line: d.tomorrow.open ? 'You are open. No roster is used here.' : 'Nothing is planned.' }
    }),
    one('stock', 'Stock', async () => { const { low, watched } = await runningLow(bid); return low.length ? { state: 'later', line: names(low) + ' running low. It can wait until tomorrow.', href: '/owner/' + slug + '/space/shelf', go: 'See the shelf' } : { state: 'ok', line: watched ? 'Nothing under its level.' : 'No levels are set, so I can’t spot what is low.' } }),
    one('waiting', 'Your answers', async () => { const r = await supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'pending'); if (r.error) throw new Error(r.error.message); return r.count ? { state: 'later', line: some(r.count, 'thing is', 'things are') + ' kept here for you.' } : { state: 'ok', line: 'Nothing is waiting for you.' } }),
  ])
  if (!h) checks.unshift({ id: 'hours', title: 'Your opening hours', state: 'unknown', line: 'I could not read them.' })
  return { checks, open }
}

/** What may wake the owner, read again. Throws when any of it cannot be read: half a look is not a look. */
async function readFacts(bid: string, name: string, since: string, now: Date): Promise<Facts> {
  const [h, last, orders, tills, bills, acts, back] = await Promise.all([hoursNow(bid, now), lastSale(bid), waitingOrders(bid, now.getTime()), openTills(bid), listBills(bid), loadPhoneActions(bid, name, now),
    allRows<{ id: string; total_amount: number | null }>(supabaseAdmin.from('pos_sales').select('id, total_amount').eq('business_id', bid).eq('status', 'refunded').gte('created_at', since).order('id'))])
  return { now: now.getTime(), open_for: h.open_for, shut_for: h.shut_for, last_sale: last, day: h.today, tills: tills.map(t => t.id), bills: bills.map(b => b.id), late: acts.late_staff.map(l => ({ id: l.staff_member_id, name: l.name, minutes: l.minutes_late })), orders: orders.map(o => ({ id: o.id, number: o.order_number, minutes: Math.floor((now.getTime() - Date.parse(o.created_at)) / 60_000) })), refunds: must<{ id: string; total_amount: number | null }>(back, 'refunds').map(r => ({ id: r.id, amount: Math.abs(Number(r.total_amount) || 0) })) }
}

/** The moment a rest ends by itself. */
export function endsAt(u: Until, now: Date, tz: string): string {
  if (u === 'hours') return new Date(now.getTime() + 3 * 36e5).toISOString()
  const today = todayAEST(tz), seven = (n: number) => toAESTHourStart(addDaysYmd(today, n), 7, tz), first = Date.parse(seven(0)) - now.getTime() > 36e5 ? 0 : 1
  return seven(first + (u === 'day' ? 1 : 0))
}
/** What is already so when the owner leaves was seen by them, and does not wake them later. */
export async function startRest(bid: string, userId: string, name: string, o: { until: Until; wake: WakeSet }, now = new Date()): Promise<RestDoc> {
  const since = now.toISOString(), until = endsAt(o.until, now, await resolveBusinessTimezone(bid))
  let told: string[] = []
  try { const f = await readFacts(bid, name, since, now); told = wakesIn({ ...f, orders: f.orders.map(x => ({ ...x, minutes: 999 })), late: f.late.map(x => ({ ...x, minutes: 999 })), shut_for: f.shut_for === null ? null : 999 }, { order: true, late: true, quiet: false, open: true, refund: true }, now.getTime()).map(w => w.key) } catch (e) { console.error('[rest] start:', (e as Error).message) }
  return (await mutateDoc<RestDoc>(bid, KEY, normaliseRest, () => ({ doc: { on: true, since, until, user_id: userId, wake: o.wake, told, woke: [], blind: 0 } }))).doc
}
export interface Back { since: string; ended: string; revenue: number; sales: number; woke: Woke[] }
/** How it went while they were away: only what was really sold, and every time they were woken. */
export async function backFrom(bid: string, d: RestDoc, now = new Date()): Promise<Back | null> {
  if (!d.since) return null
  const ended = new Date(Math.min(now.getTime(), Date.parse(d.until ?? '') || now.getTime())).toISOString(), r = await getRevenueForWindow(bid, d.since, ended)
  return { since: d.since, ended, revenue: r.revenue, sales: r.transaction_count, woke: d.woke }
}
export async function endRest(bid: string, userId: string, now = new Date()): Promise<Back | null> {
  const { result } = await mutateDoc<RestDoc, RestDoc | null>(bid, KEY, normaliseRest, d => (d.on && d.user_id === userId ? { doc: { ...d, on: false }, result: d } : { doc: d, result: null }))
  return result ? backFrom(bid, result, now) : null
}

/** One shop, one look. The keys are claimed before anything is sent, so two runs at once never wake somebody twice. */
export async function wakeOne(bid: string, slug: string, name: string, now = new Date()): Promise<'sent' | 'none' | 'off' | 'no_phone'> {
  const before = await loadRest(bid)
  if (!resting(before, now.getTime())) return 'off'
  let found: Omit<Woke, 'at'>[] = [], blind = 0
  try { found = wakesIn(await readFacts(bid, name, before.since!, now), before.wake, Date.parse(before.since!)) }
  catch (e) { console.error('[rest] not read:', bid, (e as Error).message); blind = before.blind + 1; if (blind >= BLIND_AFTER) found = [BLIND(before.since!)] }
  const { result: fresh } = await mutateDoc<RestDoc, Woke[]>(bid, KEY, normaliseRest, d => {
    if (!resting(d, now.getTime()) || d.since !== before.since) return { doc: d, result: [] }
    const l = found.filter(f => !d.told.includes(f.key)).map(f => ({ ...f, at: now.toISOString() }))
    return { doc: { ...d, blind, told: [...d.told, ...l.map(x => x.key)], woke: [...d.woke, ...l] }, result: l }
  })
  if (!fresh?.length) return 'none'
  const r = await pushToDevices(bid, { title: fresh.length === 1 ? fresh[0].title : fresh.length + ' things need you', body: fresh.length === 1 ? fresh[0].body : fresh.map(f => f.title).join('. ') + '.', url: '/owner/' + slug + '/rest', tag: 'rest-' + fresh[0].key }, before.user_id!)
  return r.status === 'sent' ? 'sent' : 'no_phone'
}
export async function wakeAll(now = new Date()): Promise<{ off_duty: number; woken: number; failed: number }> {
  const rows = must<{ business_id: string }>(await allRows(supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', KEY).contains('config', { on: true }).order('business_id')), 'who is off'), out = { off_duty: 0, woken: 0, failed: 0 }
  for (const { business_id: bid } of rows) {
    try {
      const { data: b, error } = await supabaseAdmin.from('businesses').select('slug, name, user_id, is_active').eq('id', bid).maybeSingle()
      if (error) throw new Error(error.message)
      if (!b || b.is_active === false || (await loadRest(bid)).user_id !== b.user_id) continue
      const r = await wakeOne(bid, String(b.slug ?? ''), String(b.name ?? ''), now); if (r === 'off') continue
      out.off_duty++; if (r === 'sent') out.woken++
    } catch (e) { out.failed++; console.error('[rest]', bid, (e as Error).message) }
  }
  return out
}
