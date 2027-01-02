export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { customerPageMetadata } from '@/lib/public/metadata'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { isSoldOut, isStockTracked, shownStatus } from '@/lib/products/availability'
import { stockAnswer } from '@/lib/public/answers'
import { stockProof } from '@/lib/public/answers-store'
import { optionCents } from '@/lib/pos/option-price'
import { loadApp, outOn } from '@/lib/cx/app-settings'
import { businessToday } from '@/lib/date-au'
import { loadActiveMenu, onMenu } from '@/lib/ordering/app-menu'
import { ItemDetailClient } from './ItemDetailClient'

type Product = {
  id: string
  name: string
  description: string | null
  price: number
  image_url: string | null
  category: string | null
  is_active: boolean | null
  tags: unknown
  allergens: unknown
  status?: string | null
}

export type ModOption = {
  id: string
  name: string
  price_cents: number
  is_default: boolean | null
  /** The kitchen has run out of it today. */
  out?: boolean
}

export type ModGroup = {
  id: string
  name: string
  required: boolean
  min: number
  max: number
  selection_type: string
  options: ModOption[]
}

type RawBinding = {
  group_id: string
  override_required: boolean | null
  override_min: number | null
  override_max: number | null
  display_order: number | null
}

type RawGroup = {
  id: string
  name: string
  min_selections: number | null
  max_selections: number | null
  is_required: boolean | null
  selection_type: string | null
}

type RawMod = {
  id: string
  name: string
  price_cents: number | null
  price_adjustment: number | string | null
  group_id: string
  is_default: boolean | null
}

export async function generateMetadata({ params }: { params: { slug: string; id: string } }): Promise<Metadata> {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid || !/^[0-9a-f-]{36}$/i.test(params.id)) return {}
  const [{ data: p }, { data: biz }] = await Promise.all([
    supabaseAdmin.from('pos_products').select('name, description, image_url').eq('id', params.id).eq('business_id', bid).eq('is_active', true).is('deleted_at', null).maybeSingle(),
    supabaseAdmin.from('businesses').select('name, logo_url').eq('id', bid).maybeSingle(),
  ])
  if (!p || !biz) return {}
  return customerPageMetadata({
    title: p.name + ' at ' + biz.name, description: (p.description as string | null)?.slice(0, 160) || p.name + ' from ' + biz.name + '.',
    path: '/' + slug + '/item/' + params.id, image: (p.image_url as string | null) || (biz.logo_url as string | null), shop: slug, siteName: biz.name as string,
  })
}

export default async function ItemDetailPage({ params, searchParams }: { params: { slug: string; id: string }; searchParams?: { menu?: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  const id = params.id ?? ''
  // A mistyped id made the database refuse the query and the page crash; it is simply not an item.
  if (!slug || !/^[0-9a-f-]{36}$/i.test(id)) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const { data: found, error: foundErr } = await supabaseAdmin
    .from('pos_products')
    .select('id, name, description, price, image_url, category, is_active, tags, allergens, status, track_stock, track_inventory, stock_quantity, ' + LICENCE_COLUMNS)
    .eq('id', id)
    .eq('business_id', bid)
    .is('deleted_at', null)
    .maybeSingle()
  if (foundErr) console.warn('[item page] the item could not be read:', foundErr.message)

  if (!found) notFound()
  // M224 — outside the licence hours alcohol cannot be ordered: the menu says why.
  const now = await onOfferNow(bid, [found as unknown as Product], (await loadPublicOrdering(bid)).enabled)
  if (!now.rows.length) redirect('/' + slug + '/menu')
  const product = now.rows[0]

  const [app, { data: biz }] = await Promise.all([loadApp(bid), supabaseAdmin.from('businesses').select('timezone').eq('id', bid).maybeSingle()])
  const out = outOn(app, businessToday(biz?.timezone as string | null | undefined))

  // The menu's own price, photo and words, the same ones the menu page shows. An item it hides is not on sale here.
  const shown = onMenu([product as Product], await loadActiveMenu(bid, biz?.timezone as string | null, searchParams?.menu))[0]
  if (!shown) notFound()

  // ── Fetch modifier groups bound to this product ────────────────────────────
  let modifierGroups: ModGroup[] = []

  try {
    const { data: bindingsRaw, error: bindErr } = await supabaseAdmin
      .from('pos_product_modifier_groups')
      .select('group_id, override_required, override_min, override_max, display_order')
      .eq('product_id', id)
      .order('display_order')

    if (bindErr) throw new Error(bindErr.message)
    const bindings = (bindingsRaw ?? []) as unknown as RawBinding[]

    if (bindings.length > 0) {
      const groupIds = bindings.map(b => b.group_id)

      const [{ data: groupsRaw }, { data: modsRaw }] = await Promise.all([
        supabaseAdmin
          .from('pos_modifier_groups')
          .select('id, name, min_selections, max_selections, is_required, selection_type')
          .in('id', groupIds),
        supabaseAdmin
          .from('pos_modifiers')
          .select('id, name, price_cents, price_adjustment, group_id, is_default')
          .in('group_id', groupIds)
          .eq('is_active', true)
          .order('display_order'),
      ])

      const groups = (groupsRaw ?? []) as unknown as RawGroup[]
      const mods = (modsRaw ?? []) as unknown as RawMod[]

      modifierGroups = bindings
        .map(binding => {
          const group = groups.find(g => g.id === binding.group_id)
          if (!group) return null
          const options: ModOption[] = mods
            .filter(m => m.group_id === binding.group_id)
            .map(m => ({
              id: m.id,
              name: m.name,
              price_cents: optionCents(m),
              is_default: m.is_default ?? null,
              ...(out.has(m.id) ? { out: true } : {}),
            }))
          return {
            id: group.id,
            name: group.name,
            required: binding.override_required ?? group.is_required ?? false,
            min: binding.override_min ?? group.min_selections ?? 0,
            max: binding.override_max ?? group.max_selections ?? 1,
            selection_type: group.selection_type ?? 'single',
            options,
          } satisfies ModGroup
        })
        .filter((g): g is ModGroup => g !== null)
    }
  } catch (e) {
    // Shown without options; the order route still refuses a wrong price. No longer silent.
    console.error('[item] options could not be read:', (e as Error).message)
  }

  // M282 — in, out or ask, and how lately it was checked. The count itself stays here: it used to go to the browser with the item.
  const { stock_quantity, track_stock, track_inventory, ...bare } = shown as Product & { stock_quantity?: number | null; track_stock?: boolean | null; track_inventory?: boolean | null }
  const status = shownStatus(product, (await loadPublicOrdering(bid)).enabled)
  const counted = isStockTracked({ track_stock, track_inventory }) && stock_quantity != null && !isSoldOut({ status })
  const stock = counted ? stockAnswer({ stock: stock_quantity, proof: (await stockProof(bid, [id])).get(id) ?? null }, new Date(), biz?.timezone as string | null).says : null

  return (
    <ItemDetailClient
      slug={slug}
      stock={stock}
      product={{ ...bare, status } as Product}
      modifierGroups={modifierGroups}
      notes={app.notes[id] ?? {}}
    />
  )
}