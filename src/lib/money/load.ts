/** MS-MONEY — the reads behind Made today. Server only; the caller has checked who is asking. A failed read throws: "could not look" is never shown as $0. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { readMoneySales, type MoneySaleRow } from '@/lib/aria/revenue-snapshot'
import { saleGstOf } from '@/lib/pos/sales-stats'
import { resolveCostBatch, type ResolvedCost } from '@/lib/inventory/resolve-cost'
import { addDaysYmd, toAESTStart, toAESTWallClock } from '@/lib/date-au'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { mondayOf } from '@/lib/staff/schedule-week'
import { payForSheets } from '@/lib/staff/rates-on-file'
import { payFor } from '@/lib/staff/cover'
import { superRateFor } from '@/lib/staff/pay-tax'
import { loadTeamDays } from '@/lib/staff/rostered'
import { shiftInstant } from '@/lib/staff/roster-shape'
import { paidOn } from '@/lib/staff/pay-paid-notes'
import { loadSuper } from '@/lib/staff/super-due-load'
import { keptDeposits } from '@/lib/bookings/deposit-store'
import { priorQuarter, quarterForYmd, type BasQuarter } from '@/lib/agents/bas-agent'
import { formatAuDate } from '@/lib/date-au'
import { tradingDate } from './trading-day'
import { cashDays, dayEndsAfterMidnight, fixedCosts, madeIn, safeToSpend, spendWorking, tradingDayWords, type Cash, type CashDays, type ExpenseRow, type GstAside, type Made, type MoneyInput, type MoneyItem, type MoneySale, type MoneyWork, type Safe, type SafeParts, type SpendLine } from './made'

/** Clocked in longer ago than this and never out: somebody forgot. */
const STUCK_HOURS = 16
const BILL_DAYS = 14
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export interface MoneyTyped { cash: { amount: number; on: string } | null; card_fee_pct: number | null }
const normalise = (raw: unknown): MoneyTyped => {
  const r = (raw ?? {}) as { cash?: { amount?: unknown; on?: unknown } | null; card_fee_pct?: unknown }, amount = r.cash ? Number(r.cash.amount) : NaN, pct = r.card_fee_pct == null ? NaN : Number(r.card_fee_pct)
  return { cash: Number.isFinite(amount) && typeof r.cash?.on === 'string' ? { amount, on: r.cash.on } : null, card_fee_pct: Number.isFinite(pct) && pct >= 0 && pct <= 10 ? pct : null }
}
export async function saveTyped(businessId: string, change: { cash?: number | null; card_fee_pct?: number | null }, now = new Date()): Promise<MoneyTyped> {
  const on = toAESTWallClock(now.toISOString(), await resolveBusinessTimezone(businessId)).toISOString().slice(0, 10)
  const { doc } = await mutateDoc<MoneyTyped>(businessId, 'money_today', normalise, d => ({ doc: { cash: change.cash === undefined ? d.cash : change.cash === null ? null : { amount: change.cash, on }, card_fee_pct: change.card_fee_pct === undefined ? d.card_fee_pct : change.card_fee_pct } }))
  return doc
}

export interface ShopMoney { name: string; today: Made }
export interface MoneyView {
  day: string; weekday: string; /** Said when the day does not end at midnight. */ day_note: string | null; /** 'trading day, to 2 am', or empty. */ day_words: string; as_of: string
  today: Made; yesterday: Made; week: Made; last_week: Made
  /** Two or more shops: each one before the shared monthly costs. */ shops: ShopMoney[]
  cash: (Cash & { accounts: number }) | null; cash_days: CashDays; card_fee_pct: number | null
}
export interface Bill { supplier: string; amount: number; due: string | null; late: boolean }
export interface PhoneMoney extends MoneyView { bills: Bill[]; super_aside: number; super_next: { cents: number; due: string } | null; parts: SafeParts; safe: Safe; /** M94 */ working: { lines: SpendLine[]; missing: string[] } }

type Q<T> = { data: T[] | null; error: { message: string } | null }
function rows<T>(what: string, q: Q<unknown>): T[] { if (q.error) throw new Error(what + ' read failed: ' + q.error.message); return (q.data ?? []) as T[] }

export async function loadMoney(businessId: string, now = new Date()): Promise<MoneyView> {
  const tz = await resolveBusinessTimezone(businessId)
  const [hours, expenses, outlets, staff, typed, bank] = await Promise.all([
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId).then(q => rows<{ day_of_week: number; open_time: string | null; close_time: string | null; is_closed: boolean | null }>('business_hours', q)),
    allRows(supabaseAdmin.from('business_expenses').select('id, label, amount, expense_date, date, supplier_invoice_id, created_at').eq('business_id', businessId).order('id')).then(q => rows<ExpenseRow>('business_expenses', q)),
    supabaseAdmin.from('pos_outlets').select('id, name').eq('business_id', businessId).then(q => rows<{ id: string; name: string }>('pos_outlets', q)),
    allRows(supabaseAdmin.from('staff_members').select('id, status, superannuation_rate').eq('business_id', businessId).order('id')).then(q => rows<{ id: string; status: string | null; superannuation_rate: unknown }>('staff_members', q)),
    loadDoc(businessId, 'money_today').then(d => normalise(d.config)),
    supabaseAdmin.from('bank_accounts').select('balance, account_type, last_synced_at').eq('business_id', businessId).eq('is_active', true).then(q => rows<{ balance: number | null; account_type: string | null; last_synced_at: string | null }>('bank_accounts', q)),
  ])
  const over = dayEndsAfterMidnight(hours) * 60_000
  const day = tradingDate(now, tz, over / 60_000), first = addDaysYmd(day, -7)
  const at = (ymd: string) => Date.parse(toAESTStart(ymd, tz)) + over
  const bounds = (ymd: string) => ({ from: at(ymd), to: at(addDaysYmd(ymd, 1)) })
  const a = new Date(at(first)).toISOString(), z = now.toISOString()

  type ItemRow = { sale_id: string; product_id: string | null; product_name: string; quantity: number | null; line_total: number | null }
  const items = (status: string) => allRows(supabaseAdmin.from('pos_sale_items').select('id, sale_id, product_id, product_name, quantity, line_total, pos_sales!inner(business_id, status, created_at)').eq('pos_sales.business_id', businessId).eq('pos_sales.status', status).gte('pos_sales.created_at', a).lte('pos_sales.created_at', z).order('id')).then(q => rows<ItemRow>('pos_sale_items', q as Q<unknown>))
  const [sold, soldItems, backItems, sheets, team] = await Promise.all([
    readMoneySales(businessId, a, z), items('completed'), items('refunded'),
    allRows(supabaseAdmin.from('pos_timesheets').select('id, staff_member_id, staff_id, staff_name, clock_in, clock_out, break_minutes, hours_worked, pay_rate_cents, total_pay_cents, outlet_id').eq('business_id', businessId).gte('clock_in', new Date(at(first) - 24 * 3_600_000).toISOString()).lte('clock_in', z).order('id'))
      .then(q => rows<{ staff_member_id: string | null; staff_id: string | null; staff_name: string | null; clock_in: string; clock_out: string | null; break_minutes: number | null; hours_worked: number | null; pay_rate_cents: number | null; total_pay_cents: number | null; outlet_id: string | null }>('pos_timesheets', q)),
    loadTeamDays(businessId, first, addDaysYmd(day, 1), tz),
  ])
  const [origins, putBack, kept] = await Promise.all([originals(businessId, sold), returnedToStock(businessId, sold), keptDeposits(businessId, a, z)])

  // Each shop's own cost of an item; a sale with no shop on it uses the business's cost.
  const books = new Map<string | null, Map<string, ResolvedCost>>()
  for (const o of new Set(sold.map(s => s.outlet_id ?? null))) books.set(o, await resolveCostBatch(supabaseAdmin, businessId, o))
  const backSales = new Set(sold.filter(s => s.refund).map(s => s.id)), shopOf = new Map(sold.map(s => [s.id, s.outlet_id ?? null]))
  const cost = (r: ItemRow) => (r.product_id ? books.get(shopOf.get(r.sale_id) ?? null)?.get(r.product_id)?.cost ?? null : null)
  const moneyItems: MoneyItem[] = [
    ...soldItems.filter(r => shopOf.has(r.sale_id) && !backSales.has(r.sale_id)).map(r => ({ sale_id: r.sale_id, product_id: r.product_id, name: r.product_name, quantity: Number(r.quantity) || 0, unit_cost: cost(r), paid: Number(r.line_total) || 0 })),
    // A refund gives the cost back only for what went back on the shelf.
    ...backItems.filter(r => backSales.has(r.sale_id)).flatMap(r => { const back = putBack.get(r.sale_id), n = back ? back.get(r.product_id ?? '') ?? 0 : Math.abs(Number(r.quantity) || 0); return n > 0 ? [{ sale_id: r.sale_id, product_id: r.product_id, name: r.product_name, quantity: -n, unit_cost: cost(r) }] : [] }),
  ]

  const rate = new Map(staff.map(s => [s.id, superRateFor(s.superannuation_rate, day)])), plain = superRateFor(null, day)
  const shifts = sheets.map(s => {
    const start = Date.parse(s.clock_in), stuck = !s.clock_out && now.getTime() - start > STUCK_HOURS * 3_600_000, end = s.clock_out ? Date.parse(s.clock_out) : stuck ? start + STUCK_HOURS * 3_600_000 : now.getTime()
    const hoursOf = s.clock_out && Number(s.hours_worked) > 0 ? Number(s.hours_worked) : Math.max(0, (end - start) / 3_600_000 - (Number(s.break_minutes) || 0) / 60)
    return { s, start, end, stuck, hours: hoursOf }
  })
  const paid = await payForSheets(businessId, shifts.map(({ s, hours: h }) => ({ staff_member_id: s.staff_member_id, staff_id: s.staff_id, clock_in: s.clock_in, hours_worked: h, pay_rate_cents: s.pay_rate_cents, total_pay_cents: s.clock_out ? s.total_pay_cents : null })), tz)
  const work: MoneyWork[] = shifts.map(({ s, start, end, stuck }, i) => ({ name: s.staff_name || 'Someone', outlet_id: s.outlet_id, start, end, cents: paid.cents[i], super_pct: rate.get(s.staff_member_id ?? s.staff_id ?? '') ?? plain, from: 'clock' as const, stuck }))
  // The roster speaks only for a day when nobody clocked in. Where others did, a missing clock-in is somebody who was away.
  const clocked = (ymd: string) => { const b = bounds(ymd); return work.some(w => w.from === 'clock' && w.start < b.to && w.end > b.from) }
  const byPerson = new Map<string, typeof team.shifts>()
  for (const s of team.shifts) { const start = shiftInstant(s.start_time, tz).getTime(), d = toAESTWallClock(new Date(start - over).toISOString(), tz).toISOString().slice(0, 10); if (s.published && s.staff_member_id && start < now.getTime() && start >= at(first) && !clocked(d)) byPerson.set(s.staff_member_id, [...(byPerson.get(s.staff_member_id) ?? []), s]) }
  for (const [id, list] of byPerson) {
    const pay = await payFor(businessId, id, list.map(s => ({ id: s.id, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes ?? 0, role: s.role })))
    for (const s of list) work.push({ name: s.staff_name || 'Someone', outlet_id: s.outlet_id ?? null, start: shiftInstant(s.start_time, tz).getTime(), end: shiftInstant(s.end_time, tz).getTime(), cents: pay.get(s.id) ?? null, super_pct: rate.get(id) ?? plain, from: 'roster' })
  }

  const noTax = sold.every(s => !(Number(saleGstOf(s)) !== 0))
  const sales: MoneySale[] = sold.map(s => ({ id: s.id, total: Number(s.total_amount) || 0, at: Date.parse(s.created_at), outlet_id: s.outlet_id ?? null, refund: s.refund, card: s.refund ? 0 : cardPart(s), tax: s.refund ? refundTax(s, origins, noTax) : saleGstOf(s) }))
  const x: MoneyInput = {
    sales, items: moneyItems, work, fixed: fixedCosts(expenses), shut: hours.length ? hours.filter(h => h.is_closed).map(h => h.day_of_week) : null, card_fee_pct: typed.card_fee_pct,
    has_staff: staff.some(s => !s.status || s.status === 'active'), bounds, now: now.getTime(), kept: kept.map(k => ({ at: Date.parse(k.at), cents: k.cents })),
  }
  const weekday = WEEKDAYS[new Date(day + 'T12:00:00Z').getUTCDay()], yesterday = addDaysYmd(day, -1)
  const shops = outlets.length > 1 ? [...outlets.map(o => ({ name: o.name, today: madeIn(x, 'shop', o.name, day, day, o.id) })), { name: 'No shop recorded', today: madeIn(x, 'shop', 'No shop recorded', day, day, null) }].filter((s, i) => i < outlets.length || s.today.transactions > 0 || s.today.costs > 0) : []
  const cash = cashFrom(bank, typed, tz)
  return {
    day, weekday, as_of: z, day_note: over ? `Your day runs past midnight, from your opening hours, so late sales count for the night they belong to.` : null, day_words: tradingDayWords(over / 60_000),
    today: madeIn(x, 'today', 'Today so far', day, day), yesterday: madeIn(x, 'yesterday', 'Yesterday', yesterday, yesterday), week: madeIn(x, 'week', 'This week so far', mondayOf(day), day), last_week: madeIn(x, 'last_week', `Last ${weekday}, whole day`, first, first),
    shops, cash, cash_days: cashDays(cash, madeIn(x, 'seven', 'Last seven full days', first, yesterday)), card_fee_pct: typed.card_fee_pct,
  }
}
type BankRow = { balance: number | null; account_type: string | null; last_synced_at: string | null }
/** What is in the bank: the connected accounts that hold money, else the balance the owner typed, else not known. */
function cashFrom(bank: BankRow[], typed: MoneyTyped, tz: string): (Cash & { accounts: number }) | null {
  const cashAccounts = bank.filter(b => b.balance !== null && !/credit|loan|mortgage/i.test(String(b.account_type ?? '')))
  let inBank = 0
  for (const b of cashAccounts) inBank += Number(b.balance)
  return cashAccounts.length ? { balance: inBank, as_of: cashAccounts.map(b => b.last_synced_at).filter((d): d is string => !!d && Number.isFinite(Date.parse(d))).map(d => toAESTWallClock(d, tz).toISOString().slice(0, 10)).sort()[0] ?? null, from: 'bank' as const, accounts: cashAccounts.length }
    : typed.cash ? { balance: typed.cash.amount, as_of: typed.cash.on, from: 'typed' as const, accounts: 0 } : null
}
/** M110 — the same figure on its own, for the lender pack. */
export async function readCash(businessId: string, tz: string): Promise<(Cash & { accounts: number }) | null> {
  const [typed, bank] = await Promise.all([loadDoc(businessId, 'money_today').then(d => normalise(d.config)), supabaseAdmin.from('bank_accounts').select('balance, account_type, last_synced_at').eq('business_id', businessId).eq('is_active', true).then(q => rows<BankRow>('bank_accounts', q))])
  return cashFrom(bank, typed, tz)
}
/** M110 — GST in a set of sales, refunds taken off. `unknown` = sales with none recorded. */
export async function gstInSales(businessId: string, sold: MoneySaleRow[]): Promise<{ total: number; unknown: number }> {
  const origins = await originals(businessId, sold)
  let total = 0, unknown = 0
  for (const s of sold) { const tax = s.refund ? refundTax(s, origins, false) : saleGstOf(s); if (tax === null) { if (Number(s.total_amount)) unknown++ } else total += tax }
  return { total: Math.round(total * 100) / 100, unknown }
}
const cardPart = (s: MoneySaleRow) => s.payment_method === 'split' ? Number(s.split_card) || 0 : s.payment_method === 'card' || s.payment_method === 'eftpos' ? Number(s.total_amount) || 0 : 0

/** A refund's own GST, else the same share as the sale it came from, else not known. */
function refundTax(s: MoneySaleRow, origins: Map<string, { total: number; tax: number | null }>, noTax: boolean): number | null {
  const own = saleGstOf(s); if (own) return own
  const from = origins.get(String(s.original_sale_id ?? s.parent_sale_id ?? ''))
  if (from && from.total > 0 && from.tax !== null) return Number(s.total_amount) * from.tax / from.total
  return noTax ? 0 : null
}
async function originals(businessId: string, sold: MoneySaleRow[]): Promise<Map<string, { total: number; tax: number | null }>> {
  const ids = [...new Set(sold.filter(s => s.refund && !saleGstOf(s)).map(s => s.original_sale_id ?? s.parent_sale_id).filter((x): x is string => !!x))]
  if (!ids.length) return new Map()
  const q = await allRowsFor(ids, some => supabaseAdmin.from('pos_sales').select('id, total_amount, tax_amount, tax_total').eq('business_id', businessId).in('id', some).order('id'))
  return new Map(rows<{ id: string; total_amount: number; tax_amount: number | null; tax_total: number | null }>('pos_sales', q as Q<unknown>).map(r => [r.id, { total: Number(r.total_amount), tax: saleGstOf(r) }]))
}
/** Refund sale → product → how many went back on the shelf. A refund made on the Returns screen says so line by line; the quick refund always puts stock back. */
async function returnedToStock(businessId: string, sold: MoneySaleRow[]): Promise<Map<string, Map<string, number>>> {
  const ids = sold.filter(s => s.refund).map(s => s.id), out = new Map<string, Map<string, number>>()
  if (!ids.length) return out
  const back = rows<{ id: string; return_sale_id: string }>('pos_returns', await allRowsFor(ids, some => supabaseAdmin.from('pos_returns').select('id, return_sale_id').eq('business_id', businessId).in('return_sale_id', some).order('id')) as Q<unknown>)
  if (!back.length) return out
  const saleOf = new Map(back.map(b => [b.id, b.return_sale_id])); for (const b of back) out.set(b.return_sale_id, new Map())
  for (const l of rows<{ return_id: string; product_id: string | null; quantity: number; restock: boolean }>('pos_return_lines', await allRowsFor([...saleOf.keys()], some => supabaseAdmin.from('pos_return_lines').select('id, return_id, product_id, quantity, restock').in('return_id', some).order('id')) as Q<unknown>)) {
    const m = out.get(saleOf.get(l.return_id)!)!; if (l.restock) m.set(l.product_id ?? '', (m.get(l.product_id ?? '') ?? 0) + Math.abs(Number(l.quantity) || 0))
  }
  return out
}

type InvoiceRow = { supplier_name: string | null; total: number | null; amount: number | null; due_date: string | null; status: string | null }
const readInvoices = (businessId: string) => allRows(supabaseAdmin.from('supplier_invoices').select('id, supplier_name, total, amount, due_date, status').eq('business_id', businessId).order('id')).then(q => rows<InvoiceRow>('supplier_invoices', q))
function invoicesToBills(invoices: InvoiceRow[], today: string): Bill[] {
  return invoices.filter(i => !['paid', 'cancelled', 'void', 'voided', 'rejected'].includes(String(i.status ?? '').toLowerCase())).map(i => ({ supplier: i.supplier_name || 'Supplier', amount: Number(i.total) || Number(i.amount) || 0, due: i.due_date?.slice(0, 10) ?? null, late: !!i.due_date && i.due_date.slice(0, 10) < today })).filter(b => b.amount > 0)
}
/** M110 — every supplier bill still to pay, whatever its date. */
export const openBills = async (businessId: string, today: string): Promise<Bill[]> => invoicesToBills(await readInvoices(businessId), today).sort((p, q) => (p.due ?? '9').localeCompare(q.due ?? '9'))
/** Supplier bills still to pay, late or due on or before `until`. Also read by the hand-over (owner-app/hand-over.ts). */
export const billsDueBy = async (businessId: string, today: string, until: string): Promise<Bill[]> => invoicesToBills(await readInvoices(businessId), today).filter(b => b.due && b.due <= until).sort((p, q) => p.due!.localeCompare(q.due!))

/** The phone's Money page: the same view, and what is already spoken for. */
export async function loadPhoneMoney(businessId: string, now = new Date()): Promise<PhoneMoney> {
  const view = await loadMoney(businessId, now), until = addDaysYmd(view.day, BILL_DAYS)
  const [gst, invoices, sup, runs] = await Promise.all([
    gstAside(businessId, view.day, now),
    readInvoices(businessId),
    loadSuper(businessId, now),
    supabaseAdmin.from('payroll_runs').select('notes, total_gross_cents').eq('business_id', businessId).eq('status', 'approved').gte('approved_at', new Date(now.getTime() - 14 * 86_400_000).toISOString()).then(q => rows<{ notes: string | null; total_gross_cents: number }>('payroll_runs', q)),
  ])
  const open = invoicesToBills(invoices, view.day)
  const bills = open.filter(b => b.due && b.due <= until).sort((p, q) => p.due!.localeCompare(q.due!)), cents = (n: number) => Math.round(n) / 100
  let owed = 0, unpaidPay = 0
  for (const r of runs) if (!paidOn(r.notes)) unpaidPay += Number(r.total_gross_cents)
  for (const b of bills) owed += b.amount * 100
  const parts: SafeParts = { bills_due: cents(owed), bills_count: bills.length, bills_no_date: open.filter(b => !b.due).length, super_aside: cents(sup.aside.total_cents), super_unknown: sup.aside.unknown, wages_unpaid: cents(sup.coming.building_wages_cents), hours_unpriced: sup.coming.unpriced_hours, pay_approved_unpaid: cents(unpaidPay), gst }
  return { ...view, bills, super_aside: parts.super_aside, super_next: sup.next ? { cents: sup.next.unsent_cents, due: sup.next.due } : null, parts, safe: safeToSpend(view.cash, parts), working: spendWorking(view.cash, parts) }
}

/** M94 — GST on sales less refunds, for this quarter, and for last quarter until its BAS is marked as sent or its due date has gone by. */
async function gstAside(businessId: string, day: string, now: Date): Promise<GstAside> {
  const ymd = (d: Date) => d.toISOString().slice(0, 10), q = quarterForYmd(day), last = priorQuarter(q), tz = await resolveBusinessTimezone(businessId)
  const [biz, drafts] = await Promise.all([
    supabaseAdmin.from('businesses').select('gst_registered').eq('id', businessId).limit(1).then(r => rows<{ gst_registered: boolean | null }>('businesses', r)),
    supabaseAdmin.from('bas_drafts').select('status, period_start').eq('business_id', businessId).eq('period_start', ymd(last.period_start)).limit(5).then(r => rows<{ status: string | null }>('bas_drafts', r)),
  ])
  if (biz[0]?.gst_registered === false) return { total: 0, quarters: [], sales_unknown: 0, not_registered: true }
  const open: BasQuarter[] = day <= ymd(last.due_date) && !drafts.some(d => d.status === 'lodged' || d.status === 'submitted') ? [last, q] : [q], from = Date.parse(toAESTStart(ymd(q.period_start), tz))
  const sold = await readMoneySales(businessId, toAESTStart(ymd(open[0].period_start), tz), now.toISOString()), origins = await originals(businessId, sold), sums = new Map(open.map(o => [o, 0]))
  let sales_unknown = 0
  for (const s of sold) {
    const tax = s.refund ? refundTax(s, origins, false) : saleGstOf(s), into = Date.parse(s.created_at) < from ? last : q
    if (tax === null) { if (Number(s.total_amount)) sales_unknown++ } else sums.set(into, (sums.get(into) ?? 0) + tax)
  }
  let total = 0
  const quarters = open.map(o => { const amount = Math.round(Math.max(0, sums.get(o) ?? 0) * 100) / 100; total += amount; return { label: o.quarter, amount, due: formatAuDate(ymd(o.due_date)) } })
  return { total: Math.round(total * 100) / 100, quarters, sales_unknown, not_registered: false }
}
