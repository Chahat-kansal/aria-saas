/**
 * MS-MONEY — what the business made on a day. Pure: every number comes in from the reads in load.ts, and the card, the phone and Ask Aria all show this one answer.
 *   made = sales less refunds, less GST, less the cost of what was sold, less wages and super, less that day's share of the fixed costs, less card fees.
 * A cost nobody has recorded is never filled in. It is named, and the figure becomes "at most" (the real one can only be lower), "at least", or not known yet.
 */
import { addDaysYmd } from '@/lib/date-au'
import { daySpan } from '@/lib/trading-hours'

export interface MoneySale { id: string; total: number; /** null = not recorded. */ tax: number | null; at: number; outlet_id: string | null; refund: boolean; /** What of it was paid by card. */ card: number }
/** `quantity` is minus for goods that went back on the shelf. */
export interface MoneyItem { sale_id: string; product_id: string | null; name: string; quantity: number; unit_cost: number | null; /** What the line sold for. */ paid?: number }
export interface MoneyWork { name: string; outlet_id: string | null; start: number; end: number; /** Pay for the whole of start to end. null = no pay rate. */ cents: number | null; super_pct: number; from: 'clock' | 'roster'; /** Clocked in long ago and never out: the hours are not known. */ stuck?: boolean }
export interface FixedCosts { /** Dollars a month. */ rows: Array<{ label: string; monthly: number }>; /** On the list with no amount. */ blank: string[]; /** On the list, but already counted as wages or cost of goods. */ counted: string[] }
export interface MoneyInput {
  sales: MoneySale[]; items: MoneyItem[]; work: MoneyWork[]; fixed: FixedCosts
  /** Weekdays (0 Sunday) the shop is shut, from its opening hours. null = no opening hours on file. */ shut: number[] | null
  card_fee_pct: number | null; has_staff: boolean
  /** MS-BOOK — booking deposits the shop kept, when each was kept. Not sales. */ kept?: Array<{ at: number; cents: number }>
  /** The two ends of a trading day, as instants. */ bounds: (ymd: string) => { from: number; to: number }
  now: number
}
export type Certain = 'exact' | 'at_most' | 'at_least' | 'not_known'
export interface Missing { key: 'goods' | 'wages' | 'fixed' | 'gst' | 'fees'; says: string; /** The same in a few words. */ short: string; fix: { label: string; href: string } | null; /** Which way the real figure can be off. */ real_is: 'lower' | 'higher' }
export interface MoneyLine { key: 'sales' | 'refunds' | 'kept' | 'gst' | 'goods' | 'wages' | 'super' | 'fixed' | 'fees'; label: string; /** What it adds (or takes, as a minus). null = not known at all. */ amount: number | null; source: string }
export interface Made {
  key: string; label: string; from: string; to: string
  /** Completed sales, before refunds: the same figure as every other sales screen. */ takings: number; refunds: number; transactions: number
  lines: MoneyLine[]; costs: number; made: number | null; certain: Certain; headline: string; missing: Missing[]; notes: string[]
}

const r2 = (n: number) => { const x = Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100; return x === 0 ? 0 : x }
export const dollars = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** A loss turns the ceiling round: at most -$10 is a loss of at least $10. */
const inWords = (n: number, c: Certain) => n < 0 ? `Lost ${c === 'at_most' ? 'at least ' : c === 'at_least' ? 'at most ' : ''}${dollars(-n)}` : (c === 'at_most' ? 'At most ' : c === 'at_least' ? 'At least ' : '') + dollars(n)
const some = (names: string[], max = 3) => names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '')
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`

const PAY = /\b(wages?|payroll|salar(y|ies)|staff pay|super|superannuation)\b/i, GOODS = /\b(cogs|cost of goods|stock|ingredients|suppliers?)\b/i
export interface ExpenseRow { label: string | null; amount: number | string | null; expense_date?: string | null; date?: string | null; supplier_invoice_id?: string | null; created_at?: string | null }
/** On the monthly list: no date and no bill behind it. A receipt Aria saved is stamped at midnight on its own day; a typed line never is. */
export const isMonthly = (r: Omit<ExpenseRow, 'label' | 'amount'>): boolean => !(r.expense_date || r.date || r.supplier_invoice_id || /T00:00:00(\.0+)?(Z|\+00:00)$/.test(String(r.created_at ?? '')))
/** The monthly list on the Cash flow page. Dated bills, and receipts Aria saved (stamped at midnight on the receipt's day), are one-offs and are left out. */
export function fixedCosts(rows: ExpenseRow[]): FixedCosts {
  const out: FixedCosts = { rows: [], blank: [], counted: [] }
  for (const r of rows) {
    if (!isMonthly(r)) continue
    const label = String(r.label ?? '').trim() || 'No name', monthly = Number(r.amount)
    if (PAY.test(label) || GOODS.test(label)) { if (monthly > 0) out.counted.push(label); continue }
    if (monthly > 0) out.rows.push({ label, monthly }); else out.blank.push(label)
  }
  return out
}

const weekday = (ymd: string) => new Date(ymd + 'T12:00:00Z').getUTCDay()
/** How many days of this date's month the shop trades. */
export function tradingDays(ymd: string, shut: number[] | null): number {
  const last = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7), 0)).getUTCDate()
  let n = 0; for (let d = 1; d <= last; d++) if (!shut?.includes(weekday(ymd.slice(0, 8) + String(d).padStart(2, '0')))) n++
  return n
}
/** Opening hours that run past midnight move the end of the day: open 17:00 to 02:00 means sales at 1 am are still last night's. Minutes after midnight, 0 when nothing runs over. */
export function dayEndsAfterMidnight(hours: Array<{ open_time: string | null; close_time: string | null; is_closed: boolean | null }>): number {
  return Math.max(0, ...hours.map(h => (daySpan(h)?.close ?? 0) - 1440).filter(m => m <= 6 * 60))
}

/** `outlet` leaves out the fixed costs: they are kept for the whole business. undefined = everything; null = only what has no shop on it. */
export function madeIn(x: MoneyInput, key: string, label: string, from: string, to: string, outlet?: string | null): Made {
  const days: string[] = []; for (let d = from; d <= to; d = addDaysYmd(d, 1)) days.push(d)
  const a = x.bounds(from).from, z = Math.min(x.bounds(to).to, x.now + 1), here = (o: string | null) => outlet === undefined || o === outlet
  const sales = x.sales.filter(s => s.at >= a && s.at < z && here(s.outlet_id)), ids = new Map(sales.map(s => [s.id, s]))
  let takings = 0, refunds = 0, gst = 0, card = 0, noGst = 0, noGstBack = 0, transactions = 0
  for (const s of sales) {
    if (s.refund) { refunds += Math.abs(s.total); if (s.tax === null) noGstBack++; else gst -= Math.abs(s.tax) }
    else { takings += s.total; transactions++; card += s.card; if (s.tax === null) noGst++; else gst += s.tax }
  }
  // Cost of what was sold.
  let goods = 0, costed = 0, backUnknown = 0; const noCost = new Map<string, string>(), withItems = new Set<string>(), dear = new Set<string>()
  for (const i of x.items) {
    const s = ids.get(i.sale_id); if (!s || !i.quantity) continue
    withItems.add(i.sale_id)
    if (i.unit_cost !== null) { goods += i.unit_cost * i.quantity; if (i.quantity > 0) costed++; if (i.paid && i.paid > 0 && i.unit_cost * i.quantity > i.paid) dear.add(i.name) }
    else if (i.quantity > 0) noCost.set(i.product_id ?? i.name, i.name); else backUnknown++
  }
  const bare = sales.filter(s => !s.refund && s.total > 0 && !withItems.has(s.id)).length
  // Wages: a shift over midnight is shared between the two days by the time worked on each.
  let pay = 0, sup = 0, fromRoster = false, worked = 0; const noRate = new Set<string>(), stuck = new Set<string>(), covered = new Set<string>()
  for (const w of x.work) {
    const s = Math.max(w.start, a), e = Math.min(w.end, z); if (e <= s || !here(w.outlet_id)) continue
    worked++; if (w.from === 'roster') fromRoster = true
    for (const d of days) { const b = x.bounds(d); if (w.start < b.to && w.end > b.from) covered.add(d) }
    if (w.stuck) { stuck.add(w.name); continue }
    if (w.cents === null) { noRate.add(w.name); continue }
    const part = (w.cents / 100) * ((e - s) / (w.end - w.start)); pay += part; sup += part * w.super_pct / 100
  }
  const dark = x.has_staff && outlet === undefined ? days.filter(d => { const b = x.bounds(d); return !covered.has(d) && sales.some(s => !s.refund && s.at >= b.from && s.at < b.to) }) : []
  // Fixed costs: the month's total over the days the shop trades in that month.
  const month = x.fixed.rows.reduce((t, r) => t + r.monthly, 0), whole = outlet === undefined
  const fixed = whole ? days.reduce((t, d) => t + (x.shut?.includes(weekday(d)) ? 0 : month / Math.max(1, tradingDays(d, x.shut))), 0) : 0
  const fees = x.card_fee_pct === null ? 0 : card * x.card_fee_pct / 100

  // Kept deposits belong to the whole business: a booking does not say which shop it is for.
  const keptHere = whole ? (x.kept ?? []).filter(k => k.at >= a && k.at < z) : []; let kept = 0; for (const k of keptHere) kept += k.cents / 100
  const missing: Missing[] = [], notes: string[] = []
  const noGoods = [noCost.size ? many(noCost.size, 'item sold has', 'items sold have') + ` no cost recorded: ${some([...noCost.values()])}` : '', bare ? many(bare, 'sale has', 'sales have') + ' no items listed' : ''].filter(Boolean)
  if (noGoods.length) missing.push({ key: 'goods', says: noGoods.join('. ') + '.', short: noCost.size ? many(noCost.size, 'item has no cost', 'items have no cost') : many(bare, 'sale has no items listed', 'sales have no items listed'), fix: noCost.size ? { label: 'Add the costs', href: '/dashboard/inventory?tab=valuation#costs' } : null, real_is: 'lower' })
  const noPay = [noRate.size ? `${some([...noRate])} ${noRate.size === 1 ? 'has' : 'have'} no pay rate` : '', stuck.size ? `${some([...stuck])} never clocked out` : '', dark.length ? (dark.length === 1 && days.length === 1 ? 'There were sales, but nobody clocked in and there is no roster' : `${many(dark.length, 'day', 'days')} with sales but no clock-ins and no roster`) : ''].filter(Boolean)
  if (noPay.length) missing.push({ key: 'wages', says: noPay.join('. ') + '.', short: noRate.size ? `${some([...noRate])} ${noRate.size === 1 ? 'has' : 'have'} no pay rate` : stuck.size ? `${some([...stuck])} never clocked out` : 'nobody clocked in', fix: noRate.size ? { label: 'Add the pay rate', href: '/dashboard/staff' } : { label: 'Fix the hours', href: '/dashboard/staff/timesheets' }, real_is: 'lower' })
  if (whole && (!x.fixed.rows.length || x.fixed.blank.length)) missing.push({ key: 'fixed', says: !x.fixed.rows.length ? 'Your rent and other monthly costs are not entered.' : `${some(x.fixed.blank)} ${x.fixed.blank.length === 1 ? 'has' : 'have'} no amount on your monthly list. Enter it, or remove the line.`, short: 'monthly costs are not entered', fix: { label: 'Add monthly costs', href: '/dashboard/cash-flow#monthly-costs' }, real_is: 'lower' })
  if (noGst) missing.push({ key: 'gst', says: many(noGst, 'sale has', 'sales have') + ' no GST recorded.', short: 'GST is missing on some sales', fix: null, real_is: 'lower' })
  if (kept > 0) missing.push({ key: 'gst', says: 'No GST is taken off kept deposits. Ask your accountant whether some is owed.', short: 'GST on kept deposits is not taken off', fix: null, real_is: 'lower' })
  if (noGstBack || backUnknown) missing.push({ key: noGstBack ? 'gst' : 'goods', says: noGstBack ? many(noGstBack, 'refund has', 'refunds have') + ' no GST recorded.' : 'Something came back to stock with no cost recorded.', short: 'a refund is missing its GST or cost', fix: null, real_is: 'higher' })
  if (x.card_fee_pct === null && card > 0) missing.push({ key: 'fees', says: 'Card fees are not taken off: Aria does not know what your card machine charges.', short: 'card fees are not entered', fix: { label: 'Add your card fee', href: '/dashboard/cash-flow#money' }, real_is: 'lower' })

  if (dear.size) notes.push(`${some([...dear])} ${dear.size === 1 ? 'costs' : 'cost'} more than ${dear.size === 1 ? 'it' : 'they'} sold for. Check the cost is for one, not a case.`)
  if (fromRoster) notes.push('Nobody clocked in on some days, so those wages come from the roster.')
  if (x.fixed.counted.length && whole) notes.push(`${some(x.fixed.counted)} on your monthly list ${x.fixed.counted.length === 1 ? 'is' : 'are'} not used here, because the real figure is counted above.`)
  if (whole && month > 0 && x.shut === null) notes.push('There are no opening hours on file, so monthly costs are shared over every day of the month.')

  const goodsUnknown = (noCost.size > 0 || bare > 0) && costed === 0, payUnknown = (noRate.size + stuck.size > 0 && pay === 0) || (dark.length > 0 && worked === 0)
  const lower = missing.some(m => m.real_is === 'lower'), higher = missing.some(m => m.real_is === 'higher')
  const certain: Certain = goodsUnknown || payUnknown || (noGst > 0 && noGst === transactions) || (lower && higher) ? 'not_known' : lower ? 'at_most' : higher ? 'at_least' : 'exact'
  const costs = r2(goods + pay + sup + fixed + fees), sum = r2(r2(takings) + r2(kept) - r2(refunds) - r2(gst) - r2(goods) - r2(pay) - r2(sup) - r2(fixed) - r2(fees)), made = certain === 'not_known' ? null : sum
  const open = (k: Missing['key']) => missing.some(m => m.key === k) ? ' Not complete.' : ''
  const lines: MoneyLine[] = [
    { key: 'sales', label: 'Sales', amount: r2(takings), source: `${many(transactions, 'completed sale', 'completed sales')} on your till.` },
    ...(refunds ? [{ key: 'refunds' as const, label: 'Refunds', amount: r2(-refunds), source: 'Counted on the day the money went back.' }] : []),
    ...(kept > 0 ? [{ key: 'kept' as const, label: 'Kept deposits', amount: r2(kept), source: `${many(keptHere.length, 'booking', 'bookings')} where the guest did not come or cancelled too late. Not in your sales. Stripe’s fee is not taken off.` }] : []),
    { key: 'gst', label: 'GST', amount: transactions && noGst === transactions ? null : r2(-gst), source: 'As recorded on each sale.' + open('gst') },
    { key: 'goods', label: 'Cost of what you sold', amount: goodsUnknown ? null : r2(-goods), source: 'Your latest recorded cost for each item.' + open('goods') },
    { key: 'wages', label: 'Wages', amount: payUnknown ? null : r2(-pay), source: (fromRoster ? 'Clock-ins, and the roster where nobody clocked in.' : 'Hours clocked so far, at each pay rate.') + open('wages') },
    { key: 'super', label: 'Super', amount: payUnknown ? null : r2(-sup), source: 'On those wages, at each person’s rate.' },
    ...(whole ? [{ key: 'fixed' as const, label: days.length === 1 ? 'Share of monthly costs' : 'Share of monthly costs for these days', amount: x.fixed.rows.length ? r2(-fixed) : null, source: x.fixed.rows.length ? `${some(x.fixed.rows.map(r => r.label))}: ${dollars(month)} a month over ${x.shut ? 'the days you trade' : 'every day'}.` + open('fixed') : 'Not entered.' }] : []),
    ...(card > 0 ? [{ key: 'fees' as const, label: 'Card fees', amount: x.card_fee_pct === null ? null : r2(-fees), source: x.card_fee_pct === null ? 'Not entered.' : `${x.card_fee_pct}% of card sales, as you entered.` }] : []),
  ]
  const why = (goodsUnknown && missing.find(m => m.key === 'goods')) || (payUnknown && missing.find(m => m.key === 'wages')) || missing[0]
  const headline = certain === 'not_known' ? 'Not known yet: ' + why.short : inWords(made!, certain)
  return { key, label, from, to, takings: r2(takings), refunds: r2(refunds), transactions, lines, costs, made, certain, headline, missing, notes }
}

/** 'trading day, to 2 am'. Empty for a shop whose day ends at midnight. */
export const tradingDayWords = (over: number): string => over > 0 ? `trading day, to ${Math.floor(over / 60) % 12 || 12}${over % 60 ? ':' + String(over % 60).padStart(2, '0') : ''} am` : ''

export interface Cash { balance: number; as_of: string | null; from: 'bank' | 'typed' }
export interface CashDays { days: number | null; at_most: boolean; per_day: number | null; says: string }
/** How long the cash would pay the bills if nothing came in, at what the last seven full days cost. */
export function cashDays(cash: Cash | null, week: Made): CashDays {
  if (!cash) return { days: null, at_most: false, per_day: null, says: 'Connect your bank, or type what is in it, to see how many days your cash lasts.' }
  const unknown = week.missing.filter(m => m.real_is === 'lower'), perDay = week.costs / 7
  if (!(perDay > 0) || week.certain === 'not_known') return { days: null, at_most: false, per_day: null, says: 'Not known yet: ' + (unknown[0]?.says ?? 'there were no costs in the last seven days.') }
  const days = Math.max(0, Math.floor(cash.balance / perDay)), at_most = unknown.length > 0
  return { days, at_most, per_day: r2(perDay), says: `${at_most ? 'At most ' : ''}${many(days, 'day', 'days')} if nothing came in, at ${dollars(perDay)} a day. That is what the last seven full days cost${at_most ? ', as far as Aria knows' : ''}.` }
}

export interface SafeParts { bills_due: number; bills_count: number; bills_no_date: number; super_aside: number; super_unknown: string[]; wages_unpaid: number; hours_unpriced: number; pay_approved_unpaid: number
  /** M94 — GST taken at the till and not yet paid to the tax office. Left out = not looked at. */ gst?: GstAside }
export interface GstAside { /** Taken off. */ total: number; quarters: Array<{ label: string; amount: number; due: string }>; /** Sales with no GST recorded either way. */ sales_unknown: number; /** The business said it is not registered. */ not_registered: boolean }
export interface Safe { amount: number | null; at_most: boolean; says: string }
/** The balance less what is already spoken for. Only with a balance. */
export function safeToSpend(cash: Cash | null, p: SafeParts): Safe {
  if (!cash) return { amount: null, at_most: false, says: 'Needs your bank balance. Connect your bank, or type it in.' }
  const amount = r2(cash.balance - p.bills_due - p.super_aside - p.wages_unpaid - p.pay_approved_unpaid - (p.gst?.total ?? 0)), at_most = p.super_unknown.length > 0 || p.hours_unpriced > 0 || p.bills_no_date > 0 || !!p.gst?.sales_unknown
  return { amount, at_most, says: (amount < 0 ? `You are ${dollars(-amount)} short of what is already owed. ` : '') + (p.gst ? 'Your balance less GST on your sales, bills due in the next 14 days, unpaid wages and super. Tax taken from wages, income tax and rent still to pay are not taken off.' : 'Your balance less bills due in the next 14 days, unpaid wages and super. GST, other tax and rent still to pay are not taken off.') + (at_most ? ' The real figure is lower: ' + [p.super_unknown.length ? `${some(p.super_unknown)} ${p.super_unknown.length === 1 ? 'has' : 'have'} no pay rate` : p.hours_unpriced > 0 ? 'some hours have no pay rate' : '', p.bills_no_date ? many(p.bills_no_date, 'unpaid bill has', 'unpaid bills have') + ' no due date' : '', p.gst?.sales_unknown ? many(p.gst.sales_unknown, 'sale has', 'sales have') + ' no GST recorded' : ''].filter(Boolean).join(', and ') + '.' : '') }
}

/** M94 — the working of "Spendable today", line by line. null = not known, and what is not known is named in `missing`. */
export interface SpendLine { label: string; amount: number | null; source: string }
export function spendWorking(cash: (Cash & { accounts?: number }) | null, p: SafeParts): { lines: SpendLine[]; missing: string[] } {
  const g = p.gst, missing: string[] = []
  if (!cash) missing.push('Your bank balance')
  if (!g) missing.push('GST on your sales')
  if (g?.not_registered) missing.push('GST, because you are set as not registered for it')
  if (g?.sales_unknown) missing.push(`GST on ${many(g.sales_unknown, 'sale', 'sales')} with none recorded`)
  if (p.bills_no_date) missing.push(many(p.bills_no_date, 'unpaid bill', 'unpaid bills') + ' with no due date')
  if (p.super_unknown.length) missing.push(`Pay and super for ${some(p.super_unknown)}: no pay rate`)
  else if (p.hours_unpriced > 0) missing.push('Pay for some hours: no pay rate')
  missing.push('Tax taken from wages, income tax, loan repayments and rent still to pay')
  return {
    lines: [
      { label: 'In the bank', amount: cash ? cash.balance : null, source: cash ? (cash.from === 'bank' ? `Your connected bank${cash.accounts && cash.accounts > 1 ? `, ${cash.accounts} accounts` : ''}` : 'The balance you typed in') : 'No balance yet' },
      { label: 'GST to set aside', amount: g ? -g.total || 0 : null, source: !g ? 'Not read' : g.not_registered ? 'You are set as not registered for GST' : g.quarters.map(q => `${q.label}: ${dollars(q.amount)}, due ${q.due}`).join('. ') + '. From your sales. GST you can claim back on bills is not counted, so you may owe less' },
      { label: 'Wages due', amount: -(p.wages_unpaid + p.pay_approved_unpaid) || 0, source: 'Hours worked and approved pay runs, not marked as paid' },
      { label: 'Super due', amount: -p.super_aside || 0, source: 'For pay already worked and the shifts left this week' },
      { label: 'Bills due', amount: -p.bills_due || 0, source: p.bills_count ? `${many(p.bills_count, 'supplier bill', 'supplier bills')} late or due in the next 14 days` : 'No supplier bills late or due in the next 14 days' },
    ], missing,
  }
}
