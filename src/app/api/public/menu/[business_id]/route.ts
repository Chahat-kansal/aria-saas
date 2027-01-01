export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { outToday } from '@/lib/cx/app-settings'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-fresh'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { loadModifierGroups, type MenuModifierGroup } from '@/lib/ordering/modifier-groups'
import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import { isUnavailable } from '@/lib/products/availability'

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  )
}

export async function GET(_req: Request, { params }: { params: Promise<{ business_id: string }> | { business_id: string } }) {
  const { business_id: idOrSlug } = 'then' in params ? await params : params
  if (!idOrSlug) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const sb = adminClient()
  const business_id = await resolveBusinessId(sb, idOrSlug)
  if (!business_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await sb.from('businesses').select('id').eq('id', business_id).eq('is_active', true).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [catsRes, productsRes] = await Promise.all([
    sb.from('pos_categories')
      .select('id, name, color')
      .eq('business_id', business_id)
      .order('sort_order')
      .order('name'),
    allRows(sb.from('pos_products')
      .select('id, name, description, price, image_url, sort_order, category_id, status, track_stock, track_inventory, stock_quantity, ' + LICENCE_COLUMNS)
      .eq('business_id', business_id)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name').order('id')),
  ])

  if (catsRes.error || productsRes.error) {
    console.error('[public/menu] read failed:', (catsRes.error ?? productsRes.error)?.message)
    return NextResponse.json({ error: 'The menu could not be loaded.' }, { status: 500 })
  }
  type Row = { id: string; name: string; description: string | null; price: number; image_url: string | null; sort_order: number | null; category_id: string | null; status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }
  // M224 — outside the licence hours alcohol is not offered here, and the kiosk says why.
  const now = await onOfferNow(business_id, (productsRes.data ?? []) as unknown as Row[], true)
  // EXTERNAL-1 — the kiosk asks for size, milk and extras from `modifier_groups`, which this route never sent,
  // so every item went into the cart with no choices. Additive: each product carries its groups.
  const groupsByProduct = await loadModifierGroups(sb, now.rows.map(p => p.id), await outToday(business_id))
  for (const p of now.rows as Array<{ id: string; modifier_groups?: MenuModifierGroup[] }>) p.modifier_groups = groupsByProduct.get(p.id) ?? []

  return NextResponse.json({
    categories: catsRes.data ?? [],
    // `status` is ours; a menu only needs to know what cannot be ordered (TILL-FIX-1 P1).
    ...(now.note ? { alcohol_note: now.note } : {}),
    products: now.rows.map(({ status, track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, sold_out: isUnavailable({ status, track_stock, track_inventory, stock_quantity }) })),
  })
}
