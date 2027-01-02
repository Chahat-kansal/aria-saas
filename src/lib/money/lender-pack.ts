/** M110 — the figures a bank or broker asks for, from the shop's own records, each with where it came from and what is missing. Nothing is estimated and nothing is advice. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { readMoneySales } from '@/lib/aria/revenue-snapshot'
import { priorQuarter, quarterForYmd } from '@/lib/agents/bas-agent'
import { addDaysYmd, formatAuDate } from '@/lib/date-au'
import { gstInSales, openBills, readCash, type Bill } from './load'
import { fixedCosts, isMonthly, type Cash, type ExpenseRow } from './made'
import { dayRunsOver, tradingDate, tradingWindow } from './trading-day'

export interface PackMonth {
  month: string; label: string; sales: number; refunds: number; transactions: number; gst: number; gst_unknown: number; /** Sales less refunds and GST. */ net: number
  /** Days with at least one completed sale. */ days: number
  bills: number; expenses: number; /** Gross pay and super from approved pay runs. null = no pay run that month. */ wages: number | null
}
export interface PackQuarter { label: string; gst_on_sales: number; gst_unknown: number; gst_on_bills: number; bills_no_gst: number; bas: string; whole: boolean }
export interface LenderPack {
  business: { name: string; abn: string | null; gst: string }; made_on: string; from: string; to: string; months: PackMonth[]; totals: Omit<PackMonth, 'month' | 'label' | 'wages'> & { wages: number | null }
  monthly_list: Array<{ label: string; monthly: number }>; quarters: PackQuarter[]; bills: { list: Bill[]; total: number; late: number; no_date: number }; cash: (Cash & { accounts: number }) | null
  sources: Record<'sales' | 'spending' | 'gst' | 'bills' | 'cash', string>; gaps: string[]
}
type Res = { data: unknown; error: { message: string } | null }
const rows = <T,>(what: string, q: Res): T[] => { if (q.error) throw new Error(what + ' read failed: ' + q.error.message); return (q.data ?? []) as T[] }
const r2 = (n: number) => { const x = Math.round(n * 100) / 100; return x === 0 ? 0 : x }, ymd = (d: Date) => d.toISOString().slice(0, 10)
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The whole months before this one, oldest first. This month is not over, so it is not in the pack. */
export function wholeMonths(today: string, n: number): Array<{ month: string; label: string; from: string; to: string }> {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1
  return Array.from({ length: n }, (_, i) => { const at = new Date(Date.UTC(y, m - n + i, 1)), end = new Date(Date.UTC(y, m - n + i + 1, 0)); return { month: ymd(at).slice(0, 7), label: `${NAMES[at.getUTCMonth()]} ${at.getUTCFullYear()}`, from: ymd(at), to: ymd(end) } })
}

export async function loadLenderPack(businessId: string, count = 12, now = new Date()): Promise<LenderPack> {
  const tz = await resolveBusinessTimezone(businessId), over = await dayRunsOver(businessId), today = tradingDate(now, tz, over), months = wholeMonths(today, count), from = months[0].from, to = months[months.length - 1].to
  const [biz, expenses, invoices, runs, drafts, owed, cash] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, abn, gst_registered').eq('id', businessId).limit(1).then(q => rows<{ name: string | null; abn: string | null; gst_registered: boolean | null }>('businesses', q)),
    allRows(supabaseAdmin.from('business_expenses').select('id, label, amount, expense_date, date, supplier_invoice_id, created_at').eq('business_id', businessId).order('id')).then(q => rows<ExpenseRow & { id: string }>('business_expenses', q)),
    allRows(supabaseAdmin.from('supplier_invoices').select('id, total, amount, gst_amount, invoice_date, status').eq('business_id', businessId).gte('invoice_date', from).lte('invoice_date', to).order('id')).then(q => rows<{ id: string; total: number | null; amount: number | null; gst_amount: number | null; invoice_date: string; status: string | null }>('supplier_invoices', q)),
    allRows(supabaseAdmin.from('payroll_runs').select('id, total_gross_cents, total_super_cents, period_end').eq('business_id', businessId).eq('status', 'approved').gte('period_end', from).lte('period_end', to).order('id')).then(q => rows<{ total_gross_cents: number; total_super_cents: number | null; period_end: string }>('payroll_runs', q)),
    supabaseAdmin.from('bas_drafts').select('period_start, status').eq('business_id', businessId).limit(60).then(q => rows<{ period_start: string; status: string | null }>('bas_drafts', q)),
    openBills(businessId, today), readCash(businessId, tz),
  ])
  const bills = invoices.filter(i => !['cancelled', 'void', 'voided', 'rejected'].includes(String(i.status ?? '').toLowerCase())), billIds = new Set(bills.map(b => b.id)), cost = (b: { total: number | null; amount: number | null }) => Number(b.total) || Number(b.amount) || 0
  const spent = expenses.filter(e => !isMonthly(e) && !(e.supplier_invoice_id && billIds.has(e.supplier_invoice_id))).map(e => ({ on: (e.expense_date ?? e.date ?? e.created_at ?? '').slice(0, 10), amount: Number(e.amount) || 0 }))
  const out: PackMonth[] = []
  // One month at a time: a busy shop's year of sales does not have to fit in memory at once.
  for (const m of months) {
    const w = tradingWindow(m.from, m.to, tz, over), sold = await readMoneySales(businessId, w.start, w.end), gst = await gstInSales(businessId, sold), runsIn = runs.filter(r => r.period_end.slice(0, 7) === m.month)
    const open = new Set<string>()
    let sales = 0, refunds = 0, transactions = 0, b = 0, e = 0, pay = 0
    for (const s of sold) if (s.refund) refunds -= Number(s.total_amount) || 0; else { sales += Number(s.total_amount) || 0; transactions++; open.add(tradingDate(new Date(s.created_at), tz, over)) }
    for (const x of bills) if (x.invoice_date.slice(0, 7) === m.month) b += cost(x)
    for (const x of spent) if (x.on.slice(0, 7) === m.month) e += x.amount
    for (const x of runsIn) pay += (Number(x.total_gross_cents) || 0) + (Number(x.total_super_cents) || 0)
    out.push({ month: m.month, label: m.label, sales: r2(sales), refunds: r2(refunds), transactions, days: open.size, gst: gst.total, gst_unknown: gst.unknown, net: r2(sales - refunds - gst.total), bills: r2(b), expenses: r2(e), wages: runsIn.length ? r2(pay / 100) : null })
  }
  const sum = (f: (m: PackMonth) => number) => { let t = 0; for (const m of out) t += f(m); return r2(t) }
  const totals = { sales: sum(m => m.sales), refunds: sum(m => m.refunds), transactions: sum(m => m.transactions), days: sum(m => m.days), gst: sum(m => m.gst), gst_unknown: sum(m => m.gst_unknown), net: sum(m => m.net), bills: sum(m => m.bills), expenses: sum(m => m.expenses), wages: out.some(m => m.wages !== null) ? sum(m => m.wages ?? 0) : null }

  const quarters: PackQuarter[] = []
  for (let q = quarterForYmd(to); ymd(q.period_end) >= from; q = priorQuarter(q)) {
    const a = ymd(q.period_start), z = ymd(q.period_end), inQ = out.filter(m => m.month >= a.slice(0, 7) && m.month <= z.slice(0, 7)), its = bills.filter(b => b.invoice_date.slice(0, 10) >= a && b.invoice_date.slice(0, 10) <= z), status = drafts.find(d => d.period_start.slice(0, 10) === a)?.status
    let on_sales = 0, unknown = 0, on_bills = 0, none = 0
    for (const m of inQ) { on_sales += m.gst; unknown += m.gst_unknown }
    for (const b of its) { if (b.gst_amount === null) none++; else on_bills += Number(b.gst_amount) || 0 }
    quarters.unshift({ label: q.quarter, gst_on_sales: r2(on_sales), gst_unknown: unknown, gst_on_bills: r2(on_bills), bills_no_gst: none, bas: status === 'lodged' || status === 'submitted' ? 'Marked as lodged in Aria' : 'Not marked as lodged in Aria', whole: inQ.length === 3 })
  }
  let total = 0, late = 0
  for (const b of owed) { total += b.amount; if (b.late) late += b.amount }
  const empty = out.filter(m => !m.transactions), noPay = out.filter(m => m.wages === null), monthly = fixedCosts(expenses), undated = owed.filter(b => !b.due).length, b = biz[0]
  let noGst = 0
  for (const q of quarters) noGst += q.bills_no_gst
  const gaps = [
    empty.length ? `No sales recorded in ${empty.map(m => m.label).join(', ')}. Sales made outside Aria are not in this pack.` : 'Sales made outside Aria, if there were any, are not in this pack.',
    totals.gst_unknown ? `${many(totals.gst_unknown, 'sale has', 'sales have')} no GST recorded, so GST is at least the figure shown.` : '',
    noPay.length === out.length ? 'No approved pay runs in Aria for this time, so wages are not shown.' : noPay.length ? `No approved pay run for ${noPay.map(m => m.label).join(', ')}.` : '',
    !bills.length ? 'No supplier bills recorded in this time.' : noGst ? `${many(noGst, 'supplier bill has', 'supplier bills have')} no GST amount recorded.` : '',
    monthly.rows.length ? 'Monthly costs such as rent are a list the owner typed, as it stands today. They are not in the month by month spending.' : 'No monthly costs such as rent are on the list.',
    monthly.blank.length ? `On the monthly list with no amount: ${monthly.blank.join(', ')}.` : '',
    undated ? `${many(undated, 'unpaid bill has', 'unpaid bills have')} no due date.` : '',
    !cash ? 'The bank balance is not known. No bank is connected and none was typed in.' : cash.from === 'typed' ? 'The bank balance was typed in by the owner, not read from a bank.' : '',
    !b?.abn ? 'No ABN on file.' : '', 'Loans, tax debts, owner’s drawings and assets are not recorded in Aria.',
  ].filter(Boolean)
  return {
    business: { name: b?.name || 'Name not recorded', abn: b?.abn || null, gst: b?.gst_registered === true ? 'Registered' : b?.gst_registered === false ? 'Not registered' : 'Not recorded' }, made_on: today, from, to, months: out, totals,
    monthly_list: monthly.rows, quarters, bills: { list: owed, total: r2(total), late: r2(late), no_date: undated }, cash,
    sources: {
      sales: 'Completed sales at the till and online, by the day they were made. Voided and parked sales are not counted. Refunds are taken off in the month they were given.',
      spending: 'Supplier bills by invoice date, other expenses by the date recorded, and approved pay runs (gross pay and super) by the day the period ended. A bill that is also an expense is counted once.',
      gst: 'GST recorded on each sale, less refunds, beside the GST recorded on supplier bills. This is not a BAS.',
      bills: `Supplier bills in Aria not marked as paid, on ${formatAuDate(today)}.`, cash: cash ? (cash.from === 'bank' ? `${many(cash.accounts, 'connected bank account', 'connected bank accounts')}. Credit cards and loans are left out.` : 'Typed in by the owner.') : 'No source.',
    },
    gaps,
  }
}
