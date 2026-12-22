import { supabaseAdmin } from '@/lib/supabase-admin'
import { PRODUCT_MAP } from '@/lib/aria/product-map'
import { pageRecord, pagePath } from './page-context'

/**
 * GAPS-1 (L4 / #33) — "THIS PAGE", ON EVERY PAGE. A few words of context for a question asked from the
 * floating Ask: which page the owner is on (named by the product map, never by the client's text), and,
 * when a record is open that has no @-mention kind of its own, that record re-read by id AND business id.
 * Personal data stays at the mention rules' minimum: never a phone, an email, an address or notes.
 */
const money = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? 'unknown' : '$' + Number(v).toFixed(2))
const day = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10) : 'not set')

/** The page's own name and purpose: the longest product-map route that contains it. Pure. */
export function pageFact(route: unknown): string {
  const path = pagePath(route)
  if (!path) return ''
  const hit = PRODUCT_MAP.filter(p => path === p.route || path.startsWith(p.route + '/')).sort((a, b) => b.route.length - a.route.length)[0]
  if (!hit) return ''
  return '\n\n[The owner is asking from the "' + hit.feature + '" page (' + hit.blurb + '). "This page", "here" and "this" mean it. You cannot see the screen: read the records with your tools before stating any figure.]'
}

async function recordLine(bid: string, type: string, id: string): Promise<string | null> {
  const read = async (table: string, cols: string) => {
    const { data, error } = await supabaseAdmin.from(table).select(cols).eq('id', id).eq('business_id', bid).maybeSingle()
    if (error) throw new Error(table + ': ' + error.message)
    return data as unknown as Record<string, unknown> | null
  }
  if (type === 'crm_customer') {
    // The page lists till customers beside CRM ones, so an id can belong to either table.
    const c = await read('customers', 'name, visit_count, total_spend, last_visit, customer_type')
    if (c) return 'customer ' + (c.name ?? 'unnamed') + ': ' + (c.visit_count ?? 0) + ' visits, ' + money(c.total_spend) + ' spent, last visit ' + day(c.last_visit)
    const p = await read('pos_customers', 'name, visit_count, total_spent, last_visit')
    return p ? 'customer ' + (p.name ?? 'unnamed') + ': ' + (p.visit_count ?? 0) + ' visits, ' + money(p.total_spent) + ' spent, last visit ' + day(p.last_visit) : null
  }
  if (type === 'invoice') {
    const i = await read('invoices', 'invoice_number, status, bill_to_name, total, issue_date, due_date, paid_at')
    return i ? 'invoice ' + (i.invoice_number ?? '') + ' to ' + (i.bill_to_name ?? 'no name') + ': ' + money(i.total) + ', ' + (i.status ?? 'status unknown') + ', issued ' + day(i.issue_date) + ', due ' + day(i.due_date) + (i.paid_at ? ', paid ' + day(i.paid_at) : '') : null
  }
  if (type === 'sale') {
    const s = await read('pos_sales', 'sale_number, status, total_amount, payment_method, created_at')
    return s ? 'sale ' + (s.sale_number ?? '') + ': ' + money(s.total_amount) + ', ' + (s.payment_method ?? 'payment unknown') + ', ' + (s.status ?? 'status unknown') + ', ' + day(s.created_at) : null
  }
  if (type === 'wholesale_order') {
    const o = await read('wholesale_orders', 'order_number, status, total, delivery_date')
    return o ? 'wholesale order ' + (o.order_number ?? '') + ': ' + money(o.total) + ', ' + (o.status ?? 'status unknown') + ', delivery ' + day(o.delivery_date) : null
  }
  return null
}

export async function pageBlock(businessId: string, pageContext: unknown): Promise<string> {
  const ctx = (pageContext ?? null) as { route?: unknown } | null
  let out = pageFact(ctx?.route)
  const rec = pageRecord(pageContext)
  if (rec && !rec.mention) {
    try {
      const line = await recordLine(businessId, rec.type, rec.id)
      out += line
        ? '\n[Open on that page, read from this business just now: ' + line + ' (id ' + rec.id + '). "This" means it.]'
        : '\n[The record open on that page could not be found in this business. Say so if asked about it; never guess.]'
    } catch (e) { console.error('[aria/ask] page record read failed:', (e as Error).message) }
  }
  return out
}
