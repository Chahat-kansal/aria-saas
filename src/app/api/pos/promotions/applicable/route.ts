export const dynamic = 'force-dynamic'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { MEMBER_PROMO } from '@/lib/pos/customer-price-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { calculateApplicableDiscounts, type CartItem, type Customer } from '@/lib/pos/discount-engine'
import { readWeatherSignal } from '@/lib/promotions/weather-signal'
import { businessToday, toAESTStart } from '@/lib/date-au'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — the cart (engine rows, read by the discount engine) and an optional customer.
const ApplicableBody = z.object({
  cart: z.array(z.unknown()).nullish(),
  customer_id: zId.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ auto: [], manual: [], coupons: [] })

  const parsed = await validateBody(req, ApplicableBody)
  if ('error' in parsed) return parsed.error
  const { cart, customer_id } = parsed.data
  if (!cart?.length) return NextResponse.json({ auto: [], manual: [], coupons: [] })

  const { data: allPromos, error: promoErr } = await supabase
    .from('pos_promotions')
    .select('id, name, promotion_type, applies_to, category_id, product_id, product_ids, bundle_price, discount_percent, discount_amount, active_days, active_hour_start, active_hour_end, starts_at, ends_at, requires_code, stacks_with_others, stack_priority, active, min_spend, buy_quantity, get_quantity, customer_group_id, min_customer_lifetime_spend, min_customer_visits, max_total_uses, current_uses, max_uses_per_customer, max_uses_per_day, exclude_discounted, trigger_type, trigger_config')
    .eq('business_id', bid)
    .eq('active', true)

  // POS-1 — "could not read" is not "there are none": the till would take the customer's promotion off.
  if (promoErr) return NextResponse.json({ error: promoErr.message }, { status: 500 })

  // M108-2 — the member price is charged on the line (customer-price.ts). As a promotion too it would come off twice.
  const promotions = (allPromos ?? []).filter(p => !(p.name === MEMBER_PROMO && p.customer_group_id))

  const { data: shop, error: shopErr } = await supabase.from('businesses').select('timezone').eq('id', bid).maybeSingle()
  if (shopErr) console.error('[promotions] venue timezone unread, Melbourne used:', shopErr.message)
  const timezone = shop?.timezone as string | null | undefined

  let customer: Customer | null = null
  if (customer_id) {
    const { data } = await supabase.from('pos_customers')
      .select('id, customer_group_id, total_spent, visit_count')
      .eq('id', customer_id).eq('business_id', bid).maybeSingle()
    if (data) customer = { id: data.id, customer_group_id: data.customer_group_id, total_spent: Number(data.total_spent) || 0, visit_count: Number(data.visit_count) || 0 }
  }

  const usage: { customer_redemptions: Record<string, number>; daily_redemptions: Record<string, number> } = {
    customer_redemptions: {},
    daily_redemptions: {},
  }
  const promoIds = (promotions ?? []).map(p => p.id)
  if (promoIds.length > 0) {
    // The venue's day, not the server's: "3 a day" used to start again at 10am.
    const todayStart = new Date(toAESTStart(businessToday(timezone), timezone))
    if (customer_id) {
      const { data: custRows } = await supabase.from('pos_promotion_redemptions')
        .select('promotion_id').eq('business_id', bid).eq('customer_id', customer_id).in('promotion_id', promoIds)
      for (const r of custRows ?? []) {
        usage.customer_redemptions[r.promotion_id] = (usage.customer_redemptions[r.promotion_id] ?? 0) + 1
      }
    }
    const { data: dayRows } = await supabase.from('pos_promotion_redemptions')
      .select('promotion_id').eq('business_id', bid).gte('created_at', todayStart.toISOString()).in('promotion_id', promoIds)
    for (const r of dayRows ?? []) {
      usage.daily_redemptions[r.promotion_id] = (usage.daily_redemptions[r.promotion_id] ?? 0) + 1
    }
  }

  // S-PROMO-RULE-1 — CACHED read only, never a fetch in the cart path. Null (missing/expired) means
  // any weather-triggered promotion fails closed inside the engine.
  const weather = (promotions ?? []).some(p => p.trigger_type)
    ? await readWeatherSignal(bid, businessToday(timezone))
    : null

  const result = calculateApplicableDiscounts(cart as CartItem[], (promotions ?? []) as Parameters<typeof calculateApplicableDiscounts>[1], { now: new Date(), timezone, customer, usage, weather })
  return NextResponse.json(result)
}

export const POST = withErrorCapture('pos/promotions/applicable', _POST)