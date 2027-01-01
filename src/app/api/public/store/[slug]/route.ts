export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { outToday } from '@/lib/cx/app-settings'
import { loadModifierGroups } from '@/lib/ordering/modifier-groups'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-fresh'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { shopWords } from '@/lib/public/shop-words'
import { openingStatus } from '@/lib/public/opening-status'
import type { HoursRow } from '@/lib/trading-hours'
import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import { isUnavailable } from '@/lib/products/availability'

// WIRE-6 — PUBLIC storefront data by store_slug (canonical pos_online_settings). No auth: public
// read of the store's settings + its active menu (pos_products). Service role, but only returns
// non-sensitive store + menu fields, scoped to the one business the slug resolves to.
function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> | { slug: string } }) {
  const { slug } = 'then' in params ? await params : params
  const sb = adminClient()

  const read = () => sb.from('pos_online_settings')
    .select('business_id, enabled, store_name, store_slug, accept_orders, delivery_enabled, pickup_enabled, min_order_amount, delivery_fee, delivery_radius_km, prep_time_minutes, settings')

  // EXTERNAL-1 — a store with no address of its own opens on the business's address (/store/<business slug>),
  // the same word as every other link. Before, a venue that never typed one had a store nobody could open.
  const own = await read().eq('store_slug', slug).limit(1).maybeSingle()
  let settings = own.data
  if (!settings && !own.error) {
    const bid = await resolveBusinessId(sb, slug)
    if (bid) settings = (await read().eq('business_id', bid).maybeSingle()).data
  }
  if (own.error) {
    console.error('[public/store] settings read failed:', own.error.message)
    return NextResponse.json({ error: 'The store could not be loaded. Please try again.' }, { status: 500 })
  }
  if (!settings || !settings.enabled) return NextResponse.json({ error: 'Store not found' }, { status: 404 })

  const [{ data: biz }, { data: products, error: prodErr }, { data: hours }] = await Promise.all([
    sb.from('businesses').select('name, slug, timezone, is_active, logo_url, industry, industry_subtype').eq('id', settings.business_id).maybeSingle(),
    allRows(sb.from('pos_products').select('id, name, price, category, image_url, status, track_stock, track_inventory, stock_quantity, ' + LICENCE_COLUMNS).eq('business_id', settings.business_id).eq('is_active', true).is('deleted_at', null).order('category').order('name').order('id')),
    sb.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', settings.business_id),
  ])
  if (!biz?.is_active) return NextResponse.json({ error: 'Store not found' }, { status: 404 })
  if (prodErr) {
    console.error('[public/store] products read failed:', prodErr.message)
    return NextResponse.json({ error: 'The store could not be loaded. Please try again.' }, { status: 500 })
  }
  type Row = { id: string; name: string; price: number; category: string | null; image_url: string | null; status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }
  // M224 — outside the licence hours alcohol is not offered here, and the page says why.
  const now = await onOfferNow(settings.business_id as string, (products ?? []) as unknown as Row[], settings.accept_orders === true)
  const opening = openingStatus((hours ?? []) as HoursRow[], biz.timezone as string | null)

  // Size, milk and extras: this page took a coffee without asking which.
  const options = await loadModifierGroups(sb, now.rows.map(p => p.id), await outToday(settings.business_id as string, biz.timezone as string | null))

  return NextResponse.json({
    store: {
      business_id: settings.business_id,
      store_name: settings.store_name ?? biz?.name ?? 'Store',
      slug: settings.store_slug ?? biz.slug,
      business_slug: biz.slug,
      logo_url: (biz.logo_url as string | null) ?? null,
      food: shopWords(biz.industry as string | null, biz.industry_subtype as string | null).food,
      description: ((settings.settings as { description?: unknown } | null)?.description as string | undefined)?.toString().slice(0, 300) || null,
      alcohol_note: now.note,
      opening: opening.state === 'closed' ? opening.label : null,
      accept_orders: settings.accept_orders,
      delivery_enabled: settings.delivery_enabled,
      pickup_enabled: settings.pickup_enabled,
      min_order_amount: Number(settings.min_order_amount ?? 0),
      delivery_fee: Number(settings.delivery_fee ?? 0),
      prep_time_minutes: settings.prep_time_minutes ?? null,
      theme: (settings.settings as { theme_color?: string } | null)?.theme_color ?? null,
    },
    products: now.rows.map(({ status, track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, options: options.get(p.id as string) ?? [], sold_out: isUnavailable({ status, track_stock, track_inventory, stock_quantity }) })),
  })
}
