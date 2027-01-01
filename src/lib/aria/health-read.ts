import type { SupabaseClient } from '@supabase/supabase-js'
import { allRows } from '@/lib/pos/read-all'
import { healthScore, type Health } from './health-score'

const DAY = 86_400_000
type Counted = PromiseLike<{ count: number | null; error: { message: string } | null }>
type Sale = { total_amount: number | null; created_at: string }

/** null = it could not be read. It was 0 before, which scored a failed read as "nothing wrong". */
async function countOf(q: Counted): Promise<number | null> {
  try { const r = await q; return r.error ? null : r.count ?? null } catch { return null }
}
async function pair<A extends string, B extends string>(a: A, qa: Counted, b: B, qb: Counted) {
  const [x, y] = await Promise.all([countOf(qa), countOf(qb)])
  return x === null || y === null ? null : { [a]: x, [b]: y } as Record<A | B, number>
}

/**
 * Reads what healthScore needs, for one business the caller has already been allowed to see.
 * `sales`: completed sales covering the last 14 days, when the caller has them (health-signals reads 56 days).
 */
export async function readHealth(db: SupabaseClient, businessId: string, opts: { sales?: Sale[] | null; now?: number } = {}): Promise<Health> {
  const now = opts.now ?? Date.now(), iso = (d: number) => new Date(now + d * DAY).toISOString()
  const count = (t: string) => db.from(t).select('id', { count: 'exact', head: true }).eq('business_id', businessId)
  const stock = () => count('pos_products').eq('track_stock', true).not('track_inventory', 'is', false).eq('is_active', true).not('stock_quantity', 'is', null)
  const people = () => count('pos_customers').is('deleted_at', null).not('last_visit', 'is', null)
  const visas = () => count('staff_members').eq('status', 'active').not('visa_expiry_date', 'is', null)
  const takings = async () => {
    let rows = opts.sales
    if (rows === undefined) {
      const r = await allRows<Sale>(db.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', iso(-14)).order('id'))
      rows = r.error ? null : r.data
    }
    if (!rows) return null
    const sum = (from: number, to: number) => rows!.reduce((a, r) => { const t = Date.parse(r.created_at); return t >= from && t < to ? a + Number(r.total_amount ?? 0) : a }, 0)
    return { now: sum(now - 7 * DAY, Infinity), before: sum(now - 14 * DAY, now - 7 * DAY) }
  }
  const safe = <T>(p: Promise<T>) => p.catch(() => null)
  const [s, c, r, v, t] = await Promise.all([
    safe(pair('counted', stock(), 'out', stock().lte('stock_quantity', 0))),
    safe(pair('visited', people(), 'lapsed', people().lt('last_visit', iso(-60)))),
    safe(pair('all', count('google_reviews'), 'unanswered', count('google_reviews').not('has_reply', 'is', true))),
    safe(pair('dated', visas(), 'ending', visas().lte('visa_expiry_date', iso(30)))),
    safe(takings()),
  ])
  return healthScore({ stock: s, customers: c, reviews: r, visas: v, takings: t })
}
