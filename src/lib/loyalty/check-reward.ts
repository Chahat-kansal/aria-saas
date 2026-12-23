import type { SupabaseClient } from '@supabase/supabase-js'
import { paysFor, rewardItems, STAMP_REWARD_TYPE } from '@/lib/loyalty/point-rewards'

export type CheckedReward = { ok: true; cost: number | null; config: Record<string, unknown> } | { ok: false; status: number; error: string }

/**
 * POS-1 — a reward the till can really give: it has a name, a price, and at least one item or category of
 * THIS business. `product_id` is kept as the first item, because the customer's pages and older code read it.
 */
export async function checkReward(db: SupabaseClient, businessId: string, type: string, threshold: unknown, config: unknown): Promise<CheckedReward> {
  const no = (status: number, error: string): CheckedReward => ({ ok: false, status, error })
  const c = (config && typeof config === 'object' ? config : {}) as Record<string, unknown>
  const stamp = type === STAMP_REWARD_TYPE
  const name = typeof c.name === 'string' ? c.name.trim().slice(0, 80) : ''
  if (!stamp && !name) return no(400, 'Give the reward a name.')
  const cost = Math.ceil(Number(threshold))
  if (!stamp && !(cost >= 1 && cost <= 1_000_000)) return no(400, 'Say how many points it costs, 1 or more.')
  // `product_ids` from the screen is the whole choice. The old single `product_id` counts only when there is none.
  const picked = rewardItems(Array.isArray(c.product_ids) || Array.isArray(c.category_ids) ? { ...c, product_id: null } : c)
  if (!paysFor(picked)) return no(400, 'Pick at least one item or category it pays for.')
  for (const [table, ids, what] of [['pos_products', picked.product_ids, 'item'], ['pos_categories', picked.category_ids, 'category']] as const) {
    if (!ids.length) continue
    const { data, error } = await db.from(table).select('id').eq('business_id', businessId).in('id', ids)
    if (error) return no(500, error.message)
    if ((data ?? []).length !== ids.length) return no(400, `One ${what} you picked is no longer there. Pick again.`)
  }
  return { ok: true, cost: stamp ? null : cost, config: { ...c, ...(name ? { name } : {}), product_id: picked.product_ids[0] ?? null, product_ids: picked.product_ids, category_ids: picked.category_ids } }
}
