import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { customerPageMetadata } from '@/lib/public/metadata'

// The shop's page is promotion, so it may be found (the rest of the community stays out of search).
export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data: biz, error: readErr } = await supabaseAdmin.from('businesses').select('name, logo_url, community_cover_url, community_bio').eq('slug', params.slug).eq('is_active', true).maybeSingle()
  if (readErr) console.error('[community layout] read failed:', readErr.message)
  if (!biz) return {}
  const m = customerPageMetadata({
    title: biz.name + ' on Aria Community', description: (biz.community_bio as string | null)?.slice(0, 160) || 'News, offers and reels from ' + biz.name + '.',
    path: '/community/' + params.slug, image: (biz.community_cover_url as string | null) || (biz.logo_url as string | null), shop: params.slug, siteName: 'Aria Community',
  })
  return { ...m, robots: { index: true, follow: true } }
}

export default function ShopLayout({ children }: { children: React.ReactNode }) { return children }
