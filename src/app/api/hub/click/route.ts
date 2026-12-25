export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody } from '@/lib/api/validate'

// M21 — one tap on a public hub page. A bad body keeps the route's own 400 message.
const HubClickBody = z.object({
  business_id: z.string().nullish(),
  target: z.string().nullish(),
  visitor_id: z.string().nullish(),
  referrer: z.string().nullish(),
}).passthrough()

const TARGETS = new Set(['hub_view', 'loyalty', 'booking', 'community', 'review', 'website', 'order'])

async function _POST(req: Request) {
  const bodyParsed = await parseBody(req, HubClickBody)
  if (!bodyParsed.ok) {
    return NextResponse.json({ error: 'business_id and valid target required' }, { status: 400 })
  }
  const body = bodyParsed.data
  if (!body.business_id || !body.target || !TARGETS.has(body.target)) {
    return NextResponse.json({ error: 'business_id and valid target required' }, { status: 400 })
  }
  noted(await supabaseAdmin.from('customer_hub_clicks').insert({
    business_id: body.business_id,
    target: body.target,
    visitor_id: (body.visitor_id ?? '').toString().slice(0, 64) || null,
    referrer: (body.referrer ?? '').toString().slice(0, 300) || null,
    user_agent: (req.headers.get('user-agent') ?? '').slice(0, 300) || null,
  }), 'customer_hub_clicks insert')
  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('hub/click', _POST)
