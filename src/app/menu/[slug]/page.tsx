import { outToday } from '@/lib/cx/app-settings'
import { optionCents } from '@/lib/pos/option-price'
import { allRows } from '@/lib/pos/read-all'
import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import { readMenuNotice } from '@/lib/pos/day-surcharge-server'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'

// Force every request to re-read from Supabase — prevents Next.js Data Cache
// from serving stale menu_configs after a builder save.
export const dynamic = 'force-dynamic'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { shownStatus } from '@/lib/products/availability'
import { shopWords } from '@/lib/public/shop-words'
import MenuClient from './MenuClient'
import { currentGreeting } from '@/lib/greeting'
import { resolveActiveMenu } from '@/lib/ordering/menu-config'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { openingStatus } from '@/lib/public/opening-status'
import { customerPageMetadata } from '@/lib/public/metadata'
import type { HoursRow } from '@/lib/trading-hours'

type ItemOverride = { desc?: string; photo_url?: string; badge?: string; price_override?: number; hidden?: boolean }
type MenuConfig = {
  id: string; business_id: string; menu_key: string; menu_label: string;
  is_default: boolean; active_from: string | null; active_to: string | null;
  days_of_week: number[] | null; template_id: string;
  brand_kit: Record<string, unknown> | null;
  section_order: string[] | null;
  item_overrides: Record<string, ItemOverride> | null;
  background_id: string | null;
  is_published: boolean;
  created_at: string; updated_at: string;
}

type Props = { params: Promise<{ slug: string }> | { slug: string } }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = 'then' in params ? await params : params
  try {
    const bid = await resolveBusinessId(supabaseAdmin, slug)
    if (!bid) return { title: 'Menu' }
    const { data: biz, error: readErr } = await supabaseAdmin.from('businesses').select('name, logo_url, industry, industry_subtype').eq('id', bid).maybeSingle()
    if (readErr) console.error('[menu title] read failed:', readErr.message)
    const name = (biz?.name as string | null) ?? 'Menu'
    const { food } = shopWords(biz?.industry as string | null, biz?.industry_subtype as string | null)
    return customerPageMetadata({
      title: name + (food ? ' menu' : ' shop'), description: (food ? 'See the menu and order from ' : 'See what we sell and order from ') + name + '.',
      path: '/menu/' + slug, image: biz?.logo_url as string | null, shop: slug, siteName: name,
    })
  } catch { return { title: 'Menu' } }
}

export default async function MenuPage({ params, searchParams }: Props & { searchParams?: { classic?: string } | Promise<{ classic?: string }> }) {
  const { slug } = 'then' in params ? await params : params

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  // ONE-MENU — printed QR codes open this address. It now opens the app's own menu, so a shop has one menu and one cart.
  // `?classic` still shows this page.
  const q = searchParams && 'then' in searchParams ? await searchParams : searchParams
  if (q?.classic === undefined) {
    const { data: home, error: homeErr } = await supabaseAdmin.from('businesses').select('slug, is_active').eq('id', bid).maybeSingle()
    if (homeErr) console.error('[menu] shop address unread:', homeErr.message)
    if (home?.slug && home.is_active) redirect('/' + home.slug + '/menu')
  }

  const [bizRes, onlineRes, configsRes, catsRes, productsRes, hoursRes, dayCharge] = await Promise.all([
    supabaseAdmin.from('businesses').select('id, name, slug, logo_url, is_active, suburb, city, industry, industry_subtype, timezone').eq('id', bid).maybeSingle(),
    loadPublicOrdering(bid),
    supabaseAdmin
      .from('menu_configs')
      .select('*')
      .eq('business_id', bid)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true }),
    supabaseAdmin
      .from('pos_categories')
      .select('id, name, color, ordering_archetype')
      .eq('business_id', bid)
      .order('sort_order') // the order the owner gave them; it was A to Z whatever they chose
      .order('name'),
    allRows(supabaseAdmin
      .from('pos_products')
      .select('id, name, description, price, image_url, sort_order, category_id, ordering_mode, ordering_archetype, is_gluten_free, is_vegan, is_vegetarian, status, track_stock, track_inventory, stock_quantity, category, ' + LICENCE_COLUMNS)
      .eq('business_id', bid)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name').order('id')),
    supabaseAdmin
      .from('business_hours')
      .select('day_of_week, open_time, close_time, is_closed')
      .eq('business_id', bid),
    readMenuNotice(bid),
  ])

  if (!bizRes.data || !bizRes.data.is_active) notFound()

  let configs: MenuConfig[] = (configsRes.data ?? []) as MenuConfig[]

  // Lazy-seed a default menu_configs row on first public view
  if (configs.length === 0) {
    const { data: seeded } = await supabaseAdmin.from('menu_configs').insert({
      business_id: bid,
      menu_key: 'main',
      menu_label: 'Main Menu',
      is_default: true,
      template_id: 'editorial',
      is_published: true,
    }).select().maybeSingle()
    if (seeded) configs = [seeded as MenuConfig]
  }

  const menuConfig = resolveActiveMenu(configs, (bizRes.data.timezone as string | null | undefined) ?? null)

  // Sort categories by the resolved config's section_order (server-side, no client fetch needed)
  type CatRow = { id: string; name: string; color: string | null; ordering_archetype: string | null }
  type ProdRow = { id: string; name: string; description: string | null; price: number; image_url: string | null; sort_order: number | null; category_id: string | null; ordering_mode: string | null; ordering_archetype: string | null; is_gluten_free: boolean | null; is_vegan: boolean | null; is_vegetarian: boolean | null; status?: string | null }
  const rawCats: CatRow[] = (catsRes.data ?? []) as CatRow[]
  const so = (menuConfig?.section_order as string[] | null) ?? null
  const orderedCats: CatRow[] = so && so.length > 0
    ? [...rawCats].sort((a, b) => {
        const pos: Record<string, number> = {}
        so.forEach((id, i) => { pos[id] = i })
        return (pos[a.id] ?? 9999) - (pos[b.id] ?? 9999) || rawCats.indexOf(a) - rawCats.indexOf(b)
      })
    : rawCats

  const biz = bizRes.data
  const orderingEnabled = onlineRes.enabled
  // M224 — outside the licence hours alcohol is not listed, and the notice says why.
  const now = await onOfferNow(bid, (productsRes.data ?? []) as unknown as Array<{ id: string; name: string } & { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>, orderingEnabled)
  const dayNotice = [now.note, dayCharge].filter(Boolean).join(' ') || null

  // ── Modifier groups (ordering only — skip when gate is off to avoid extra queries) ──
  type ModifierOption = { id: string; name: string; priceCents: number; isDefault: boolean; allowQuantity: boolean; maxQuantity: number; displayOrder: number | null }
  type ModifierGroup  = { id: string; name: string; isRequired: boolean; minSelections: number; maxSelections: number; allowQuantity: boolean; selectionType: string; archetypeSlot: string | null; options: ModifierOption[] }
  type RawPmg = { product_id: string; display_order: number | null; override_required: boolean | null; override_min: number | null; override_max: number | null; group_id: string }
  type RawGrp = { id: string; name: string; min_selections: number | null; max_selections: number | null; is_required: boolean | null; display_order: number | null; archetype_slot: string | null; allow_quantity: boolean | null; selection_type: string | null }
  type RawMod = { id: string; name: string; price_cents: number | null; price_adjustment: number | string | null; display_order: number | null; group_id: string; is_default: boolean | null; allow_quantity: boolean | null; max_quantity: number | null }
  const productModifiers: Record<string, ModifierGroup[]> = {}

  if (orderingEnabled) {
    const pids = now.rows.map(p => p.id)
    if (pids.length > 0) {
      const { data: pmgData } = await supabaseAdmin
        .from('pos_product_modifier_groups')
        .select('product_id, display_order, override_required, override_min, override_max, group_id')
        .in('product_id', pids)
      const pmgRows = (pmgData ?? []) as RawPmg[]
      if (pmgRows.length > 0) {
        const groupIds = [...new Set(pmgRows.map(r => r.group_id))]
        const out = await outToday(bid, biz.timezone as string | null | undefined)
        const [grpRes, modRes] = await Promise.all([
          supabaseAdmin.from('pos_modifier_groups').select('id, name, min_selections, max_selections, is_required, display_order, archetype_slot, allow_quantity, selection_type').in('id', groupIds),
          supabaseAdmin.from('pos_modifiers').select('id, name, price_cents, price_adjustment, display_order, group_id, is_default, allow_quantity, max_quantity').in('group_id', groupIds).eq('is_active', true).order('display_order', { ascending: true, nullsFirst: false }),
        ])
        const grpMap: Record<string, RawGrp> = {}
        ;(grpRes.data ?? []).forEach(g => { grpMap[(g as RawGrp).id] = g as RawGrp })
        const modsByGrp: Record<string, ModifierOption[]> = {}
        ;(modRes.data ?? []).forEach(m => {
          const rm = m as RawMod
          if (out.has(rm.id)) return // run out today
          if (!modsByGrp[rm.group_id]) modsByGrp[rm.group_id] = []
          modsByGrp[rm.group_id].push({ id: rm.id, name: rm.name, priceCents: optionCents(rm), isDefault: rm.is_default ?? false, allowQuantity: rm.allow_quantity ?? false, maxQuantity: rm.max_quantity ?? 1, displayOrder: rm.display_order ?? null })
        })
        const byProd: Record<string, RawPmg[]> = {}
        pmgRows.forEach(r => { if (!byProd[r.product_id]) byProd[r.product_id] = []; byProd[r.product_id].push(r) })
        Object.entries(byProd).forEach(([pid, rows]) => {
          rows.sort((a, b) => {
            const aO = a.display_order ?? grpMap[a.group_id]?.display_order ?? 9999
            const bO = b.display_order ?? grpMap[b.group_id]?.display_order ?? 9999
            return aO - bO
          })
          productModifiers[pid] = rows
            .map(r => {
              const g = grpMap[r.group_id]; if (!g) return null
              const opts = modsByGrp[r.group_id] ?? []; if (opts.length === 0) return null
              return {
                id: g.id, name: g.name,
                isRequired: r.override_required !== null ? r.override_required : (g.is_required ?? false),
                minSelections: r.override_min !== null ? r.override_min : (g.min_selections ?? 0),
                maxSelections: r.override_max !== null ? r.override_max : (g.max_selections ?? 1),
                allowQuantity: g.allow_quantity ?? false,
                selectionType: g.selection_type ?? 'multi_select',
                archetypeSlot: g.archetype_slot ?? null,
                options: opts,
              } as ModifierGroup
            })
            .filter((g): g is ModifierGroup => g !== null)
        })
      }
    }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site'
  const menuUrl = appUrl + '/menu/' + slug

  // Location subtitle: suburb + city (hidden if both empty)
  const suburb = (biz.suburb as string | null | undefined) ?? null
  const city   = (biz.city   as string | null | undefined) ?? null
  const locationSubtitle = [suburb, city].filter(Boolean).join(', ') || null

  // Open or closed right now, in the VENUE's zone. Nothing is said when the owner has not set hours.
  const opening = openingStatus((hoursRes.data ?? []) as HoursRow[], biz.timezone as string | null | undefined)

  const jsonLd = {
    '@context': 'https://schema.org',
    ...(shopWords(biz.industry as string | null, biz.industry_subtype as string | null).food ? { '@type': 'FoodEstablishment', hasMenu: menuUrl } : { '@type': 'Store', url: menuUrl }),
    name: biz.name,
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <MenuClient
        businessId={bid}
        slug={slug}
        businessName={(biz.name as string) ?? ''}
        logoUrl={(biz.logo_url as string | null) ?? null}
        orderingEnabled={orderingEnabled}
        menuUrl={menuUrl}
        sectionOrder={(menuConfig?.section_order as string[] | null) ?? null}
        itemOverrides={(menuConfig?.item_overrides as Record<string, ItemOverride> | null) ?? null}
        templateId={(menuConfig?.template_id as string | null) ?? 'editorial'}
        brandKit={(menuConfig?.brand_kit as Record<string, unknown> | null) ?? null}
        backgroundId={(menuConfig?.background_id as string | null) ?? 'none'}
        initialCategories={orderedCats}
        initialProducts={now.rows.map(({ track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, status: shownStatus({ ...p, track_stock, track_inventory, stock_quantity }, orderingEnabled) })) as ProdRow[]}
        words={shopWords(biz.industry as string | null, biz.industry_subtype as string | null)}
        locationSubtitle={locationSubtitle}
        greeting={currentGreeting(biz.timezone as string | null | undefined)}
        opening={opening}
        dayNotice={dayNotice}
        ordering={onlineRes}
        menuKey={menuConfig?.menu_key ?? null}
        productModifiers={productModifiers}
      />
    </>
  )
}
