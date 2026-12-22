export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { notFound, redirect } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { OnboardingClient } from './OnboardingClient'

/** Same rule as the client: only a path on this site, never '//' or '/\\' (another host). */
function safeNext(next: string | string[] | undefined, fallback: string): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback
}

export const metadata = { title: 'Join' }

export default async function OnboardingPage({ params, searchParams }: { params: { slug: string }; searchParams?: { next?: string | string[] } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const session = await getCxSessionServer(bid)
  if (session) redirect(safeNext(searchParams?.next, '/' + slug))

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('name, logo_url')
    .eq('id', bid)
    .maybeSingle()
  if (!biz) notFound()

  return (
    <OnboardingClient
      slug={slug}
      bizName={(biz.name as string) ?? ''}
      logoUrl={(biz.logo_url as string | null) ?? null}
    />
  )
}