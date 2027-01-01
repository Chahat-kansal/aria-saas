export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { orderFromToken, riderClosed } from '@/lib/cx/rider'
import { recordHandOver } from '@/lib/licence/age-store'

const Body = z.object({ token: z.string().max(120), result: z.string(), reason: z.string().nullish() }).passthrough()

/** M222 — the shop's own driver, at the door. The link they were given is the proof; it works for this one order only. */
async function _POST(req: Request) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const id = orderFromToken(parsed.data.token)
  if (!id) return NextResponse.json({ error: 'This link does not work. Ask the shop for a new one.' }, { status: 403 })
  const { data, error } = await supabaseAdmin.from('pos_online_orders').select('business_id, status, created_at, fulfillment_type').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
  if (!data || riderClosed(data)) return NextResponse.json({ error: 'This delivery is finished.' }, { status: 409 })
  const r = await recordHandOver(data.business_id as string, id, parsed.data, { by: 'the driver' })
  return r.ok ? NextResponse.json({ ok: true, hand: r.hand }) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const POST = withErrorCapture('public/rider-age', _POST)
