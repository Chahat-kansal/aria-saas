// LIVE-REPAIR-3 C7 — the customers page's "Aria Intel" panel reads favourite_product,
// visit_frequency and purchases. All three are facts about the customer's own completed sales, so
// they are computed here deterministically — no model call. A field that cannot be computed
// honestly is left out (the panel hides it) rather than guessed.

export interface IntelSale {
  id: string
  total_amount: number | string | null
  created_at: string
  pos_sale_items?: Array<{ product_name: string | null; quantity: number | string | null }> | null
}

export interface CustomerPanelIntel {
  favourite_product?: string
  visit_frequency?: string
  purchases: Array<{ date: string; amount: number; items: string }>
}

export function buildCustomerPanelIntel(sales: IntelSale[]): CustomerPanelIntel {
  const sorted = [...sales].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const purchases = sorted.map(s => ({
    date: s.created_at,
    amount: Number(s.total_amount) || 0,
    items: (s.pos_sale_items ?? [])
      .filter(i => i.product_name)
      .map(i => `${Number(i.quantity) || 1}× ${i.product_name}`).join(', '),
  }))

  const qty = new Map<string, number>()
  for (const s of sorted) for (const i of s.pos_sale_items ?? []) {
    if (!i.product_name) continue
    qty.set(i.product_name, (qty.get(i.product_name) ?? 0) + (Number(i.quantity) || 1))
  }
  let favourite_product: string | undefined
  let best = 0
  for (const [name, q] of qty) if (q > best) { best = q; favourite_product = name }

  let visit_frequency: string | undefined
  if (sorted.length >= 2) {
    const spanDays = (new Date(sorted[0].created_at).getTime() - new Date(sorted[sorted.length - 1].created_at).getTime()) / 86_400_000
    if (spanDays > 0) {
      const every = Math.max(1, Math.round(spanDays / (sorted.length - 1)))
      visit_frequency = every === 1 ? 'About every day' : `About every ${every} days`
    }
  }

  return {
    purchases,
    ...(favourite_product ? { favourite_product } : {}),
    ...(visit_frequency ? { visit_frequency } : {}),
  }
}

// ── LIVE-REPAIR-3 follow-up — one matcher for "this `customers` row's sales" ────────────────
// pos_sales links to pos_customers (customer_id) and carries customer_phone; it has NO
// customer_email column. A `customers` row's sales are: customer_id = its own id or the id of a
// pos_customers row in the SAME business with the same phone/email, or customer_phone = its
// phone. Always business-scoped, always status = 'completed' (RULE 6). Exact matches only.
// Used by GET /api/aria/customer-intel, /api/customers/[id] and /api/customers/[id]/ai-summary.

type Row = { id: string; created_at: string; total_amount?: unknown }
// Minimal structural view of the supabase client so this file stays testable without it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any }

export async function findCustomerSales<T extends Row = Row>(
  db: Db,
  businessId: string,
  customer: { id: string; phone?: string | null; email?: string | null },
  columns: string,
  limit: number,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const ids = new Set<string>([customer.id])
  for (const [col, val] of [['phone', customer.phone], ['email', customer.email]] as const) {
    if (!val) continue
    const { data, error } = await db.from('pos_customers').select('id')
      .eq('business_id', businessId).eq(col, val).is('deleted_at', null).limit(20)
    if (error) return { data: [], error }
    for (const r of (data ?? []) as Array<{ id: string }>) ids.add(r.id)
  }

  const out = new Map<string, T>()
  const byId = await db.from('pos_sales').select(columns)
    .eq('business_id', businessId).eq('status', 'completed').in('customer_id', [...ids])
    .order('created_at', { ascending: false }).limit(limit)
  if (byId.error) return { data: [], error: byId.error }
  for (const s of (byId.data ?? []) as T[]) out.set(s.id, s)

  if (customer.phone) {
    const byPhone = await db.from('pos_sales').select(columns)
      .eq('business_id', businessId).eq('status', 'completed').eq('customer_phone', customer.phone)
      .order('created_at', { ascending: false }).limit(limit)
    if (byPhone.error) return { data: [], error: byPhone.error }
    for (const s of (byPhone.data ?? []) as T[]) out.set(s.id, s)
  }

  const data = [...out.values()]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit)
  return { data, error: null }
}
