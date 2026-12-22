export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { venueLinks } from '@/lib/public/all-links'

// EXTERNAL-1 — every outside link of the signed-in owner's business (lib/public/all-links.ts).
async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const [biz, set, loy, outlets] = await Promise.all([
    supabaseAdmin.from('businesses').select('slug, booking_link_slug, bookings_enabled').eq('id', bid).maybeSingle(),
    supabaseAdmin.from('pos_online_settings').select('enabled, accept_orders, store_slug').eq('business_id', bid).maybeSingle(),
    supabaseAdmin.from('pos_loyalty_config').select('public_enrol_enabled, program_enabled').eq('business_id', bid).maybeSingle(),
    supabaseAdmin.from('pos_outlets').select('id, name').eq('business_id', bid).eq('is_active', true).order('is_default', { ascending: false }),
  ])
  const err = biz.error ?? set.error ?? loy.error ?? outlets.error
  if (err || !biz.data?.slug) {
    if (err) console.error('[dashboard/links]', err.message)
    return NextResponse.json({ error: 'Your links could not be loaded. Please refresh the page.' }, { status: 500 })
  }
  return NextResponse.json({
    links: venueLinks({
      businessId: bid, slug: biz.data.slug as string, bookingSlug: biz.data.booking_link_slug as string | null, bookingsEnabled: !!biz.data.bookings_enabled,
      orderingEnabled: set.data?.enabled === true && set.data.accept_orders === true, storeSlug: (set.data?.store_slug as string | null) ?? null,
      enrolOpen: loy.data?.public_enrol_enabled === true && loy.data.program_enabled !== false,
      outlets: (outlets.data ?? []) as Array<{ id: string; name: string | null }>,
    }),
  })
}

export const GET = withBusinessContext('dashboard/links', _GET)
