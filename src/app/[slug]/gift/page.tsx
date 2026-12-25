export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { loadApp } from '@/lib/cx/app-settings'
import { GiftClient } from './GiftClient'

export const metadata = { title: 'Send a gift card' }

export default async function GiftPage({ params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  const bid = slug ? await resolveBusinessId(supabaseAdmin, slug) : null
  if (!bid) notFound()
  const [app, session, { data: biz }] = await Promise.all([loadApp(bid), getCxSessionServer(bid), supabaseAdmin.from('businesses').select('name').eq('id', bid).maybeSingle()])
  return <GiftClient slug={slug} shop={(biz?.name as string) ?? 'this shop'} on={app.gifts.on} amounts={app.gifts.amounts} signedIn={!!session} />
}
