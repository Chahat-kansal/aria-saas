import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * STOCK-PROOF — product_performance_scores holds two different readings: the nightly one over all sales (computeVelocity, which always writes an
 * ABC class) and the menu agent's four-hour one (period_hours 4, no class). From 9 Dec 2026 the agent's came last, so every "latest snapshot" read
 * found it: all 74 products at Sip looked dead and every counted product's reorder level became 0. Anything about how fast things sell asks here.
 * Throws when it cannot be read: "could not look" is not "nothing sells".
 */
export async function latestDailyScoredAt(sb: SupabaseClient, businessId: string): Promise<string | null> {
  const { data, error } = await sb.from('product_performance_scores').select('scored_at').eq('business_id', businessId)
    .not('abc_tier', 'is', null).order('scored_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error('how fast things sell could not be read: ' + error.message)
  return (data?.scored_at as string | undefined) ?? null
}
