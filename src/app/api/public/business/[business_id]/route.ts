export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { supabaseAdmin } from '@/lib/supabase-admin'

// EXTERNAL-1 — this read with the anonymous key, and the tables are locked to their owner, so it answered
// 404 for every business and the kiosk opened blank. The columns below are the ones already on the venue's
// public pages. The kiosk's address carries an OUTLET id, so that is accepted as well as a business id or slug.
const db = supabaseAdmin

type Params = { params: Promise<{ business_id: string }> | { business_id: string } }

export async function GET(_req: Request, { params }: Params) {
  const { business_id: idOrSlug } = 'then' in params ? await params : params

  const { data: viaOutlet } = /^[0-9a-f-]{36}$/i.test(idOrSlug)
    ? await db.from('pos_outlets').select('business_id').eq('id', idOrSlug).eq('is_active', true).maybeSingle()
    : { data: null }
  const business_id = (viaOutlet?.business_id as string | undefined) ?? await resolveBusinessId(db, idOrSlug)
  if (!business_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await db
    .from('businesses')
    .select('id, name, address, city, phone, logo_url, timezone, industry')
    .eq('id', business_id)
    .eq('is_active', true)
    .maybeSingle()

  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: outlet } = await db
    .from('pos_outlets')
    .select('id, name, accepts_online_orders, pickup_ready_estimate_minutes, online_order_throttle_per_15min')
    .eq('business_id', business_id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  return NextResponse.json({ business: biz, outlet: outlet ?? null })
}