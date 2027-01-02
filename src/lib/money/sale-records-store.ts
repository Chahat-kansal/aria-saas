/** M280 — the counts behind the list. Server only; the route has checked it is the owner. Each part is read on its own: one that fails says so, and is never called missing. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { businessToday, toAESTStart } from '@/lib/date-au'
import { countBaseline, lastCounted } from '@/lib/inventory/count-baseline'
import { saleRecords, type Found, type SaleRecord } from './sale-records'

type Res = { data: unknown; error: { message: string } | null; count?: number | null }
export async function loadSaleRecords(bid: string): Promise<{ records: SaleRecord[] }> {
  const tz = await resolveBusinessTimezone(bid), today = businessToday(tz), sb = supabaseAdmin
  const safe = async <T,>(what: string, f: () => Promise<T>): Promise<T | null> => { try { return await f() } catch (e) { console.error('[sale-records]', what, (e as Error).message); return null } }
  const count = (what: string, q: PromiseLike<Res>) => safe(what, async () => { const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0 })
  const list = async <T,>(q: PromiseLike<Res>): Promise<T[]> => { const r = await q; if (r.error) throw new Error(r.error.message); return (r.data ?? []) as T[] }
  /** One small question for each of the last 36 months: a busy shop's sales are not all read to count months. */
  const months = safe('sales', async () => {
    const [y, m] = today.split('-').map(Number), first = (i: number) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 10)
    const hit = await Promise.all(Array.from({ length: 36 }, async (_, i) => (await list(sb.from('pos_sales').select('id').eq('business_id', bid).eq('status', 'completed').gte('created_at', toAESTStart(first(i), tz)).lt('created_at', toAESTStart(first(i - 1), tz)).limit(1))).length))
    let t = 0; for (const h of hit) t += h; return t
  })
  const spending = safe('spending', async () => {
    const [e, b] = await Promise.all([list<{ expense_date: string | null; date: string | null }>(allRows(sb.from('business_expenses').select('id, expense_date, date').eq('business_id', bid).order('id'))), list<{ invoice_date: string | null }>(allRows(sb.from('supplier_invoices').select('id, invoice_date').eq('business_id', bid).order('id')))])
    return { months: new Set([...e.map(x => x.expense_date ?? x.date), ...b.map(x => x.invoice_date)].filter((d): d is string => !!d).map(d => d.slice(0, 7))).size, bills: b.length }
  })
  const [mo, sp, bas, pay, staff, papersOf, stock, suppliers, contracts, papers, customers, reviews] = await Promise.all([
    months, spending,
    count('bas', sb.from('bas_drafts').select('id', { count: 'exact', head: true }).eq('business_id', bid)), count('pay runs', sb.from('payroll_runs').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('status', 'approved')),
    count('staff', sb.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', bid).or('status.is.null,status.neq.inactive')), count('staff papers', sb.from('staff_documents').select('id', { count: 'exact', head: true }).eq('business_id', bid).or('document_type.ilike.%contract%,document_type.ilike.%agreement%,document_name.ilike.%contract%,document_name.ilike.%agreement%')),
    safe('stock', async () => { const [b, at] = await Promise.all([countBaseline(sb, bid), lastCounted(sb, bid)]), since = new Date(Date.now() - 90 * 86400_000).toISOString(); return { total: b.total, counted: b.counted, recent: Math.min(b.counted, [...at.values()].filter(t => t && t >= since).length) } }),
    count('suppliers', sb.from('pos_suppliers').select('id', { count: 'exact', head: true }).eq('business_id', bid)), count('supplier contracts', sb.from('supplier_contracts').select('id', { count: 'exact', head: true }).eq('business_id', bid)),
    safe('papers', async () => (await list<{ title: string; category: string | null; document_url: string | null; evidence_url: string | null; expiry_date: string | null }>(sb.from('compliance_items').select('title, category, document_url, evidence_url, expiry_date').eq('business_id', bid).limit(500))).map(p => ({ title: p.title, category: p.category, has_file: !!(p.document_url || p.evidence_url), expiry: p.expiry_date }))),
    count('customers', sb.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', bid).is('deleted_at', null)), count('reviews', sb.from('google_reviews').select('id', { count: 'exact', head: true }).eq('business_id', bid)),
  ])
  const found: Found = { months: mo, spending_months: sp?.months ?? null, bills: sp?.bills ?? null, bas, pay_runs: pay, staff, staff_papers: papersOf, stock, suppliers, supplier_contracts: contracts, papers, customers, reviews }
  return { records: saleRecords(found, today) }
}
