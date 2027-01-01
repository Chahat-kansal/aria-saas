export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { heldMembers } from '@/lib/loyalty/hold'
import { paysFor, pointRewards, rewardItems, POINT_REWARD_TYPE, STAMP_REWARD_TYPE, type RewardRuleRow } from '@/lib/loyalty/point-rewards'
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data?.id ?? null
}

// GET /api/pos/loyalty/config
// Returns { config: LoyaltyConfig | null } — shape the POS terminal reads.
// Previously read from businesses.loyalty_* cols (legacy); now reads pos_loyalty_config.
async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ config: null })

  // TILL-FIX-1 P2 — the point rewards travel with the config, so the till can offer them to a customer
  // attached any way (search, scan, check-in) without another request.
  const [{ data }, { data: rules, error: rulesErr }] = await Promise.all([
    supabaseAdmin
      .from('pos_loyalty_config')
      .select('program_type, points_per_dollar, point_value_cents, stamps_to_reward, stamp_reward_text')
      .eq('business_id', bid)
      .maybeSingle(),
    supabaseAdmin
      .from('loyalty_reward_rules')
      .select('id, rule_type, threshold_value, config')
      .eq('business_id', bid).in('rule_type', [POINT_REWARD_TYPE, STAMP_REWARD_TYPE]).eq('is_active', true),
  ])
  if (rulesErr) console.error('[pos/loyalty/config] rewards could not be read:', rulesErr.message)

  if (!data) return NextResponse.json({ config: null })

  // Members whose points are on hold (lib/loyalty/hold.ts), so a till does not offer what cannot be spent. Unread, the till is told nothing.
  const held = await heldMembers(bid).catch(e => { console.error('[pos/loyalty/config] holds could not be read:', e instanceof Error ? e.message : e); return [] as string[] })

  const stampRule = ((rules ?? []) as RewardRuleRow[]).find(r => r.rule_type === STAMP_REWARD_TYPE)
  const stampItems = stampRule ? rewardItems(stampRule.config) : null

  return NextResponse.json({
    config: {
      program_type:    (data as { program_type?: string | null }).program_type    ?? 'points',
      points_per_dollar: Number((data as { points_per_dollar?: number | null }).points_per_dollar    ?? 1),
      point_value_cents: Number((data as { point_value_cents?: number | null }).point_value_cents    ?? 1),
      stamps_to_reward:  Number((data as { stamps_to_reward?: number | null }).stamps_to_reward      ?? 10),
      stamp_reward_text: (data as { stamp_reward_text?: string | null }).stamp_reward_text ?? 'Free item',
      // What a full stamp card pays for; null = the owner has not said, and nothing comes off by itself.
      stamp_items: paysFor(stampItems) ? stampItems : null,
      rewards: pointRewards((rules ?? []) as RewardRuleRow[]),
      held,
    },
  })
}

export const GET = withErrorCapture('pos/loyalty/config', _GET)