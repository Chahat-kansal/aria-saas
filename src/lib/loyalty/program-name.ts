import type { SupabaseClient } from '@supabase/supabase-js'
import { rewardsName, shopName } from '@/lib/brand/brand'

/**
 * MS-BRAND (M87-2) — what this shop calls its loyalty programme. An owner can type the name in two places (the loyalty
 * page and the till's settings) and no page a customer reads looked at either. One answer now: the loyalty page's name,
 * else the till's, else the shop's own name and "Rewards". Never ours. Null when the shop could not be read.
 */
export async function readProgram(db: SupabaseClient, businessId: string): Promise<{ shop: string; program: string } | null> {
  const [biz, till] = await Promise.all([
    db.from('businesses').select('name, loyalty_program_name').eq('id', businessId).eq('is_active', true).maybeSingle(),
    db.from('pos_settings').select('loyalty_program_name').eq('business_id', businessId).maybeSingle(),
  ])
  if (biz.error) { console.error('[program-name] shop unread:', biz.error.message); return null }
  if (till.error) console.error('[program-name] till settings unread:', till.error.message)
  if (!biz.data) return null
  return { shop: shopName(biz.data.name as string | null), program: rewardsName(biz.data, till.data?.loyalty_program_name as string | null) }
}
