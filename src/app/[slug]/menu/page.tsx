export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { shopWords } from '@/lib/public/shop-words'
import { shownStatus } from '@/lib/products/availability'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { inMenuOrder, loadActiveMenu, onMenu } from '@/lib/ordering/app-menu'
import { openingStatus } from '@/lib/public/opening-status'
import { LICENCE_COLUMNS, onOfferNow } from '@/lib/licence/online'
import { readMenuNotice } from '@/lib/pos/day-surcharge-server'
import type { HoursRow } from '@/lib/trading-hours'
import { CxMenuClient, type CxCategory, type CxProduct } from './CxMenuClient'
import { resolveBusinessId } from '@/lib/aria/resolve-business'

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const { data, error } = await supabaseAdmin.from('businesses').select('industry, industry_subtype').eq('slug', decodeURIComponent(params.slug ?? '').toLowerCase()).maybeSingle()
  if (error) console.error('[slug/menu] shop type read failed:', error.message)
  return { title: shopWords(data?.industry as string | null, data?.industry_subtype as string | null).list }
}

export default async function CxMenuPage({ params, searchParams }: { params: { slug: string }; searchParams?: { menu?: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id, name, slug, logo_url, timezone, industry, industry_subtype')
    .eq('id', bid)
    .maybeSingle()
  if (!biz) notFound()
  const tz = biz.timezone as string | null, key = typeof searchParams?.menu === 'string' ? searchParams.menu : null

  const [catsRes, prodsRes, menu, venue, hours, dayNotice] = await Promise.all([
    supabaseAdmin
      .from('pos_categories')
      .select('id, name, sort_order')
      .eq('business_id', bid)
      .eq('is_active', true)
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name')
      .limit(100),
    allRows(supabaseAdmin
      .from('pos_products')
      .select('id, name, description, price, image_url, category_id, featured, sort_order, status, track_stock, track_inventory, stock_quantity, is_gluten_free, is_vegan, is_vegetarian, category, ' + LICENCE_COLUMNS)
      .eq('business_id', bid)
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name').order('id')), // 50 hid every item after the 50th from a venue with more (Sip has 74)
    loadActiveMenu(bid, tz, key),
    loadPublicOrdering(bid),
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', bid),
    readMenuNotice(bid),
  ])

  // M224 — outside the licence hours alcohol is not listed, and the notice says why.
  const now = await onOfferNow(bid, (prodsRes.data ?? []) as unknown as Array<CxProduct & { status: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null }>, venue.enabled)
  const products = now.rows.map(({ track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, status: shownStatus({ ...p, track_stock, track_inventory, stock_quantity }, venue.enabled) })) as CxProduct[]
  const url = 'https://www.ariaos.site/' + slug + '/menu'
  const jsonLd = { '@context': 'https://schema.org', name: biz.name, ...(shopWords(biz.industry as string | null, biz.industry_subtype as string | null).food ? { '@type': 'FoodEstablishment', hasMenu: url } : { '@type': 'Store', url }) }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <CxMenuClient
        slug={slug}
        bizName={(biz.name as string) ?? ''}
        logoUrl={(biz.logo_url as string | null) ?? null}
        categories={inMenuOrder((catsRes.data ?? []) as CxCategory[], menu)}
        products={onMenu(products, menu)}
        orderingEnabled={venue.enabled}
        opening={openingStatus((hours.data ?? []) as HoursRow[], tz)}
        dayNotice={[now.note, dayNotice].filter(Boolean).join(' ') || null}
        menuKey={key && menu?.menu_key === key ? key : null}
      />
    </>
  )
}
