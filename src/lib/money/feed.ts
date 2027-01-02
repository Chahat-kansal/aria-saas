/** M94 — the reads behind money in and out. Server only; the caller has checked who is asking. A failed read throws: a list with a part missing is not shown as whole. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { readMoneySales } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd } from '@/lib/date-au'
import { paidOn } from '@/lib/staff/pay-paid-notes'
import { isMonthly } from './made'
import { dayRunsOver, tradingDate, tradingWindow } from './trading-day'
import { shapeFeed, type Feed, type FeedRow, type FeedSource } from './feed-shape'

const MOST = 200
type Res = { data: unknown; error: { message: string } | null }
const rows = <T,>(what: string, q: Res): T[] => { if (q.error) throw new Error(what + ' read failed: ' + q.error.message); return (q.data ?? []) as T[] }

export async function loadFeed(businessId: string, o: { days: number; source: FeedSource | null; outlet: string | null }, now = new Date()): Promise<Feed> {
  const tz = await resolveBusinessTimezone(businessId), over = await dayRunsOver(businessId), to = tradingDate(now, tz, over), from = addDaysYmd(to, 1 - o.days), w = tradingWindow(from, to, tz, over)
  const day = (iso: string) => tradingDate(new Date(iso), tz, over), within = (d: string | null | undefined): d is string => !!d && d >= from && d <= to
  const [sales, outlets, cash, expenses, bills, runs, bank] = await Promise.all([
    readMoneySales(businessId, w.start, w.end),
    supabaseAdmin.from('pos_outlets').select('id, name').eq('business_id', businessId).order('name').then(q => rows<{ id: string; name: string }>('pos_outlets', q)),
    allRows(supabaseAdmin.from('pos_cash_movements').select('id, type, amount, note, created_at').eq('business_id', businessId).in('type', ['cash_in', 'cash_out']).gte('created_at', w.start).lte('created_at', w.end).order('id')).then(q => rows<{ id: string; type: string; amount: number; note: string | null; created_at: string }>('pos_cash_movements', q)),
    allRows(supabaseAdmin.from('business_expenses').select('id, label, amount, expense_date, date, supplier_invoice_id, created_at').eq('business_id', businessId).order('id')).then(q => rows<{ id: string; label: string; amount: number | null; expense_date: string | null; date: string | null; supplier_invoice_id: string | null; created_at: string | null }>('business_expenses', q)),
    allRows(supabaseAdmin.from('supplier_invoices').select('id, supplier_name, total, amount, invoice_date, status').eq('business_id', businessId).eq('status', 'paid').gte('invoice_date', from).lte('invoice_date', to).order('id')).then(q => rows<{ id: string; supplier_name: string | null; total: number | null; amount: number | null; invoice_date: string }>('supplier_invoices', q)),
    supabaseAdmin.from('payroll_runs').select('id, notes, total_gross_cents, period_end').eq('business_id', businessId).eq('status', 'approved').gte('period_end', addDaysYmd(from, -60)).limit(200).then(q => rows<{ id: string; notes: string | null; total_gross_cents: number; period_end: string }>('payroll_runs', q)),
    allRows(supabaseAdmin.from('bank_transactions').select('id, amount, direction, description, transaction_date').eq('business_id', businessId).gte('transaction_date', from).lte('transaction_date', to).order('id')).then(q => rows<{ id: string; amount: number | null; direction: string | null; description: string | null; transaction_date: string }>('bank_transactions', q)),
  ])
  const out: FeedRow[] = [], notes: string[] = []
  // One row for each shop's day: a list of every coffee would hide everything else.
  const days = new Map<string, FeedRow & { n: number }>()
  for (const s of sales) {
    const date = day(s.created_at), source: FeedSource = s.refund ? 'refunds' : 'sales', id = [source, date, s.outlet_id ?? ''].join(':'), r = days.get(id) ?? { id, date, source, label: '', amount: 0, outlet_id: s.outlet_id ?? null, n: 0 }
    r.amount += Number(s.total_amount) || 0; r.n++; days.set(id, r)
  }
  for (const { n, ...r } of days.values()) out.push({ ...r, amount: Math.round(r.amount * 100) / 100, label: `${n} ${r.source === 'sales' ? (n === 1 ? 'sale' : 'sales') : n === 1 ? 'refund' : 'refunds'}` })
  for (const c of cash) out.push({ id: c.id, date: day(c.created_at), source: 'cash', label: c.note || (c.type === 'cash_in' ? 'Put in the drawer' : 'Taken from the drawer'), amount: (c.type === 'cash_in' ? 1 : -1) * Math.abs(Number(c.amount) || 0), outlet_id: null })
  let blank = 0, monthly = 0
  const bill = new Set(bills.map(b => b.id))
  for (const e of expenses) {
    if (isMonthly(e)) { if (Number(e.amount) > 0) monthly++; continue }
    const date = (e.expense_date ?? e.date ?? e.created_at)?.slice(0, 10)
    // The bill itself is on the list already.
    if (!within(date) || (e.supplier_invoice_id && bill.has(e.supplier_invoice_id))) continue
    if (e.amount === null) { blank++; continue }
    if (Number(e.amount)) out.push({ id: e.id, date, source: 'expenses', label: e.label || 'Expense', amount: -Number(e.amount), outlet_id: null })
  }
  for (const b of bills) { const a = Number(b.total) || Number(b.amount) || 0; if (a) out.push({ id: b.id, date: b.invoice_date.slice(0, 10), source: 'bills', label: b.supplier_name || 'Supplier', amount: -a, outlet_id: null }) }
  for (const r of runs) { const on = paidOn(r.notes); if (within(on)) out.push({ id: r.id, date: on, source: 'wages', label: `Pay run to ${r.period_end.slice(8, 10)}/${r.period_end.slice(5, 7)}, before tax`, amount: -Number(r.total_gross_cents) / 100, outlet_id: null }) }
  for (const t of bank) { const a = Number(t.amount) || 0, out_ = t.direction ? t.direction !== 'credit' : a < 0; if (a) out.push({ id: t.id, date: t.transaction_date.slice(0, 10), source: 'bank', label: t.description || 'Bank transaction', amount: out_ ? -Math.abs(a) : Math.abs(a), outlet_id: null }) }
  if (bills.length) notes.push('A supplier bill is shown on its invoice date: the day it was paid is not recorded.')
  if (monthly) notes.push(`${monthly} monthly ${monthly === 1 ? 'cost' : 'costs'} on your list, such as rent, ${monthly === 1 ? 'has' : 'have'} no payment date, so ${monthly === 1 ? 'it is' : 'they are'} not here.`)
  if (blank) notes.push(`${blank} ${blank === 1 ? 'expense has' : 'expenses have'} no amount and ${blank === 1 ? 'is' : 'are'} not here.`)
  if (!bank.length) notes.push('Nothing from a bank in this time. Connect your bank to see what reached it.')
  return { from, to, outlets, notes, ...shapeFeed(out, o, MOST) }
}
