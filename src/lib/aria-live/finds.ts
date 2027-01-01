/**
 * ARIA-LIVE-1 — what Aria notices by herself. Server only. Facts from stored rows, no model call and nothing made up; each one carries the
 * address that already does that job, so the same checks run as when the owner does it on the page. A part that cannot be read is named,
 * never passed off as "nothing found". Old noise is left out: what nobody acted on for months is not news.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { applyFilter, summarise } from '@/lib/inbox/service'
import { listThreads, loadStateDoc } from '@/lib/inbox/store'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { listMissingCosts } from '@/lib/inventory/resolve-cost'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { loadAttention } from '@/lib/staff/attention'
import { localWallClock } from '@/lib/staff/award-pay'
import { loadPicture } from '@/lib/staff/shift-requests-store'
import { loadPack, pickStock } from './load'
import { DAYS, money } from './pack'
import type { Find, Finds, Happened } from './find-types'

const H = 3600_000, read = <T>(what: string, r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(what + ' read failed: ' + r.error.message); return (r.data ?? []) as T }
const first = (n: unknown) => String(n ?? '').trim().split(/\s+/)[0] || 'Someone'
/** "today", "yesterday", "on Sunday", then the date. */
function dayWords(ymd: string, today: string): string {
  const n = Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(ymd + 'T12:00:00Z')) / 864e5), d = new Date(ymd + 'T12:00:00Z')
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n > 1 && n < 7 ? 'on ' + DAYS[d.getUTCDay()] : 'on ' + d.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
}
const span = (h: number) => h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${+h.toFixed(1)} hours`

async function clocks(bid: string, tz: string, today: string, now: Date): Promise<Find[]> {
  const rows = read('pos_timesheets', await supabaseAdmin.from('pos_timesheets').select('id, staff_name, staff_member_id, clock_in, clock_out, hours_worked').eq('business_id', bid).eq('approved', false).order('clock_in', { ascending: false }).limit(40))
  const out: Find[] = []
  for (const r of rows) {
    const inAt = localWallClock(String(r.clock_in), tz), ymd = inAt.slice(0, 10), who = first(r.staff_name), base = { pages: ['/dashboard/staff'], spots: [String(r.staff_name ?? ''), who].filter(Boolean), icon: 'clock' as const }
    if (!r.clock_out) {
      if (now.getTime() - Date.parse(String(r.clock_in)) < 14 * H || out.length >= 6) continue
      // When they were due to finish is the best first answer; the owner can change it.
      const shift = (await loadPicture(bid, ymd, ymd)).days.shifts.find(s => s.staff_member_id === r.staff_member_id && s.start_time.slice(0, 10) === ymd)
      out.push({ ...base, id: 'clock:' + r.id, weight: 88, title: `${who} never clocked off`, why: `On the clock since ${inAt.slice(11, 16)} ${dayWords(ymd, today)}. The hours are wrong until it’s fixed.`,
        fixes: [{ type: 'ask', label: 'Save the finish time', ask: `When did ${who} finish?`, input: 'time', field: 'clock_out', value: shift?.end_time.slice(11, 16) ?? '', day: ymd, after: inAt.slice(11, 16), url: '/api/staff/timesheets/' + r.id, method: 'PATCH', body: { reason: 'Forgot to clock off' }, done: `${who}’s hours are right again.` }] })
    } else if (out.filter(f => f.id.startsWith('sheet:')).length < 4) out.push({ ...base, id: 'sheet:' + r.id, weight: 40, title: `${who}’s hours need a yes`, why: `${span(Number(r.hours_worked) || (Date.parse(String(r.clock_out)) - Date.parse(String(r.clock_in))) / H)} ${dayWords(ymd, today)}.`,
      fixes: [{ type: 'tap', label: 'Approve the hours', url: '/api/staff/timesheets/' + r.id, method: 'PATCH', body: { approved: true }, done: `${who}’s hours are approved.` }, { type: 'open', label: 'Look first', href: '/dashboard/staff' }] })
  }
  return out
}

async function orders(bid: string, tz: string, today: string, now: Date): Promise<Find[]> {
  const rows = read('pos_online_orders', await supabaseAdmin.from('pos_online_orders').select('id, order_number, customer_name, customer_phone, customer_email, status, total, fulfillment_type, created_at, paid_at').eq('business_id', bid).in('status', ['pending', 'confirmed', 'accepted', 'preparing', 'ready']).order('created_at', { ascending: false }).limit(30))
  return rows.slice(0, 8).map(o => {
    const age = (now.getTime() - Date.parse(String(o.created_at))) / H, who = first(o.customer_name), to = '/api/pos/online-orders/' + o.id, send = (status: string) => ({ url: to, method: 'PATCH' as const, body: { status } }), when = dayWords(localWallClock(String(o.created_at), tz).slice(0, 10), today)
    const base = { id: 'order:' + o.id + ':' + o.status, icon: 'bag' as const, pages: ['/pos/online-orders', '/dashboard/pos/online'], spots: [String(o.order_number ?? '')].filter(Boolean) }
    if (age < 18 && o.status !== 'ready') return { ...base, weight: 92, title: `${who}’s order is waiting`, why: `${money(Number(o.total))} ${o.fulfillment_type ?? 'pickup'}, came in ${Math.max(1, Math.round(age * 60))} min ago.${o.paid_at ? '' : ' Not paid online.'}`,
      fixes: [...(o.status === 'preparing' ? [] : [{ type: 'tap' as const, label: 'We’re making it', ...send('preparing'), done: 'It’s on its way through the kitchen.' }]), { type: 'tap' as const, label: 'It’s ready', ...send('ready'), done: `${who} knows it’s ready.`, tells: o.customer_phone || o.customer_email ? `${who} gets a message that it’s ready.` : undefined }] }
    return { ...base, weight: o.status === 'ready' && age < 18 ? 55 : 46, title: o.status === 'ready' ? `Did ${who} pick this up?` : `${who}’s order was never finished off`, why: `${o.order_number}, ${money(Number(o.total))}, came in ${when}. It still counts as open.`,
      fixes: [{ type: 'tap' as const, label: 'Yes, all done', ...send('completed'), done: 'Closed off.' }, { type: 'tap' as const, label: 'It never happened', ...send('archived'), done: 'Filed away.' }] }
  })
}

async function reviews(bid: string, tz: string, today: string, now: Date): Promise<Find[]> {
  const rows = read('reviews', await supabaseAdmin.from('reviews').select('id, rating, content, text, customer_name, reviewer_name, created_at, response').eq('business_id', bid).is('response', null).not('rating', 'is', null).gte('created_at', new Date(now.getTime() - 365 * 24 * H).toISOString()).order('rating').order('created_at', { ascending: false }).limit(3))
  return rows.filter(r => r.content || r.text).map(r => {
    const t = String(r.content ?? r.text), n = Number(r.rating), ids = { review_id: r.id, business_id: bid }, by = r.customer_name ?? r.reviewer_name
    return { id: 'review:' + r.id, icon: 'star', weight: n <= 3 ? 62 : 35, title: `${by ? first(by) + '’s' : 'A'} ${n}-star review has no reply`, why: `“${t.slice(0, 90)}${t.length > 90 ? '…' : ''}” ${dayWords(localWallClock(String(r.created_at), tz).slice(0, 10), today)}.`, pages: ['/dashboard/reviews'], spots: [t.slice(0, 40)],
      fixes: [{ type: 'write', label: 'Write a reply for me', draft: { url: '/api/aria/draft-review-reply', method: 'POST', body: ids }, field: 'response', url: '/api/aria/draft-review-reply', method: 'PATCH', body: ids, done: 'The reply is saved with the review.' }] }
  })
}

async function stock(bid: string): Promise<Find[]> {
  const low = (await pickStock(bid)).filter(i => i.on_hand != null && i.per_day > 0 && i.on_hand <= i.per_day * 2).slice(0, 5)
  return low.map(i => ({ id: 'low:' + i.id, icon: 'milk', weight: i.on_hand! <= 0 ? 72 : 58, title: i.on_hand! <= 0 ? `${i.name} has run out` : `${i.name} is nearly gone`, why: `${Math.max(0, +i.on_hand!.toFixed(1))} left, about ${+i.per_day.toFixed(1)} go each day.`, pages: ['/dashboard/inventory', '/dashboard/reorder', '/dashboard/stocktake'], spots: [i.name], fixes: [{ type: 'scene', label: 'Order it', job: 'stock', id: i.id }] }))
}
/** What sells and has no cost: every profit figure leaves these out. */
async function costs(bid: string, now: Date): Promise<Find[]> {
  const none = await listMissingCosts(supabaseAdmin, bid, await resolveOutletId(supabaseAdmin, bid))
  if (!none.length) return []
  const sold = read('pos_sale_items', await allRowsFor(none.map(p => p.id), some => supabaseAdmin.from('pos_sale_items').select('product_id, quantity, pos_sales!inner(created_at, status, business_id)').in('product_id', some).eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', new Date(now.getTime() - 90 * 24 * H).toISOString()).order('id'))) as Array<{ product_id: string; quantity: number }>
  const units = new Map<string, number>(); for (const s of sold) units.set(s.product_id, (units.get(s.product_id) ?? 0) + (Number(s.quantity) || 0))
  return none.map(p => ({ ...p, n: units.get(p.id) ?? 0 })).filter(p => p.n > 0).sort((a, b) => b.n * b.price - a.n * a.price).slice(0, 5).map(p => ({ id: 'cost:' + p.id, icon: 'coins', weight: 34, title: `What does ${p.name} cost you?`, why: `You sold ${+p.n.toFixed(0)} in 90 days at ${money(p.price)}. I can’t tell you the profit without it.`, pages: ['/dashboard/inventory', '/dashboard/finance', '/dashboard/profit-leaks'], spots: [p.name],
    fixes: [{ type: 'ask', label: 'Save the cost', ask: 'Cost for one', input: 'money', field: 'cost_price', value: '', url: '/api/pos/products/' + p.id, method: 'PATCH', body: {}, done: `Now I know what you make on ${p.name}.` }] }))
}

async function team(bid: string, now: Date): Promise<Find[]> {
  const a = await loadAttention(bid, now), out: Find[] = [], at = { pages: ['/dashboard/staff'], icon: 'person' as const }
  if (a.late_now.length) {
    const { data, error } = await supabaseAdmin.from('staff_members').select('first_name, last_name, mobile').eq('business_id', bid).eq('status', 'active'); if (error) throw new Error(error.message)
    for (const l of a.late_now.slice(0, 3)) { const m = (data ?? []).find(x => `${x.first_name} ${x.last_name}`.trim() === l.name)?.mobile, who = first(l.name); if (l.minutes > 240) continue; out.push({ ...at, id: `late:${l.name}:${l.start}`, weight: 95, title: `${who} isn’t here yet`, why: `Due at ${l.start.slice(11, 16)}, ${l.minutes} min ago, and not clocked in.`, spots: [l.name, who], fixes: [...(m ? [{ type: 'call' as const, label: `Ring ${who}`, tel: String(m) }] : []), { type: 'scene' as const, label: 'Find someone else', job: 'shift' as const }] }) }
  }
  for (const l of a.leave.slice(0, 3)) out.push({ ...at, id: 'leave:' + l.id, weight: 66, title: `${first(l.name)} wants time off`, why: `${l.from === l.to ? dayShort(l.from) : `${dayShort(l.from)} to ${dayShort(l.to)}`}.${l.shifts_affected ? ` ${l.shifts_affected} ${l.shifts_affected === 1 ? 'shift' : 'shifts'} would need cover.` : ' No shifts in the way.'}`, spots: [l.name],
    fixes: [{ type: 'tap', label: 'Yes, that’s fine', url: '/api/staff/leave/' + l.id, method: 'PATCH', body: { status: 'approved' }, done: `${first(l.name)} has the time off.`, tells: `${first(l.name)} sees it in the staff app.` }, { type: 'open', label: 'Look at it', href: '/dashboard/staff/leave' }] })
  for (const p of a.papers.filter(x => x.expired).slice(0, 2)) out.push({ ...at, id: `paper:${p.staff_id}:${p.what}`, weight: 50, title: `${first(p.name)}’s ${p.what} has run out`, why: p.words, spots: [p.name], fixes: [{ type: 'open', label: 'Open their file', href: '/dashboard/staff' }] })
  for (const b of a.built.slice(0, 1)) out.push({ ...at, id: 'built:' + b.week, weight: 52, title: 'I built next week’s roster', why: `${b.shifts} shifts${b.gaps ? `, ${b.gaps} still empty` : ', nothing empty'}. It waits for you.`, spots: [], fixes: [{ type: 'open', label: 'Check the roster', href: '/dashboard/staff/roster' }] })
  return out
}
const dayShort = (ymd: string) => new Date(ymd.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

async function bookings(bid: string, today: string): Promise<Find[]> {
  const rows = read('bookings', await supabaseAdmin.from('bookings').select('id, customer_name, visitor_name, booking_date, booking_time, party_size, status').eq('business_id', bid).in('status', ['pending', 'confirmed']).gte('booking_date', addDaysYmd(today, -60)).lte('booking_date', addDaysYmd(today, 14)).order('booking_date', { ascending: false }).limit(20))
  const one = (r: (typeof rows)[number], status: string, label: string, done: string) => ({ type: 'tap' as const, label, url: '/api/bookings', method: 'PATCH' as const, body: { id: r.id, business_id: bid, status }, done })
  return rows.flatMap((r): Find[] => {
    const ymd = String(r.booking_date).slice(0, 10), who = first(r.customer_name ?? r.visitor_name), at = { id: `booking:${r.id}:${r.status}`, icon: 'note' as const, pages: ['/dashboard/bookings'], spots: [String(r.customer_name ?? r.visitor_name ?? '')].filter(Boolean) }, size = `${r.party_size ? `Table for ${r.party_size}, ` : ''}${dayShort(ymd)}${r.booking_time ? ' at ' + String(r.booking_time).slice(0, 5) : ''}.`
    if (ymd < today) return [{ ...at, weight: 36, title: `Did ${who} turn up?`, why: size, fixes: [one(r, 'completed', 'Yes', 'Marked as here.'), one(r, 'no_show', 'No show', 'Marked as a no show.')] }]
    return r.status === 'pending' ? [{ ...at, weight: 70, title: `${who} is waiting to hear back`, why: size, fixes: [one(r, 'confirmed', 'Confirm it', 'Confirmed.'), { type: 'open', label: 'Look at it', href: '/dashboard/bookings' }] }] : []
  }).slice(0, 5)
}

async function moneyOwed(bid: string, today: string, now: Date): Promise<Find[]> {
  const [inv, bills, drawers] = await Promise.all([
    supabaseAdmin.from('invoices').select('id, invoice_number, bill_to_name, bill_to_email, total, due_date, status').eq('business_id', bid).in('status', ['draft', 'sent', 'viewed', 'overdue']).order('created_at', { ascending: false }).limit(20),
    supabaseAdmin.from('supplier_invoices').select('id, supplier_name, total, due_date, status').eq('business_id', bid).in('status', ['pending', 'overdue']).not('due_date', 'is', null).lte('due_date', addDaysYmd(today, 3)).order('due_date').limit(5),
    supabaseAdmin.from('pos_cash_sessions').select('id, opened_at, opening_float').eq('business_id', bid).eq('status', 'open').lt('opened_at', new Date(now.getTime() - 20 * H).toISOString()).order('opened_at').limit(2)])
  const out: Find[] = [], at = { icon: 'coins' as const, pages: ['/dashboard/invoices', '/dashboard/finance'] }
  for (const i of read('invoices', inv)) {
    const who = String(i.bill_to_name ?? 'them'), sum = money(Number(i.total)), b = { ...at, id: `inv:${i.id}:${i.status}`, spots: [String(i.invoice_number)] }
    if (i.status === 'draft') out.push({ ...b, weight: 48, title: `${i.invoice_number} was never sent`, why: `${sum} to ${who}. They can’t pay what they haven’t seen.`, fixes: [...(i.bill_to_email ? [{ type: 'tap' as const, label: 'Send it now', url: '/api/invoices/send', method: 'POST' as const, body: { invoiceId: i.id, sendMethod: 'email' }, done: `Sent to ${who}.`, tells: `Emails ${i.bill_to_email}.` }] : []), { type: 'open' as const, label: i.bill_to_email ? 'Look first' : 'Add their email', href: '/dashboard/invoices' }] })
    else if (i.due_date && String(i.due_date).slice(0, 10) < today) out.push({ ...b, weight: 64, title: `${who} owes you ${sum}`, why: `${i.invoice_number} was due ${dayWords(String(i.due_date).slice(0, 10), today)}.`, fixes: [{ type: 'open', label: 'Chase it', href: '/dashboard/invoices' }] })
  }
  for (const s of read('supplier_invoices', bills)) { const d = String(s.due_date).slice(0, 10); out.push({ ...at, pages: ['/dashboard/finance', '/dashboard/bas'], id: 'bill:' + s.id, weight: d <= today ? 74 : 56, title: `${s.supplier_name ?? 'A supplier'} wants ${money(Number(s.total))}`, why: d < today ? `It was due ${dayWords(d, today)}.` : d === today ? 'Due today.' : `Due ${dayShort(d)}.`, spots: [String(s.supplier_name ?? '')].filter(Boolean), fixes: [{ type: 'open', label: 'Open the bills', href: '/dashboard/finance' }] }) }
  for (const c of read('pos_cash_sessions', drawers)) out.push({ ...at, pages: ['/dashboard/cash-up', '/dashboard/finance'], id: 'drawer:' + c.id, weight: 54, title: 'A till was never closed', why: `Open since ${dayWords(String(c.opened_at).slice(0, 10), today).replace(/^on /, '')} with ${money(Number(c.opening_float))} in it.`, spots: [], fixes: [{ type: 'open', label: 'Count and close it', href: '/dashboard/cash-up' }] })
  return out.slice(0, 7)
}

/** The three jobs of the day and the decisions, so that one list holds everything and one number counts it. */
async function theDay(bid: string): Promise<{ finds: Find[]; unread: string[] }> {
  const p = await loadPack(bid), out: Find[] = []
  if (p.stock) out.push({ id: 'low:' + p.stock.product_id, icon: 'milk', weight: p.stock.on_hand <= 0 ? 72 : 58, title: p.stock.on_hand <= 0 ? `${p.stock.name} has run out` : `${p.stock.name} is nearly gone`, why: `${Math.max(0, +p.stock.on_hand.toFixed(1))} left, about ${+p.stock.per_day.toFixed(1)} go each day.`, pages: ['/dashboard/inventory', '/dashboard/reorder', '/dashboard/stocktake'], spots: [p.stock.name], fixes: [{ type: 'scene', label: 'Order it', job: 'stock' }] })
  if (p.shift) out.push({ id: 'shift:' + p.shift.id, icon: 'clock', weight: 59, title: p.shift.title, why: p.shift.when, pages: ['/dashboard/staff/roster', '/dashboard/staff'], spots: [], fixes: [{ type: 'scene', label: 'Find someone', job: 'shift' }] })
  if (p.price) out.push({ id: 'price:' + p.price.product_id, icon: 'bread', weight: 57, title: `${p.price.name} won’t sell in time`, why: p.price.why, pages: ['/dashboard/inventory', '/dashboard/promotions'], spots: [p.price.name], fixes: [{ type: 'scene', label: 'Mark it down', job: 'price' }] })
  if (p.waiting) out.push({ id: 'decisions', icon: 'note', weight: 45, title: p.waiting === 1 ? 'One decision is waiting' : `${p.waiting} decisions are waiting`, why: 'I need your yes or no.', pages: [], spots: [], fixes: [{ type: 'open', label: 'Decide', href: '/dashboard/approvals' }] })
  return { finds: out, unread: p.unread.filter(u => u !== 'stock').map(u => ({ shift: 'empty shifts', price: 'going out of date', waiting: 'decisions' })[u as 'shift' | 'price' | 'waiting']) }
}

async function messages(bid: string): Promise<Find[]> {
  const [rows, doc] = await Promise.all([listThreads(bid, 60), loadStateDoc(bid)]), by = new Map(rows.map(r => [r.id, r]))
  return applyFilter(summarise(rows, doc), 'waiting', by).slice(0, 2).map(t => { const x = t as unknown as { id: string; name?: string | null; preview?: string | null }; return { id: 'msg:' + x.id, icon: 'mail', weight: 78, title: `${x.name ? first(x.name) : 'A customer'} is waiting for a reply`, why: x.preview ? `“${x.preview.slice(0, 90)}”` : 'They wrote and nobody has answered.', pages: ['/dashboard/inbox'], spots: [x.name ?? ''].filter(Boolean), fixes: [{ type: 'open', label: 'Answer them', href: '/dashboard/inbox' }] } })
}

export async function loadFinds(bid: string, now = new Date()): Promise<Finds> {
  const tz = await resolveBusinessTimezone(bid), today = businessToday(tz), unread: string[] = []
  const part = async (name: string, f: () => Promise<Find[]>) => { try { return await f() } catch (e) { console.error(`[aria-live/finds] ${name}:`, e instanceof Error ? e.message : String(e)); unread.push(name); return [] } }
  const all = await Promise.all([part('timesheets', () => clocks(bid, tz, today, now)), part('online orders', () => orders(bid, tz, today, now)), part('reviews', () => reviews(bid, tz, today, now)), part('stock', () => stock(bid)), part('costs', () => costs(bid, now)),
    part('the team', () => team(bid, now)), part('bookings', () => bookings(bid, today)), part('money', () => moneyOwed(bid, today, now)), part('messages', () => messages(bid)), part('today’s jobs', async () => { const d = await theDay(bid); unread.push(...d.unread); return d.finds })])
  const once = new Map<string, Find>(); for (const f of all.flat()) if (!once.has(f.id)) once.set(f.id, f)
  return { finds: [...once.values()].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)), unread }
}

/** What has just happened, so she can react to it. Looks back two minutes at most: old news is not news. */
export async function loadHappened(bid: string, since: string | null, now = new Date()): Promise<Happened> {
  const from = new Date(Math.max(since ? Date.parse(since) || 0 : 0, now.getTime() - 120_000)).toISOString(), at = now.toISOString(); if (!since) return { at, events: [] }
  const q = (t: string, cols: string, col: string) => supabaseAdmin.from(t).select(cols).eq('business_id', bid).gt(col, from).lte(col, at).order(col).limit(10)
  const [s, o, b, i, u] = await Promise.all([q('pos_sales', 'id, total_amount, status, pos_sale_items(product_name, quantity)', 'created_at'), q('pos_online_orders', 'id, customer_name, total', 'created_at'), q('bookings', 'id, customer_name, visitor_name, party_size', 'created_at'), q('pos_timesheets', 'id, staff_name', 'clock_in'), q('pos_timesheets', 'id, staff_name', 'clock_out')])
  const get = (r: typeof s, n: string) => { if (r.error) { console.error(`[aria-live/happened] ${n}:`, r.error.message); return [] } return (r.data ?? []) as unknown as Array<Record<string, unknown>> }
  return { at, events: [
    ...get(s, 'sales').filter(x => x.status === 'completed' && Number(x.total_amount) > 0).map(x => { const items = (x.pos_sale_items as Array<{ product_name: string | null }> | null) ?? []; return { id: 's' + x.id, kind: 'sale' as const, words: `${money(Number(x.total_amount))}${items[0]?.product_name ? `, ${items[0].product_name}${items.length > 1 ? ` and ${items.length - 1} more` : ''}` : ''}`, href: '/pos/reports' } }),
    ...get(o, 'orders').map(x => ({ id: 'o' + x.id, kind: 'order' as const, words: `Online order from ${first(x.customer_name)}, ${money(Number(x.total))}!`, href: '/pos/online-orders' })),
    ...get(b, 'bookings').map(x => ({ id: 'b' + x.id, kind: 'booking' as const, words: `${first(x.customer_name ?? x.visitor_name)} just booked${x.party_size ? ` a table for ${x.party_size}` : ''}.`, href: '/dashboard/bookings' })),
    ...get(i, 'clock on').map(x => ({ id: 'i' + x.id, kind: 'in' as const, words: `${first(x.staff_name)} is here.`, href: '/dashboard/staff' })),
    ...get(u, 'clock off').map(x => ({ id: 'u' + x.id, kind: 'out' as const, words: `${first(x.staff_name)} has finished.`, href: '/dashboard/staff' }))] }
}
