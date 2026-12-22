export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { progressLine, rewardProgress, type RedemptionRule } from '@/lib/loyalty/closest-reward'

// STEAL-1 P4 — read-only, called by the customer display window and the on-screen receipt after the
// fact. The till never calls it and never waits for it. `line: null` means "show nothing".
const Query = z.object({ customer_id: z.string().uuid(), sale_id: z.string().uuid().optional() })

/** earnOnSale writes the ledger row, then moves the balance. Younger than this, the balance may lag. */
const SETTLE_MS = 1_500

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return NextResponse.json({ error: 'customer_id required' }, { status: 400 })
  if (q.data.sale_id) {
    const { data, error } = await supabaseAdmin.from('pos_loyalty_transactions').select('created_at')
      .eq('business_id', businessId).eq('customer_id', q.data.customer_id).eq('sale_id', q.data.sale_id).eq('type', 'earn').limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data || Date.now() - new Date(data.created_at as string).getTime() < SETTLE_MS) return NextResponse.json({ line: null, ready: false })
  }
  const [customer, config, rules] = await Promise.all([
    supabaseAdmin.from('pos_customers').select('points_balance, stamps_count').eq('id', q.data.customer_id).eq('business_id', businessId).is('deleted_at', null).maybeSingle(),
    supabaseAdmin.from('pos_loyalty_config').select('program_enabled, program_type, stamps_to_reward, stamp_reward_text').eq('business_id', businessId).maybeSingle(),
    supabaseAdmin.from('loyalty_reward_rules').select('rule_type, threshold_value, config').eq('business_id', businessId).eq('rule_type', 'redemption').eq('is_active', true),
  ])
  for (const r of [customer, config, rules]) if (r.error) throw new Error(r.error.message)
  // No config row = this venue never set loyalty up: there is nothing to be near.
  const p = customer.data && config.data ? rewardProgress({
    programEnabled: config.data.program_enabled as boolean | null, programType: config.data.program_type as string | null,
    points: customer.data.points_balance as number | null, stamps: customer.data.stamps_count as number | null,
    stampsToReward: config.data.stamps_to_reward as number | null, stampRewardText: config.data.stamp_reward_text as string | null,
    rules: (rules.data ?? []) as RedemptionRule[],
  }) : null
  return NextResponse.json({ line: p ? progressLine(p) || null : null, ready: true })
}

export const GET = withBusinessContext('loyalty/closest-reward', _GET)
