export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { findBookingExtra } from '@/lib/booking/booking-extra-store'

// STEAL-1 P3 — public, read-only: the one extra a guest may be shown for this time and party size.
// Any trouble is "no extra": it must never get between a guest and their booking.
const Query = z.object({ business_id: z.string().uuid(), time: z.string().regex(/^\d{2}:\d{2}/), party_size: z.coerce.number().int().min(1).max(50) })

export async function GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return NextResponse.json({ extra: null }, { status: 400 })
  const rl = await rateLimit('booking-extra:' + clientIp(req) + ':' + q.data.business_id, 30, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const { data: biz, error } = await supabaseAdmin.from('businesses').select('id').eq('id', q.data.business_id)
      .eq('is_active', true).eq('bookings_enabled', true).maybeSingle()
    if (error) throw new Error(error.message)
    const extra = biz ? await findBookingExtra(q.data.business_id, q.data.time, q.data.party_size) : null
    // `reason` cites the venue's sales counts: that is for the owner, not the public.
    return NextResponse.json({ extra: extra ? { product_id: extra.product_id, name: extra.name, price: extra.price } : null })
  } catch (e) {
    console.error('[bookings/extra]', (e as Error).message)
    return NextResponse.json({ extra: null })
  }
}
