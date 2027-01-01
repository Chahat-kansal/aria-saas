/**
 * EXTERNAL-1 — what the QR menu needs to know about ordering at this venue, in one read: is it on, how can
 * an order be fulfilled, what does it cost, how long does it take, and what does it really earn. The menu
 * used to offer delivery to everyone (with no address box), promise bank details that were never shown,
 * and say "Earns N loyalty points" whatever the venue's programme was.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { takesCards } from '@/lib/payments/shop-stripe'
import { DEFAULT_READY_MINUTES } from './verify-order'

export type PublicOrdering = {
  enabled: boolean
  pickup: boolean
  delivery: boolean
  deliveryFee: number
  minOrder: number
  readyMinutes: number
  note: string | null
  /** The venue's own PayID, only when the owner has entered one. */
  payId: { id: string; name: string | null } | null
  /** MS-MONEY (M93d) — the shop's own Stripe account is connected. Without it, orders are paid at the shop. */
  cardPay: boolean
  /** 0 = say nothing about points (programme off, or it runs on stamps). */
  pointsPerDollar: number
}

export type OrderingRow = {
  enabled: boolean | null; accept_orders: boolean | null; pickup_enabled: boolean | null; delivery_enabled: boolean | null
  delivery_fee: number | string | null; min_order_amount: number | string | null; prep_time_minutes: number | null; settings: unknown
}

export function toPublicOrdering(
  row: OrderingRow | null,
  loyalty: { program_enabled: boolean | null; program_type: string | null; points_per_dollar: number | string | null } | null,
  note: string | null,
  cardPay = false,
): PublicOrdering {
  const s = (row?.settings ?? {}) as { payid?: unknown; payid_name?: unknown }
  const payid = typeof s.payid === 'string' ? s.payid.trim().slice(0, 120) : ''
  const points = loyalty && loyalty.program_enabled !== false && (loyalty.program_type ?? 'points') === 'points' ? Number(loyalty.points_per_dollar ?? 1) : 0
  return {
    enabled: row?.enabled === true && row.accept_orders === true,
    pickup: row?.pickup_enabled !== false,
    delivery: row?.delivery_enabled === true,
    deliveryFee: Math.max(0, Number(row?.delivery_fee) || 0),
    minOrder: Math.max(0, Number(row?.min_order_amount) || 0),
    readyMinutes: Number(row?.prep_time_minutes) > 0 ? Number(row?.prep_time_minutes) : DEFAULT_READY_MINUTES,
    note: note?.trim() || null,
    payId: payid ? { id: payid, name: typeof s.payid_name === 'string' && s.payid_name.trim() ? s.payid_name.trim().slice(0, 80) : null } : null,
    cardPay,
    pointsPerDollar: Number.isFinite(points) && points > 0 ? points : 0,
  }
}

export async function loadPublicOrdering(businessId: string): Promise<PublicOrdering> {
  const [set, loy, out, cards] = await Promise.all([
    supabaseAdmin.from('pos_online_settings')
      .select('enabled, accept_orders, pickup_enabled, delivery_enabled, delivery_fee, min_order_amount, prep_time_minutes, settings')
      .eq('business_id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_loyalty_config').select('program_enabled, program_type, points_per_dollar').eq('business_id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_outlets').select('online_ordering_note').eq('business_id', businessId).eq('is_active', true)
      .order('is_default', { ascending: false }).limit(1).maybeSingle(),
    takesCards(businessId),
  ])
  for (const [what, r] of [['settings', set], ['loyalty', loy], ['outlet', out]] as const) if (r.error) console.error(`[public-ordering] ${what} read failed:`, r.error.message)
  return toPublicOrdering(set.data as OrderingRow | null, loy.data, (out.data?.online_ordering_note as string | null) ?? null, cards)
}

/** pos_online_settings is what every public page and the order route read. The owner's other switches save here too. */
export async function saveOnlineSettings(businessId: string, patch: Partial<Omit<OrderingRow, 'settings'>>): Promise<string | null> {
  const { error } = await supabaseAdmin.from('pos_online_settings')
    .upsert({ business_id: businessId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'business_id' })
  return error?.message ?? null
}
