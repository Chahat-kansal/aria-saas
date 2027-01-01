export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { outToday } from '@/lib/cx/app-settings'
import { optionCents } from '@/lib/pos/option-price'
import { allRowsFor } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { runLater } from '@/lib/db/run-later'
import { createClient } from '@/lib/supabase-fresh'
import { businessToday } from '@/lib/date-au'
import { isAlcohol, outsideHours, readAlcoholHours } from '@/lib/licence/alcohol'
import { is18, lines18 } from '@/lib/licence/age'
import { recordRefusal } from '@/lib/licence/age-store'

import { shopAccount, stripe } from '@/lib/payments/shop-stripe'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { isUnnamed } from '@/lib/loyalty/unnamed'
import { linkOrCreateMembership } from '@/lib/loyalty/membership'
import { normalisePhone } from '@/lib/clicksend'
import { getCxSession } from '@/lib/cx/get-cx-session'
import { createSale, type CreateSaleItem } from '@/lib/pos/create-sale'
import { encryptCustomerPII } from '@/lib/aria/customer-pii'
import { onlineSaleInitialStatus } from '@/lib/pos/online-sale-status'
import { verifyOrder, type OrderModifier, type OrderProduct, type OrderSettings } from '@/lib/ordering/verify-order'
import { priceOverrides, resolveActiveMenu, type SchedulableMenu } from '@/lib/ordering/menu-config'

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  )
}

type ItemInput = {
  product_id: string
  product_name: string
  quantity: number
  unit_price?: number         // ignored — server re-fetches from pos_products
  modifiers?: { id: string; name: string; price_cents?: number }[]
  config?: { mode: string; layers: string[]; added: unknown[]; removed: unknown[] }
  note?: string
}

export async function POST(req: Request, { params }: { params: { business_id: string } }) {
  const idOrSlug = params.business_id
  const sb = adminClient()
  const business_id = await resolveBusinessId(sb, idOrSlug)

  if (!business_id) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // Session gate — cx_session cookie required; guest checkout disabled.
  const session = await getCxSession(req, business_id)
  if (!session) return NextResponse.json({ error: 'Sign in to place an order' }, { status: 401 })

  const body = await req.json().catch(() => null) as {
    customer_name?: string          // used only when the member has no name on file (was ignored → "Member")
    customer_phone?: string         // dead param — phone from session
    customer_email?: string         // dead param — email from session
    items: ItemInput[]
    notes?: string
    special_instructions?: string
    payment_method?: string
    pickup_time?: string
    fulfillment_type?: string
    delivery_address?: string
    menu_key?: string               // which /menu/<slug>/<key> page the prices were read on
    source?: string
    /** M222 — asked for only when the order has 18+ goods. Compared with today below and never kept, logged or passed on. */
    date_of_birth?: string
  } | null

  if (!body || !Array.isArray(body.items) || !body.items.length)
    return NextResponse.json({ error: 'items required' }, { status: 400 })

  const { data: biz } = await sb.from('businesses').select('id, timezone, enterprise_policies').eq('id', business_id).eq('is_active', true).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // MS-MONEY (M93d) — the card payment goes to the shop's own Stripe account or it is not offered: never to Aria's. Nothing is written yet.
  const isCardPayment = (body.payment_method ?? '').startsWith('pay_online')
  let payTo: string | null = null
  if (isCardPayment) {
    const r = await shopAccount(business_id).catch((e: Error) => { console.error('[place-order] card payment not checked:', e.message); return null })
    if (!r?.ok) return NextResponse.json({ error: r ? 'This shop does not take card payments online. Please choose to pay at the shop.' : 'We could not start a card payment just now. Nothing was placed. Please try again, or pay at the shop.', card_off: true }, { status: r ? 409 : 503 })
    payTo = r.account
  }

  // ── Derive identity from session (not body) ──
  const { data: sessionCust } = await sb
    .from('pos_customers')
    .select('id, name, phone')
    .eq('business_id', business_id)
    .eq('loyalty_identity_id', session.identity_id)
    .is('deleted_at', null)
    .maybeSingle()

  const sessionCustTyped = sessionCust as { id: string; name: string | null; phone: string | null } | null
  const customerPhone = session.phone ?? sessionCustTyped?.phone ?? null
  const customerName = (isUnnamed(sessionCustTyped?.name) ? '' : sessionCustTyped!.name!.trim()) || String(body.customer_name ?? '').trim().slice(0, 80) || session.email?.split('@')[0] || 'Member'

  // ── Server-side price verification ──
  // client-supplied unit_price is NEVER used for financial computation.
  const productIds = [...new Set(body.items.map(i => i.product_id).filter(Boolean))]
  const modifierIds = [...new Set(
    body.items.flatMap(i => (i.modifiers ?? []).map(m => m.id)).filter(Boolean)
  )]

  const [prodRes, modRes, settingsRes, menusRes, outletRes] = await Promise.all([
    allRowsFor(productIds, some => sb.from('pos_products')
      .select('id, name, price, is_active, deleted_at, track_stock, track_inventory, stock_quantity, status, category, alcohol_percentage, is_age_restricted, age_restricted, pos_categories(name)')
      .eq('business_id', business_id)
      .in('id', some).order('id')),
    modifierIds.length > 0
      ? sb.from('pos_modifiers')
          .select('id, name, price_cents, price_adjustment')
          .eq('business_id', business_id)
          .eq('is_active', true)
          .in('id', modifierIds)
      : Promise.resolve({ data: [] as Array<OrderModifier & { price_adjustment?: number | null }>, error: null }),
    sb.from('pos_online_settings')
      .select('enabled, accept_orders, pickup_enabled, delivery_enabled, delivery_fee, min_order_amount, prep_time_minutes')
      .eq('business_id', business_id).maybeSingle(),
    // ONE-MENU — the customer app shows the menu's prices, as the QR menu always did. The kiosk shows the product's own.
    body.source === 'web' || body.source === 'online'
      ? sb.from('menu_configs').select('menu_key, is_default, active_from, active_to, days_of_week, item_overrides').eq('business_id', business_id)
          .order('is_default', { ascending: false }).order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as SchedulableMenu[], error: null }),
    sb.from('pos_outlets').select('id').eq('business_id', business_id).eq('is_active', true)
      .order('is_default', { ascending: false }).order('created_at', { ascending: true }).limit(1).maybeSingle(),
  ])

  const lookupErr = prodRes.error ?? modRes.error ?? settingsRes.error ?? menusRes.error
  if (lookupErr) {
    console.error('[place-order] lookup failed:', lookupErr.message)
    return NextResponse.json({ error: 'We could not check your order just now. Nothing was placed. Please try again.' }, { status: 500 })
  }

  const out = await outToday(business_id, (biz as { timezone?: string | null }).timezone)
  const menus = (menusRes.data ?? []) as SchedulableMenu[]
  const menu = menus.find(m => m.menu_key === body.menu_key) ?? resolveActiveMenu(menus, (biz as { timezone?: string | null }).timezone)
  const checked = verifyOrder({
    lines: body.items,
    products: (prodRes.data ?? []) as unknown as OrderProduct[],
    // An option the kitchen has run out of today is refused here as well, whatever the page still showed.
    modifiers: (modRes.data ?? []).filter(m => !out.has(m.id as string)).map(m => ({ id: m.id, name: m.name, price_cents: optionCents(m) })) as OrderModifier[],
    settings: (settingsRes.data ?? null) as OrderSettings | null,
    overrides: priceOverrides(menu),
    fulfillment: body.fulfillment_type,
    address: body.delivery_address,
  })
  if (!checked.ok) return NextResponse.json({ error: checked.error, ...(checked.soldOut ? { sold_out: checked.soldOut } : {}) }, { status: checked.status })
  const { items: verifiedItems, subtotal, total } = checked
  const pickupAt = body.pickup_time ? new Date(body.pickup_time) : null
  const pickupIso = pickupAt && !Number.isNaN(pickupAt.getTime()) ? pickupAt.toISOString() : null

  // M224 — outside the hours the shop's licence allows, alcohol is not sold here either: not now, and not for a pickup then.
  const shop = biz as { timezone?: string | null; enterprise_policies?: unknown }
  const ordered = new Set(verifiedItems.map(i => i.product_id))
  const drink = ((prodRes.data ?? []) as unknown as OrderProduct[]).filter(p => ordered.has(p.id) && isAlcohol(p))
  if (drink.length) {
    const hours = readAlcoholHours(shop.enterprise_policies)
    const why = outsideHours(hours, shop.timezone) ?? (pickupIso ? outsideHours(hours, shop.timezone, new Date(pickupIso)) : null)
    if (why) return NextResponse.json({ error: `${why} Please take ${drink.map(p => p.name).join(', ')} out of your order, or order again in those hours.`, alcohol: drink.map(p => p.id) }, { status: 409 })
  }
  // M222 — 18+ goods: a date of birth before the order is taken. Nothing has been written or charged yet.
  const need18 = lines18(verifiedItems).map(i => i.product_name ?? 'Item')
  if (need18.length) {
    const adult = is18(body.date_of_birth, businessToday(shop.timezone))
    if (adult === null) return NextResponse.json({ error: body.date_of_birth ? 'Please check your date of birth.' : 'This order has items for people 18 and over. Please give your date of birth to go on.', age_needed: need18 }, { status: 409 })
    if (!adult) {
      await recordRefusal(business_id, { why: 'under_18', where: 'online', items: need18 })
      return NextResponse.json({ error: `You must be 18 or over to order ${need18.join(', ')}. Please take ${need18.length === 1 ? 'it' : 'them'} out of your order.`, under_18: true }, { status: 403 })
    }
  }

  const orderNumber = 'ONL-' + Date.now().toString(36).toUpperCase().slice(-6)

  const { data: order, error } = await sb.from('pos_online_orders').insert({
    business_id,
    order_number: orderNumber,
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_email: session.email ?? null,
    items: verifiedItems,
    subtotal,
    delivery_fee: checked.deliveryFee,
    total,
    notes: body.notes ?? body.special_instructions ?? null,
    pickup_time: pickupIso,
    fulfillment_type: checked.fulfillment,
    delivery_address: checked.address,
    // The pickup screen lists orders by outlet. No order ever carried one, so it was always empty.
    outlet_id: (outletRes.data as { id: string } | null)?.id ?? null,
    source: body.source ?? 'online',
    status: 'pending',
  }).select('id, order_number').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const orderId = (order as { id: string }).id
  const bid = business_id

  let earnCustomerId: string | null = null
  let earnSaleId: string | null = null

  try {
    let customerId: string | null = sessionCustTyped?.id ?? null

    if (!customerId) {
      // Edge case: session exists but no pos_customers row for this business yet.
      const normPhone = customerPhone ? normalisePhone(customerPhone) : null
      const { data: created, error: createErr } = await sb.from('pos_customers').insert({
        business_id: bid,
        loyalty_identity_id: session.identity_id,
        name: customerName.slice(0, 80),
        phone: normPhone,
        email: session.email ?? null,
        source: 'online_order',
        points_balance: 0,
        stamps_count: 0,
        loyalty_points: 0,
        // SECURITY-RESIDUE-FIX-1 PART 5 — dual-write the encrypted PII columns
        // (src/lib/aria/customer-pii.ts) — one of the 3 busiest public intake routes never
        // populating them.
        ...encryptCustomerPII({ email: session.email ?? null, phone: normPhone, name: customerName.slice(0, 80) }, bid),
      }).select('id').single()

      if (createErr && /duplicate|unique/i.test(createErr.message)) {
        const { data } = await sb.from('pos_customers')
          .select('id').eq('business_id', bid).eq('loyalty_identity_id', session.identity_id)
          .maybeSingle()
        customerId = (data as { id: string } | null)?.id ?? null
      } else {
        customerId = (created as { id: string } | null)?.id ?? null
      }
    }

    if (customerId) {
      earnCustomerId = customerId

      // Ensure loyalty_identity_id is stamped on the pos_customers row (idempotent).
      await linkOrCreateMembership(
        session.identity_id, bid,
        { phone: customerPhone, email: session.email ?? null },
        customerName,
      )
    }

    // PLACE-ORDER-FIX-1 (BUG-HUNT-1 Part A #1/#2/#3) — this used to insert pos_sales directly by
    // hand and stop there: no pos_sale_items row was ever created (poisoning
    // online-orders/[id]'s accept-flow guard, `if (ord && !ord.sale_id)`, permanently false since
    // sale_id was stamped here first), no stock decrement, base-earn-only loyalty. Route through
    // the same createSale() service every in-store checkout uses so an online order is a real,
    // fully-populated sale from the moment it's placed — its own idempotency check
    // (idempotencyKey = orderNumber) replaces the manual existing-sale lookup this route used to
    // do by hand. skipKds:true preserves the existing, deliberate KDS timing for online orders —
    // fireKdsForOrder (below, in online-orders/[id].ts) only fires once the merchant accepts and,
    // for card payments, only once Stripe confirms; createSale's own KDS firing has no such gate.
    const normPhone = customerPhone ? normalisePhone(customerPhone) : null
    const saleItems: CreateSaleItem[] = verifiedItems.map(item => {
      const modsCents = (item.modifiers ?? []).reduce((ms, m) => ms + (m.price_cents ?? 0), 0)
      return {
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        line_total: +(item.quantity * (item.unit_price + modsCents / 100)).toFixed(2),
        modifiers: item.modifiers,
        item_notes: item.note ?? null,
      }
    })

    const saleResult = await createSale(sb, {
      businessId: bid,
      userId: session.identity_id,
      items: saleItems,
      customerId,
      // pos_sales.payment_method has a DB CHECK constraint (cash/card/eftpos/split/gift_card/
      // other) — caught live in local verification: 'pay_on_pickup' isn't a valid payment
      // *method* (it's a fulfillment timing, not a tender type), so createSale failed with a
      // constraint violation and silently fell into the catch-log-and-continue path below. 'other'
      // is the correct valid value for "not captured as a specific tender here".
      paymentMethod: isCardPayment ? 'card' : 'other',
      subtotal,
      taxAmount: 0,
      totalAmount: total,
      notes: body.notes ?? body.special_instructions ?? null,
      orderType: 'online_order',
      source: 'online_order',
      idempotencyKey: orderNumber,
      // FIX-ONLINE-PAY-1 A2 — card orders are NOT revenue until Stripe confirms. Cash /
      // pay-at-counter is unchanged: it never gets a PaymentIntent, so it is complete on placement.
      status: onlineSaleInitialStatus(isCardPayment),
      customerName,
      customerPhone: normPhone,
      pickupTime: pickupIso,
      skipKds: true,
    })

    // POS-1 — someone else took the last one between the check above and here. Nothing has been charged yet:
    // say so and stop, instead of charging a card for something the shop does not have.
    if (saleResult.error && saleResult.status === 400) {
      const { error: cancelErr } = await sb.from('pos_online_orders')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', orderId)
      if (cancelErr) console.error('[place-order] refused order was not cancelled:', orderId, cancelErr.message)
      const short = /^Insufficient stock for: (.+)$/.exec(saleResult.error)?.[1]
      return NextResponse.json({ error: short ? `${short} has just sold out. You have not been charged. Please change your order and try again.` : `Your order was not placed, and you have not been charged. An item in it is no longer available.` }, { status: 409 })
    }

    if (saleResult.error || !saleResult.sale) {
      throw new Error('[place-order] createSale failed: ' + (saleResult.error ?? 'unknown'))
    }

    const saleId = (saleResult.sale as { id: string }).id
    earnSaleId = saleId
    noted(await sb.from('pos_online_orders')
      .update({ customer_id: customerId, sale_id: saleId })
      .eq('id', orderId), 'pos_online_orders update')
  } catch (e) {
    runLater(sb.from('activity_log').insert({
      business_id: bid,
      action_type: 'online_order_earn_error',
      description: '[place-order] sales/loyalty setup failed: ' + (e as Error).message,
      metadata: { order_id: orderId, order_number: orderNumber, error: (e as Error).message },
      created_at: new Date().toISOString(),
    }), 'place-order')
  }

  let stripeClientSecret: string | null = null

  if (payTo) {
    try {
      const pi = await stripe().paymentIntents.create({
        amount: Math.round(total * 100),
        currency: 'aud',
        metadata: {
          kind: 'online_order',
          order_id: orderId,
          order_number: orderNumber,
          business_id: bid,
          sale_id: earnSaleId ?? '',
          customer_id: earnCustomerId ?? '',
        },
        automatic_payment_methods: { enabled: true },
      }, { idempotencyKey: orderNumber, stripeAccount: payTo })
      stripeClientSecret = pi.client_secret
      noted(await sb.from('pos_online_orders').update({
        stripe_payment_intent_id: pi.id,
        stripe_payment_status: pi.status,
        updated_at: new Date().toISOString(),
      }).eq('id', orderId), 'pos_online_orders update')
    } catch (e) {
      runLater(sb.from('activity_log').insert({
        business_id: bid,
        action_type: 'stripe_pi_error',
        description: '[place-order] PaymentIntent create failed: ' + (e as Error).message,
        metadata: { order_id: orderId, error: (e as Error).message },
        created_at: new Date().toISOString(),
      }), 'place-order')
      return NextResponse.json({ error: 'Payment setup failed. Please try again.' }, { status: 500 })
    }
  }

  return NextResponse.json({
    ok: true,
    order_id: orderId,
    order_number: (order as { order_number: string }).order_number,
    total,
    estimated_ready_minutes: checked.readyMinutes,
    ...(stripeClientSecret ? {
      stripe_client_secret: stripeClientSecret,
      stripe_publishable_key: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
      stripe_account: payTo,
    } : {}),
  })
}