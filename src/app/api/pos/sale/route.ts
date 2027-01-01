export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { lateForRegister } from '@/lib/pos/register-sync';
import { allRowsFor } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { checkSoldPrices } from '@/lib/pos/customer-price-server';
import { FOR_EVERYONE, type SoldLine } from '@/lib/pos/customer-price';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture, setSentryContext } from '@/lib/api/with-error-capture'
import { logger } from '@/lib/observability/logger'
import { DAY_SKU, addUp } from '@/lib/pos/sale-lines'
import { codeTender } from '@/lib/pos/tenders'
import { verifyManagerToken } from '@/lib/pos/manager-token'
import { MAX_TIP } from '@/lib/pos/tips'
import { isUuid } from '@/lib/pos/open-bills'
import { createSale, type AppliedDiscountEntry } from '@/lib/pos/create-sale'
import { paysFor, pointReward, rewardItems, rewardValue, POINT_REWARD_TYPE, STAMP_REWARD_TYPE, type BillLine, type RewardRuleRow } from '@/lib/loyalty/point-rewards'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: activeBiz } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', user.id)
    .maybeSingle();
  const activeId = activeBiz?.business_id
    ?? (await supabase.from('businesses').select('id').eq('user_id', user.id)
        .eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()).data?.id;
  const business = activeId ? { id: activeId } : null;
  if (!business) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const body = await req.json();
  const {
    items, customer_id, payment_method,
    subtotal, tax_amount, discount_amount, total_amount,
    cash_tendered, change_given, notes,
    split_cash, split_card, outlet_id, register_id, served_by, pos_user_id,
    age_verified,
    table_id, more_table_ids, order_type, table_label, applied_discounts,
    split_payments, gift_card_code, direct_deposit_ref, session_id,
    customer_name, customer_phone, pickup_time,
    idempotency_key, queued_at,
  } = body;

  // TILL-FIX-1 P3 — the till can now resend a sale minutes or days later. If the owner has switched
  // business since, it must not land in the wrong books. The key names the business it was sold in.
  const soldIn = typeof idempotency_key === 'string' ? /^sale-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-/i.exec(idempotency_key)?.[1] : null
  if (soldIn && soldIn.toLowerCase() !== String(business.id).toLowerCase()) {
    return NextResponse.json({ error: 'This sale belongs to another business. Switch back to it and it will be saved.' }, { status: 409 });
  }
  // Set only by a resend: when the sale was really rung up.
  const queuedAt = typeof queued_at === 'string' && !Number.isNaN(Date.parse(queued_at)) ? new Date(queued_at).toISOString() : null

  setSentryContext({ businessId: business.id, userId: user.id, operation: 'sale_complete', route: 'pos/sale' })
  logger.info('pos/sale start', { route: 'pos/sale', userId: user.id, businessId: business.id })

  if (!items?.length) return NextResponse.json({ error: 'No items' }, { status: 400 });
  // POS-1 — the till used to post a refund here as a sale with minus amounts. The database refuses those,
  // so it was voided without a word while the till said "processed". An old till still open gets told.
  if (Number(total_amount) < 0 || (items as Array<{ quantity?: number }>).some(i => Number(i?.quantity) < 0) || body.original_sale_id) {
    return NextResponse.json({ error: 'This refund was NOT recorded. Reload the till, then refund the sale again.' }, { status: 400 });
  }

  // REDEMPTION-VERIFY-1 — the terminal computes a loyalty-redeem discount (points_cost * point_value)
  // and folds it straight into applied_discounts/discount_amount/total_amount BEFORE the sale is ever
  // submitted here; the ONLY server-side balance check previously lived in a separate, fire-and-forget
  // /api/pos/loyalty/redeem call fired AFTER this sale already committed — its failure never undid the
  // discount already charged. Verify against the customer's REAL current balance here, before the
  // discount is trusted into the sale total — same "never trust the client" principle as the KDS and
  // reels-usage fixes. Caps down only (never up) and only touches loyalty-tagged entries; every other
  // discount/promotion on the sale is untouched. This is API-boundary input validation, not part of
  // the createSale domain service — createSale trusts the amounts it's given are already decided.
  let verifiedAppliedDiscounts: AppliedDiscountEntry[] =
    Array.isArray(applied_discounts) ? (applied_discounts as AppliedDiscountEntry[]).map(d => ({ ...d })) : []
  let verifiedDiscountAmount = Number(discount_amount) || 0
  let verifiedTotalAmount = Number(total_amount) || 0

  const loyaltyEntries = verifiedAppliedDiscounts.filter(d => typeof d.promotion_id === 'string' && d.promotion_id.startsWith('loyalty-redeem-'))
  let loyaltyDiscount = 0
  if (customer_id && loyaltyEntries.length > 0) {
    const [{ data: redeemCustomer }, { data: loyaltyCfg }, { data: rewardRules }] = await Promise.all([
      supabase.from('pos_customers').select('points_balance, stamps_count').eq('id', customer_id).eq('business_id', business.id).maybeSingle(),
      supabase.from('pos_loyalty_config').select('point_value_cents, stamps_to_reward').eq('business_id', business.id).maybeSingle(),
      supabase.from('loyalty_reward_rules').select('id, rule_type, threshold_value, config').eq('business_id', business.id).in('rule_type', [POINT_REWARD_TYPE, STAMP_REWARD_TYPE]).eq('is_active', true),
    ])
    const realPointsBalance = Number(redeemCustomer?.points_balance ?? 0)
    const realStampsCount = Number(redeemCustomer?.stamps_count ?? 0)
    const pointValueCents = Number(loyaltyCfg?.point_value_cents ?? 1)
    const stampsNeeded = Number(loyaltyCfg?.stamps_to_reward ?? 10)
    const maxValidPointsDiscount = Math.round(realPointsBalance * pointValueCents) / 100

    // TILL-FIX-1 P2 — a reward bought with points takes ONE of its item off, never a dollar rate, and
    // only if the balance still covers the rule's own price.
    const rewards = new Map(((rewardRules ?? []) as RewardRuleRow[]).map(r => [r.id, pointReward(r)]))
    let pointsLeft = realPointsBalance
    // POS-1 — what a full stamp card pays for, when the owner has said so.
    const stampRule = ((rewardRules ?? []) as RewardRuleRow[]).find(r => r.rule_type === STAMP_REWARD_TYPE)
    const stampItems = stampRule ? rewardItems(stampRule.config) : null
    // A reward can name a category. Which category an item is in is read here, not taken from the till.
    let billLines = items as BillLine[]
    if (paysFor(stampItems) || Array.from(rewards.values()).some(r => r && r.items.category_ids.length > 0)) {
      const { data: cats, error: catErr } = await allRowsFor(billLines.map(l => l.product_id).filter(Boolean), some => supabase.from('pos_products').select('id, category_id').eq('business_id', business.id)
        .in('id', some).order('id'))
      if (catErr) logger.warn('pos/sale could not read item categories for a reward', { route: 'pos/sale', businessId: business.id, error: catErr.message })
      const byId = new Map(((cats ?? []) as Array<{ id: string; category_id: string | null }>).map(c => [c.id, c.category_id]))
      billLines = billLines.map(l => ({ ...l, category_id: byId.get(l.product_id) ?? null }))
    }

    let shortfall = 0
    verifiedAppliedDiscounts = verifiedAppliedDiscounts.map(d => {
      if (typeof d.promotion_id !== 'string' || !d.promotion_id.startsWith('loyalty-redeem-')) return d
      const claimed = Number(d.amount_off) || 0
      const isStamp = d.promotion_id === 'loyalty-redeem-stamp'
      const ruleId = d.promotion_id.slice('loyalty-redeem-'.length)
      const isPlainPoints = ruleId === 'points'
      let cap: number
      if (isStamp) cap = realStampsCount < stampsNeeded ? 0 : paysFor(stampItems) ? Math.min(claimed, rewardValue(stampItems, billLines)) : claimed
      else if (isPlainPoints) cap = Math.min(claimed, maxValidPointsDiscount)
      else {
        const reward = rewards.get(ruleId)
        cap = reward && reward.cost <= pointsLeft ? Math.min(claimed, rewardValue(reward.items, billLines)) : 0
        if (reward && cap > 0) pointsLeft -= reward.cost
      }
      loyaltyDiscount += cap
      if (cap < claimed - 0.005) {
        logger.warn('pos/sale loyalty redemption exceeded real balance — capped', {
          route: 'pos/sale', businessId: business.id, customer_id, claimed, cap, realPointsBalance, realStampsCount,
        })
        shortfall += claimed - cap
        return { ...d, amount_off: cap }
      }
      return d
    })
    if (shortfall > 0.005) {
      verifiedDiscountAmount = Math.max(0, verifiedDiscountAmount - shortfall)
      verifiedTotalAmount = verifiedTotalAmount + shortfall
    }
  }

  // ── Permission check: discount limit (line-item and total) ────────
  if (pos_user_id) {
    // Compute max line discount and effective total discount from items
    let maxLinePct = 0
    let preDiscountGross = 0
    let actualGross = 0
    for (const it of (items as Array<{ unit_price?: number; quantity?: number; discount_percent?: number; product_sku?: string }>) ?? []) {
      if (it.product_sku === DAY_SKU) continue // not something to discount
      const pct = Number(it.discount_percent) || 0
      const unit = Number(it.unit_price) || 0
      const qty = Number(it.quantity) || 0
      if (pct > maxLinePct) maxLinePct = pct
      preDiscountGross += unit * qty
      actualGross += unit * qty * (1 - pct / 100)
    }
    // A verified reward is the customer's own points, not the cashier's discretion (TILL-FIX-1 P2):
    // a free coffee is 100% off a one-coffee bill and was over every cashier's limit.
    const totalDiscountAmt = preDiscountGross - actualGross + Math.max(0, verifiedDiscountAmount - loyaltyDiscount)
    const effectivePct = preDiscountGross > 0 ? (totalDiscountAmt / preDiscountGross) * 100 : 0
    const triggeringPct = Math.max(maxLinePct, effectivePct)

    if (triggeringPct > 0) {
      const { getPosUser, resolvePermissions, writeAuditLog } = await import('@/lib/pos/check-permission')
      const posUser = await getPosUser(supabase, pos_user_id, business.id)
      if (posUser) {
        const perms = resolvePermissions(posUser)
        const limit = Number(perms.max_discount_pct ?? 10)
        if (triggeringPct > limit + 0.01) {
          return NextResponse.json({
            error: `Discount of ${triggeringPct.toFixed(0)}% exceeds your limit of ${limit}%`,
            requires_override: true,
            flag: 'max_discount_pct',
          }, { status: 403 })
        }
        await writeAuditLog(supabase, {
          business_id: business.id,
          action: 'discount_applied',
          pos_user_id,
          performed_by: user.id,
          amount: totalDiscountAmt,
          metadata: { discount_pct: triggeringPct.toFixed(1), max_allowed: limit, max_line_pct: maxLinePct.toFixed(1) },
        })
      }
    }
  }

  // POS-1 — a bill paid by more than one tender, one of which may be a gift card.
  type Tender = { method: string; amount: number; tip?: number; reference?: string | null; prior?: boolean }
  const code = typeof gift_card_code === 'string' ? gift_card_code.trim() : ''
  // A credit note (SC-…) is typed into the gift-card box and spent the same way.
  const byCode = codeTender(code)
  let tenders: Tender[] = Array.isArray(split_payments)
    ? (split_payments as Tender[]).map(t => ({ method: t?.method === 'gift_card' ? byCode : String(t?.method ?? ''), amount: Number(t?.amount) || 0, tip: Math.max(0, Number(t?.tip) || 0), reference: t?.method === 'gift_card' ? code : typeof t?.reference === 'string' ? t.reference.slice(0, 60) : null, ...(t?.prior === true ? { prior: true } : {}) })).filter(t => t.amount > 0 || (t.tip ?? 0) > 0)
    : []
  if (tenders.length > 0) {
    const allowed = new Set(['cash', 'card', 'eftpos', 'gift_card', 'store_credit', 'booking_deposit'])
    if (tenders.some(t => !allowed.has(t.method))) return NextResponse.json({ error: 'Unknown way of paying on this bill.' }, { status: 400 })
    let paid = addUp(tenders, t => t.amount)
    // The reward check above may have put money back on the bill: the part not on the gift card carries it.
    const more = verifiedTotalAmount - (Number(total_amount) || 0)
    const rest = tenders.find(t => t.method !== byCode && !t.prior)
    if (more > 0.005 && rest) { rest.amount = Math.round((rest.amount + more) * 100) / 100; paid += more }
    if (Math.abs(paid - verifiedTotalAmount) > 0.011) return NextResponse.json({ error: `The payments add up to A$${paid.toFixed(2)}, but the bill is A$${verifiedTotalAmount.toFixed(2)}.` }, { status: 400 })
  } else if (payment_method === 'gift_card') {
    tenders = [{ method: byCode, amount: verifiedTotalAmount, reference: code }]
  }
  const onGiftCard = addUp(tenders, t => t.method === byCode ? t.amount : 0)
  if (onGiftCard > 0 && !code) return NextResponse.json({ error: 'The gift card code is missing.' }, { status: 400 })

  // M107 — a customer's price needs a customer. Anything else that differs is kept and flagged after the sale, never refused.
  if (!queuedAt && !customer_id && (items as SoldLine[]).some(i => i.price_kind && !FOR_EVERYONE.includes(i.price_kind))) return NextResponse.json({ error: 'A customer price was charged, but no customer is on the sale.' }, { status: 400 });

  const result = await createSale(supabase, {
    businessId: business.id,
    userId: user.id,
    items,
    customerId: customer_id,
    paymentMethod: payment_method === 'gift_card' ? byCode : payment_method,
    subtotal,
    taxAmount: tax_amount,
    discountAmount: verifiedDiscountAmount,
    totalAmount: verifiedTotalAmount,
    cashTendered: cash_tendered,
    changeGiven: change_given,
    notes,
    splitCash: split_cash,
    splitCard: split_card,
    outletId: outlet_id,
    registerId: register_id,
    servedBy: served_by,
    posUserId: pos_user_id,
    ageVerified: age_verified,
    tableId: table_id,
    moreTableIds: Array.isArray(more_table_ids) ? more_table_ids.filter(isUuid).slice(0, 30) : [],
    orderType: order_type,
    appliedDiscounts: verifiedAppliedDiscounts,
    idempotencyKey: idempotency_key,
    synced: queuedAt ? { fromOffline: true, queuedAt } : null,
    splitPayments: tenders.length > 0 ? tenders : null,
    giftCard: onGiftCard > 0 ? { code, amount: onGiftCard } : null,
    // Sent by the till and dropped here until now.
    directDepositRef: direct_deposit_ref ?? null,
    tableLabel: typeof table_label === 'string' && table_label.trim() ? table_label.trim().slice(0, 60) : null,
    // A tip on a bill paid one way. On a shared bill each person's own tip is on their payment.
    tipAmount: tenders.length === 0 && ['cash', 'card', 'eftpos'].includes(payment_method) ? Math.min(MAX_TIP, Math.max(0, Number(body.tip_amount) || 0)) : 0,
    sessionHint: session_id ?? null,
    // M103 — who said yes to a sale over the account limit. Not there, or too old, is written down for the owner; the sale is never refused for it.
    accountApprovedBy: payment_method === 'account' && typeof body.account_manager_token === 'string' ? verifyManagerToken(body.account_manager_token) : null,
    openBill: isUuid(body.open_bill?.id) ? { id: body.open_bill.id } : null,
    customerName: typeof customer_name === 'string' ? customer_name.trim().slice(0, 120) || null : null,
    customerPhone: typeof customer_phone === 'string' ? customer_phone.trim().slice(0, 40) || null : null,
    pickupTime: typeof pickup_time === 'string' && !Number.isNaN(Date.parse(pickup_time)) ? new Date(pickup_time).toISOString() : null,
  })

  if (result.error) {
    logger.error('pos/sale failed', { route: 'pos/sale', businessId: business.id, error: result.error })
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  logger.info('pos/sale completed', { route: 'pos/sale', businessId: business.id, saleId: result.sale?.id, total: verifiedTotalAmount })
  if (result.sale?.id) {
    const saleId = String(result.sale.id)
    waitUntil(checkSoldPrices(supabase, { businessId: business.id, userId: user.id, saleId, customerId: customer_id ?? null, items: items as SoldLine[], queuedAt, posUserId: pos_user_id ?? null, outletId: outlet_id ?? null })
      .catch(e => logger.error('pos/sale prices not checked', { route: 'pos/sale', businessId: business.id, saleId, error: (e as Error).message })))
  }
  // The receipt has to mark the taxable items on a mixed bill; only the server knows them.
  // M62 — it was made with no signal and its register is closed. The till shows a person what that does to the count.
  let late: Record<string, unknown> = {}
  if (queuedAt && result.sale?.session_id) {
    try { const l = await lateForRegister(supabase, business.id, String(result.sale.session_id)); if (l) late = { register_closed: l } }
    catch (e) { logger.error('pos/sale late sale not checked against its register', { route: 'pos/sale', businessId: business.id, saleId: result.sale.id, error: (e as Error).message }) }
  }
  return NextResponse.json({ sale: result.sale && (result.taxFreeLines || late.register_closed) ? { ...result.sale, ...(result.taxFreeLines ? { tax_free_lines: result.taxFreeLines } : {}), ...late } : result.sale });
}

export const POST = withErrorCapture('pos/sale', _POST)
