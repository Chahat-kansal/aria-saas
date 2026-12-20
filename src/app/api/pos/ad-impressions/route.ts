export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — an ad impression: which campaign, for which business. The handler keeps its own messages.
const AdImpressionBody = z.object({
  campaign_id: zId.nullish(),
  business_id: zId.nullish(),
}).passthrough()

// PUBLIC endpoint — called from customer display + kiosk, no auth required
// Validates the campaign belongs to the claimed business before logging
export async function POST(req: Request) {
  try {
    const parsed = await validateBody(req, AdImpressionBody)
    if ('error' in parsed) return parsed.error
    const { campaign_id, business_id } = parsed.data
    if (!campaign_id || !business_id) {
      return NextResponse.json({ error: 'campaign_id and business_id required' }, { status: 400 })
    }
    // FIX-SWEEP-A P13 (RULE 7) — a failed read is a 500, not "campaign not found".
    const { data: campaign, error: campErr } = await supabaseAdmin.from('ad_campaigns')
      .select('id').eq('id', campaign_id).eq('business_id', business_id).eq('status', 'active').maybeSingle()
    if (campErr) {
      console.error('[ad-impressions] campaign read failed:', campErr.message)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found or not active' }, { status: 404 })
    }
    // FIX-SWEEP-A P13 — impressions are what an advertiser is shown (and may be billed on); a
    // rejected insert used to answer ok and silently under-count.
    const { error: impErr } = await supabaseAdmin.from('ad_impressions').insert({ campaign_id, business_id })
    if (impErr) {
      console.error('[ad-impressions] impression NOT recorded:', impErr.message)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[ad-impressions] error', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}

// Public GET — returns active campaigns for a business (for display rotation)
export async function GET(req: Request) {
  try {
    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    const searchParams = qp.params
    const business_id = searchParams.get('business_id')
    if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })
    const today = new Date().toISOString().slice(0, 10)
    const { data, error } = await supabaseAdmin.from('ad_campaigns')
      .select('id, ad_title, ad_body, ad_image_url, advertiser_name')
      .eq('business_id', business_id)
      .eq('status', 'active')
      .or(`start_date.is.null,start_date.lte.${today}`)
      .or(`end_date.is.null,end_date.gte.${today}`)
      .limit(10)
    // FIX-SWEEP-A P13 — a failed read is not "no campaigns".
    if (error) {
      console.error('[ad-impressions GET] campaigns read failed:', error.message)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    return NextResponse.json({ campaigns: data ?? [] })
  } catch (err) {
    console.error('[ad-impressions GET] error', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
