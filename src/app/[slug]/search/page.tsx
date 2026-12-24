export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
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
    .select('id, name, description, price, image_url, status')
    .eq('business_id', bid)
    .eq('is_active', true) // switched-off and deleted items were listed here, with an Order button
    .is('deleted_at', null)
    .order('name', { ascending: true }).order('id'))

  if (error) console.error('[search] pos_products query error:', error.message)

  return (
    <SearchClient
      slug={slug}
      products={(products ?? []) as SearchProduct[]}
    />
  )
}