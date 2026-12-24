export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { shownStatus } from '@/lib/products/availability'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { SearchClient } from './SearchClient'

export type SearchProduct = {
  id: string
  name: string
  description: string | null
  price: number
  image_url: string | null
  status?: string | null
}

export const metadata = { title: 'Search' }

export default async function SearchPage({ params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const { data: products, error } = await allRows(supabaseAdmin
    .from('pos_products')
    .select('id, name, description, price, image_url, status, track_stock, track_inventory, stock_quantity')
    .eq('business_id', bid)
    .eq('is_active', true) // switched-off and deleted items were listed here, with an Order button
    .is('deleted_at', null)
    .order('name', { ascending: true }).order('id'))

  if (error) console.error('[search] pos_products query error:', error.message)

  const { enabled: ordering } = await loadPublicOrdering(bid)

  return (
    <SearchClient
      slug={slug}
      products={(products ?? []).map(({ track_stock, track_inventory, stock_quantity, ...p }) => ({ ...p, status: shownStatus({ ...p, track_stock, track_inventory, stock_quantity }, ordering) })) as SearchProduct[]}
    />
  )
}