export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { plivoProvider } from '@/lib/voice/telephony/plivo'
import { placeApprovedCall } from '@/lib/voice/telephony/outbound'
import { publicOrigin } from '@/lib/voice/telephony/webhook'
import { logVoiceCall } from '@/lib/voice/log'

/**
 * VOICE-1 PHASE 4 — POST /api/voice/calls/:id/place. Owner-authenticated. Dials ONLY an APPROVED
 * voice_outbound_call decision of this business, once (atomic claim). Inert without Plivo keys (503).
 */
export const POST = withBusinessContext('voice/calls/place', async (req: Request, ctx: { params?: { id?: string } }, { businessId }) => {
  const id = ctx?.params?.id ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const rl = await limit('voice:place:' + businessId, { requests: 10, window: '1 h', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const t0 = Date.now()
  const origin = publicOrigin(req)
  const r = await placeApprovedCall({
    businessId,
    decisionId: id,
    provider: plivoProvider(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN),
    from: process.env.PLIVO_FROM_NUMBER,
    answerUrlFor: d => origin + '/api/voice/plivo/outbound-answer?d=' + d,
  })
  if (r.ok || r.status === 502) {
    await logVoiceCall({ businessId, provider: 'plivo', kind: 'call', model: 'plivo-voice', latencyMs: Date.now() - t0, success: r.ok, costMicros: null, summary: 'outbound call', error: r.ok ? null : r.error })
  }
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ placed: true, request_id: r.requestId })
})
