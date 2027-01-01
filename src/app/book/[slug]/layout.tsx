import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { customerPageMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const read = (col: 'booking_link_slug' | 'slug') => supabaseAdmin.from('businesses').select('name, slug, logo_url').eq(col, params.slug).eq('is_active', true).limit(1).maybeSingle()
  const biz = (await read('booking_link_slug')).data ?? (await read('slug')).data
  if (!biz) return customerPageMetadata({ title: 'Book', description: 'Online bookings are not available at this address.', noindex: true })
  return customerPageMetadata({ title: 'Book at ' + biz.name, description: 'Choose a day and time and book online at ' + biz.name + '.', path: '/book/' + params.slug, image: biz.logo_url as string | null, shop: biz.slug as string | null, siteName: biz.name as string })
}

export default function BookLayout({ children }: { children: React.ReactNode }) { return children }
