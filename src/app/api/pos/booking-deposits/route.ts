export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-BOOK (M198) — deposits for today's bookings that have not come off a bill yet, for the till. */
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { businessToday } from '@/lib/date-au'
import { heldOn } from '@/lib/bookings/deposit-store'

async function _GET(_req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const { data, error } = await supabase.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ deposits: await heldOn(businessId, businessToday((data as { timezone?: string | null } | null)?.timezone)) })
}
export const GET = withBusinessContext('pos/booking-deposits', _GET)
