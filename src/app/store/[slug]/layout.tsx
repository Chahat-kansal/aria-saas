import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { customerPageMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const slug = params.slug
  const { data: set, error: readErr } = await supabaseAdmin.from('pos_online_settings').select('business_id, store_name, enabled').eq('store_slug', slug).limit(1).maybeSingle()
  if (readErr) console.error('[store layout] read failed:', readErr.message)
  const bid = (set?.business_id as string | undefined) ?? await resolveBusinessId(supabaseAdmin, slug)
  const { data: biz } = bid ? await supabaseAdmin.from('businesses').select('name, logo_url').eq('id', bid).eq('is_active', true).maybeSingle() : { data: null }
  if (!biz) return customerPageMetadata({ title: 'Online store', description: 'This store is not available.', noindex: true })
  const name = (set?.store_name as string | null) || (biz.name as string)
  return customerPageMetadata({ title: name + ' online store', description: 'Order online from ' + name + '.', path: '/store/' + slug, image: biz.logo_url as string | null, shop: bid, siteName: name })
}

export default function StoreLayout({ children }: { children: React.ReactNode }) { return children }
