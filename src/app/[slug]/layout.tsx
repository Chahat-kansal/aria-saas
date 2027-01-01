import type { Metadata } from 'next'
import { cache } from 'react'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { appIcon } from '@/lib/brand/customer-manifest'
import { customerPageMetadata } from '@/lib/public/metadata'
import { shopWords } from '@/lib/public/shop-words'
import { VenueProvider } from '@/components/public/venue'

// EXTERNAL-1 — every page under a venue's address was titled "Aria POS — AI for Australian Retail" and shared
// as an advert for Aria. This names them after the venue; each page adds its own word through the template.
// It also closes a switched-off business: only its home page checked is_active, the others still opened.
const venue = cache(async (raw: string) => {
  const slug = decodeURIComponent(raw ?? '').toLowerCase()
  const { data, error } = await supabaseAdmin.from('businesses').select('name, slug, logo_url, is_active, industry, industry_subtype, bookings_enabled').eq('slug', slug).maybeSingle()
  if (error) console.error('[slug layout] venue read failed:', error.message)
  return data as { name: string; slug: string; logo_url: string | null; is_active: boolean | null; industry: string | null; industry_subtype: string | null; bookings_enabled: boolean | null } | null
})

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const biz = await venue(params.slug)
  if (!biz) return {}
  const base = customerPageMetadata({ title: biz.name, description: shopWords(biz.industry, biz.industry_subtype).list + (biz.bookings_enabled ? ', bookings' : '') + ' and rewards at ' + biz.name + '.', image: biz.logo_url, shop: biz.slug, siteName: biz.name })
  // Kept on a phone, it is this shop's app: its name, its icon, its own address.
  return { ...base, manifest: '/' + encodeURIComponent(biz.slug) + '/manifest.webmanifest', icons: { icon: appIcon(biz.slug, biz.logo_url), apple: appIcon(biz.slug, biz.logo_url) }, appleWebApp: { capable: true, title: biz.name, statusBarStyle: 'default' }, title: { absolute: biz.name, template: '%s · ' + biz.name.replace(/%/g, '') } }
}

export default async function VenueLayout({ children, params }: { children: React.ReactNode; params: { slug: string } }) {
  const biz = await venue(params.slug)
  if (biz && biz.is_active === false) notFound()
  return <VenueProvider value={{ name: biz?.name ?? '', words: shopWords(biz?.industry, biz?.industry_subtype), bookings: !!biz?.bookings_enabled }}>{children}</VenueProvider>
}
