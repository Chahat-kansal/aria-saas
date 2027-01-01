import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { customerPageMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return {}
  const { data, error: readErr } = await supabaseAdmin.from('community_posts').select('title, body, media_urls, media_type, businesses(name, slug, logo_url, is_active)').eq('id', params.id).eq('status', 'published').maybeSingle()
  if (readErr) console.error('[community post layout] read failed:', readErr.message)
  const biz = (data as unknown as { businesses: { name: string; slug: string | null; logo_url: string | null; is_active: boolean | null } | null } | null)?.businesses
  if (!data || !biz?.is_active) return {}
  const photo = data.media_type === 'video' || data.media_type === 'reel' ? null : (data.media_urls as string[] | null)?.[0]
  return customerPageMetadata({ title: (data.title as string | null) || 'A post from ' + biz.name, description: ((data.body as string | null) ?? '').slice(0, 160) || 'From ' + biz.name + '.', path: '/community/posts/' + params.id, image: photo || biz.logo_url, shop: biz.slug, siteName: biz.name, noindex: true })
}

export default function PostLayout({ children }: { children: React.ReactNode }) { return children }
