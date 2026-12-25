export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { openingStatus } from '@/lib/public/opening-status'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { resolveCxCustomer } from '@/lib/cx/resolve-cx-customer'
import { isUnnamed } from '@/lib/loyalty/unnamed'
import type { HoursRow } from '@/lib/trading-hours'
import { CartClient } from './CartClient'

export const metadata = { title: 'Your cart' }

export default async function CartPage({ params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const [venue, hours, biz, session] = await Promise.all([
    loadPublicOrdering(bid),
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', bid),
    supabaseAdmin.from('businesses').select('timezone').eq('id', bid).maybeSingle(),
    getCxSessionServer(bid),
  ])
  const opening = openingStatus((hours.data ?? []) as HoursRow[], biz.data?.timezone as string | null)
  const me = session ? await resolveCxCustomer<{ id: string; name: string | null }>(session.identity_id, bid, 'id, name') : null

  return (
    <CartClient slug={slug} orderingEnabled={venue.enabled && (venue.pickup || venue.delivery)} minOrder={venue.minOrder} note={venue.note}
      closedLabel={opening.state === 'closed' ? opening.label : null} venue={venue} askName={!!session && isUnnamed(me?.name)} />
  )
}
