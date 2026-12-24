export const dynamic = 'force-dynamic'
import { must, noted } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { takeReward } from '@/lib/loyalty/take-reward'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const { customer_id, sale_id, type, points_delta, stamps_delta, reward_redeemed, rule_id } = await req.json() as {
    customer_id: string; sale_id?: string; type: string;
    points_delta?: number; stamps_delta?: number; reward_redeemed?: string | null; rule_id?: string | null
  }

  if (!customer_id || !type) return NextResponse.json({ error: 'customer_id and type required' }, { status: 400 })

  // Fetch customer + loyalty config
  const [{ data: customer }, { data: config }] = await Promise.all([
    supabase.from('pos_customers').select('id, points_balance, stamps_count').eq('id', customer_id).eq('business_id', bid).maybeSingle(),
    supabase.from('pos_loyalty_config').select('program_type, point_value_cents, stamp_reward_text, stamps_to_reward').eq('business_id', bid).maybeSingle(),
  ])

  if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })

  // TILL-FIX-1 P2 — taking a reward: the rule's own price, once per sale, never below zero, one ledger row.
  if (type === 'redeem' && (rule_id || (points_delta ?? 0) < 0 || (stamps_delta ?? 0) < 0)) {
    if (sale_id) {
      const { data: sale, error: saleErr } = await supabase.from('pos_sales').select('id').eq('id', sale_id).eq('business_id', bid).maybeSingle()
      if (saleErr) return NextResponse.json({ error: saleErr.message }, { status: 500 })
      if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })
    }
    const taken = await takeReward({
      businessId: bid, customerId: customer_id, saleId: sale_id ?? null, ruleId: rule_id ?? null,
      points: Math.max(0, -(points_delta ?? 0)), stamps: (stamps_delta ?? 0) < 0 ? Number(config?.stamps_to_reward ?? 10) : 0, label: reward_redeemed ?? null,
    })
    if (!taken.ok) return NextResponse.json({ error: taken.error }, { status: taken.status })
    // A reward tied to an item is worth that item, not a dollar rate, so only plain points convert here.
    const discountCents = rule_id ? 0 : taken.pointsTaken * Number(config?.point_value_cents ?? 1)
    return NextResponse.json({
      ok: true, already: taken.already, new_points_balance: taken.points, new_stamps_count: taken.stamps,
      discount_cents: discountCents, discount_dollars: discountCents / 100, stamp_reward_earned: null,
    })
  }
  if (type === 'redeem') return NextResponse.json({ error: 'This reward has no price in points or stamps.' }, { status: 400 })

  const pointsDelta = points_delta ?? 0
  const stampsDelta = stamps_delta ?? 0

  const newPoints = Math.max(0, (customer.points_balance ?? 0) + pointsDelta)
  const newStamps = Math.max(0, (customer.stamps_count ?? 0) + stampsDelta)

  // Update customer balances
  must(await supabase.from('pos_customers').update({
    points_balance: newPoints,
    stamps_count: newStamps,
    loyalty_points: newPoints, // keep legacy column in sync
    updated_at: new Date().toISOString(),
  }).eq('id', customer_id).eq('business_id', bid), 'pos_customers update')

  // Write transaction record
  noted(await supabase.from('pos_loyalty_transactions').insert({
    business_id: bid,
    customer_id,
    sale_id: sale_id ?? null,
    type,
    points_delta: pointsDelta,
    stamps_delta: stampsDelta,
    reward_redeemed: reward_redeemed ?? null,
    created_at: new Date().toISOString(),
  }), 'pos_loyalty_transactions insert')

  return NextResponse.json({
    ok: true,
    new_points_balance: newPoints,
    new_stamps_count: newStamps,
    discount_cents: 0,
    discount_dollars: 0,
    stamp_reward_earned: stampsDelta > 0 && newStamps >= (config?.stamps_to_reward ?? 10)
      ? (config?.stamp_reward_text ?? 'Free coffee')
      : null,
  })
}

export const POST = withBusinessContext('pos/loyalty/redeem', _POST)