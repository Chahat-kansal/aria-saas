export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { customerManifest } from '@/lib/brand/customer-manifest'

/** MS-BRAND — a customer who put a shop's page on their phone got an app called "Aria OS" that opened the owner's login. */
export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name, slug, logo_url').eq('slug', slug).eq('is_active', true).maybeSingle()
  if (error) { console.error('[customer manifest] shop unread:', error.message); return new NextResponse('Not available', { status: 503 }) }
  if (!biz) return new NextResponse('Not found', { status: 404 })
  return new NextResponse(JSON.stringify(customerManifest({ name: String(biz.name ?? ''), slug: String(biz.slug ?? slug), logo: biz.logo_url as string | null })), { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' } })
}
