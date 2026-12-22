import { createClient } from '@supabase/supabase-js'
import { createDecision } from '@/lib/decisions/createDecision'

const getSupabase = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
)

export type AriaCategory =
  | 'sales' | 'inventory' | 'orders' | 'receipts' | 'customers'
  | 'pricing' | 'staff' | 'compliance' | 'cashflow' | 'expiry' | 'promotions'

export interface AriaObservation {
  business_id: string
  category: AriaCategory
  event_type: string
  data: Record<string, unknown>
  triggered_by?: string
}

export async function isTracking(business_id: string, category: AriaCategory): Promise<boolean> {
  try {
    const supabase = getSupabase()
    const { data } = await supabase
      .from('aria_tracking_preferences')
      .select('is_tracking')
      .eq('business_id', business_id)
      .eq('category', category)
      .maybeSingle()
    return data?.is_tracking !== false
  } catch (e) { console.error('[aria/brain] isTracking failed:', e); return true }
}

export async function logActivity(
  business_id: string,
  action_type: string,
  description: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  try {
    const supabase = getSupabase()
    await supabase.from('activity_log').insert({
      business_id,
      action_type,
      description,
      metadata,
      created_at: new Date().toISOString(),
    })
  } catch (e) { console.error('[aria/brain] logActivity failed:', e) }
}

/**
 * OBSERVE-ONCE-1 (23 Dec 2026) — one waiting decision per product, not one per check.
 *
 * Measured in production: ~1,150 pending inventory decisions for one cafe, the same five drinks repeated
 * nightly since June ("Turmeric Latte Stock Depleted" x63), each one a paid model call and a push. The
 * model words the title differently every time, so titles cannot dedupe them; the product id can.
 *
 * True when this product already has an observation in this category that is still waiting, or one the
 * owner dealt with in the last 7 days. Observations without a product id are never held back. If the
 * check itself cannot be read, the observation is skipped: a repeat alert is worse than a late one, and
 * the next check tries again.
 */
export async function alreadyObserved(obs: Pick<AriaObservation, 'business_id' | 'category' | 'data'>): Promise<boolean> {
  // A product, or a compliance item: aria-brain re-reports an overdue one nightly in the same way.
  const key = obs.data?.product_id ? 'product_id' : 'item_id'
  const subjectId = obs.data?.[key]
  if (typeof subjectId !== 'string' || !subjectId) return false
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const { data, error } = await getSupabase()
    .from('aria_autopilot_actions')
    .select('id')
    .eq('business_id', obs.business_id)
    .eq('category', obs.category)
    .eq('action_data->>' + key, subjectId)
    .or(`status.eq.pending,created_at.gte.${since}`)
    .limit(1)
  if (error) { console.error('[aria/brain] alreadyObserved read failed:', error.message); return true }
  return (data ?? []).length > 0
}

export async function ariaObserve(obs: AriaObservation): Promise<void> {
  try {
    const tracking = await isTracking(obs.business_id, obs.category)
    if (!tracking) return

    // Checked BEFORE the model call: a repeat costs neither an AI call nor a push.
    if (await alreadyObserved(obs)) return

    const { ariaInsight } = await import('@/lib/ai-router')
    const text = await ariaInsight({
      event_type: obs.event_type,
      category: obs.category,
      data: obs.data,
      triggered_by: obs.triggered_by,
      businessId: obs.business_id,
    })

    const { parseLLMJsonOr } = await import('@/lib/ai-json')
    const insight = parseLLMJsonOr<{ title?: string; description?: string; priority?: string; estimated_impact?: string; suggested_action?: string }>(
      text,
      {},
      'aria-brain/ariaObserve'
    )

    if (!insight.title || !insight.description) return

    const supabase = getSupabase()
    const rawPriority = String(insight.priority ?? '')
    const mappedPriority: 'urgent' | 'important' | 'routine' =
      rawPriority === 'urgent' || rawPriority === 'critical' || rawPriority === 'high' ? 'urgent'
      : rawPriority === 'medium' || rawPriority === 'important' ? 'important'
      : 'routine'
    // SPINE-1 — identical row, now also emitting the 'proposed' moat event + real-time push.
    await createDecision({
      business_id: obs.business_id,
      domain: 'growth',
      kind: 'brain_observation',
      category: obs.category,
      priority: mappedPriority,
      title: insight.title,
      subtitle: insight.description,
      payload: { ...obs.data, suggested_action: insight.suggested_action ?? null },
      estimated_impact: insight.estimated_impact ?? null,
    })
  } catch (e) { console.error('[aria/brain] ariaObserve failed (non-fatal):', e) }
}