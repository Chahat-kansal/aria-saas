// Per-business cost guards — prevent runaway AI spend
// These are checked BEFORE expensive operations run

import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { formatVenueInstant } from '@/lib/aria/venue-clock'
import { getEffectivePlan, type PlanInputs } from '@/lib/plans/resolve-plan'
import { exactCostCents } from '@/lib/aria/cost'
import { readCapabilitySettings } from '@/lib/aria/capabilities'
import { startOfDayAEST } from '@/lib/date-au'

// Plan-based daily limits (in USD cents).
//
// BROKEN-WRITES-1 (B6) — this file read `businesses.subscription_tier`, a column that does not exist, so
// the read errored, the error was dropped and EVERY business got the starter limits. It now resolves the
// plan the way the rest of the app does (businesses.plan via getEffectivePlan). There was also no `pro`
// row: Pro would still have fallen through to starter. Pro takes the GROWTH row — no number is invented
// and none is raised. $5/day is also the hard ceiling every plan already sits under (aria-cost-guard.ts).
// Whether Pro should get a daily limit of its own is a founder decision: docs/aria/RUN-BROKEN-WRITES-1.md.
const DAILY_LIMITS: Record<string, { total: number; images: number; web_search: number; chats: number }> = {
  starter:    { total: 200,  images: 10,  web_search: 30,  chats: 100 },   // $2.00/day = ~$60/mo cap
  growth:     { total: 500,  images: 30,  web_search: 100, chats: 300 },   // $5.00/day = ~$150/mo cap
  pro:        { total: 500,  images: 30,  web_search: 100, chats: 300 },   // same as growth — see above
  scale:      { total: 1500, images: 100, web_search: 300, chats: 1000 },  // $15/day
  enterprise: { total: 5000, images: 500, web_search: 1000, chats: 5000 }, // $50/day
}

export type CostKind = 'chat' | 'image' | 'web_search' | 'sms'

export interface SpendCheck {
  allowed: boolean
  reason?: string
  current_spend_cents?: number
  daily_limit_cents?: number
  /** FEAT-186 — stopped by the limit the owner set, not by the plan. */
  owner_limit?: boolean
}

/**
 * FEAT-186 (P5) — what AI has cost since the venue's own midnight, in US cents, priced from tokens. The day's
 * running total in aria_daily_spend adds whole cents, and a question on Haiku 5.5 costs about half of one, so it
 * would sit near zero all day. A call whose model has no known price counts at whatever was recorded for it.
 */
export async function spentSinceMidnight(businessId: string): Promise<number> {
  const since = startOfDayAEST(undefined, await resolveBusinessTimezone(businessId)).toISOString()
  let cents = 0
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await supabaseAdmin.from('aria_ai_calls')
      .select('model_id, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd_cents')
      .eq('business_id', businessId).gte('created_at', since).order('created_at', { ascending: true }).range(from, from + 999)
    if (error) throw new Error('aria_ai_calls read failed: ' + error.message)
    for (const c of data ?? []) {
      cents += Math.max(Number(c.cost_usd_cents) || 0, exactCostCents(String(c.model_id ?? ''), Number(c.input_tokens) || 0, Number(c.output_tokens) || 0, Number(c.cache_read_tokens) || 0, Number(c.cache_write_tokens) || 0))
    }
    if ((data ?? []).length < 1000) break
  }
  return cents
}

/** The owner's own limit. No limit set → no extra reads. A failed count is logged and does not stop the owner. */
async function ownerLimit(businessId: string): Promise<SpendCheck | null> {
  try {
    const { daily_cap_cents: cap } = await readCapabilitySettings(businessId)
    if (cap === null) return null
    const spent = await spentSinceMidnight(businessId)
    if (spent < cap) return null
    return { allowed: false, owner_limit: true, current_spend_cents: Math.round(spent), daily_limit_cents: cap,
      reason: `You set a limit of US$${(cap / 100).toFixed(2)} a day for Aria’s AI, and today has reached it. It starts again at midnight. You can change it in Settings › AI usage.` }
  } catch (e) {
    console.error('[cost-guard] owner limit could not be checked:', (e as Error).message)
    return null
  }
}

/** The plan whose limits apply right now. A failed read is logged and gets the lowest limits, never the highest. */
async function planFor(businessId: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('businesses')
    .select('plan, plan_override_by, subscription_status, trial_ends_at, stripe_subscription_id')
    .eq('id', businessId)
    .maybeSingle()
  if (error) console.error('[cost-guard] plan read failed, using starter limits:', error.message)
  return getEffectivePlan(data as PlanInputs | null)
}

export async function checkSpendAllowed(
  businessId: string,
  kind: CostKind,
  estimatedCostCents: number,
): Promise<SpendCheck> {
  // SPEED-1 — the plan and today's spend are independent reads, so they go together: this gate is
  // one round trip instead of two, before every Ask turn. The verdict below is unchanged.
  const today = new Date().toISOString().slice(0, 10)
  const [tier, { data: spend }, own] = await Promise.all([
    planFor(businessId),
    supabaseAdmin
      .from('aria_daily_spend')
      .select('total_cost_cents, image_count, web_search_count, chat_count')
      .eq('business_id', businessId)
      .eq('day', today)
      .maybeSingle(),
    ownerLimit(businessId),
  ])
  if (own) return own
  const limits = DAILY_LIMITS[tier] ?? DAILY_LIMITS.starter

  const currentTotal = spend?.total_cost_cents ?? 0
  const currentImages = spend?.image_count ?? 0
  const currentWebSearch = spend?.web_search_count ?? 0
  const currentChats = spend?.chat_count ?? 0

  // Check total cost
  if (currentTotal + estimatedCostCents > limits.total) {
    // FIX-SWEEP-A P11 — the spend day is keyed by the UTC date (`today` above), so the limit resets
    // at UTC midnight — 11 am AEDT / 10 am AEST in Melbourne — not "midnight AEST" as this said.
    // The reset instant is now told in the venue's own clock and zone label.
    const nextUtcMidnight = new Date(today + 'T00:00:00Z').getTime() + 86_400_000
    const resetAt = formatVenueInstant(new Date(nextUtcMidnight).toISOString(), await resolveBusinessTimezone(businessId))
    return {
      allowed: false,
      reason: `Daily AI spend limit reached ($${(limits.total / 100).toFixed(2)}/day on ${tier} plan). Resets ${resetAt ?? 'at midnight UTC'}.`,
      current_spend_cents: currentTotal,
      daily_limit_cents: limits.total,
    }
  }

  // Per-tool limits
  if (kind === 'image' && currentImages >= limits.images) {
    return { allowed: false, reason: `Daily image generation limit reached (${limits.images}/day on ${tier} plan).` }
  }
  if (kind === 'web_search' && currentWebSearch >= limits.web_search) {
    return { allowed: false, reason: `Daily web search limit reached (${limits.web_search}/day on ${tier} plan).` }
  }
  if (kind === 'chat' && currentChats >= limits.chats) {
    return { allowed: false, reason: `Daily chat message limit reached (${limits.chats}/day on ${tier} plan).` }
  }

  return { allowed: true, current_spend_cents: currentTotal, daily_limit_cents: limits.total }
}

export async function trackSpend(
  businessId: string,
  costCents: number,
  kind: CostKind,
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.rpc('track_aria_spend', {
      p_business_id: businessId,
      p_cost_cents: costCents,
      p_kind: kind,
    })
    if (error) console.error('[cost-guard] tracking failed', error.message)
  } catch (e) {
    console.error('[cost-guard] tracking failed', e)
  }
}

export async function getDailySpend(businessId: string): Promise<{
  spent_cents: number
  limit_cents: number
  chats: number
  images: number
  web_searches: number
  tier: string
}> {
  const tier = await planFor(businessId)
  const limits = DAILY_LIMITS[tier] ?? DAILY_LIMITS.starter

  const today = new Date().toISOString().slice(0, 10)
  const { data: spend } = await supabaseAdmin
    .from('aria_daily_spend')
    .select('total_cost_cents, chat_count, image_count, web_search_count')
    .eq('business_id', businessId)
    .eq('day', today)
    .maybeSingle()

  return {
    spent_cents: spend?.total_cost_cents ?? 0,
    limit_cents: limits.total,
    chats: spend?.chat_count ?? 0,
    images: spend?.image_count ?? 0,
    web_searches: spend?.web_search_count ?? 0,
    tier,
  }
}
