export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { runRoundTrip } from '@/lib/voice/roundtrip'
import { logVoiceCall } from '@/lib/voice/log'

/**
 * VOICE-1 PHASE 5 — POST /api/voice/test. Owner-authenticated. Runs the round trip in
 * roundtrip.ts against the CONNECTED providers and returns both halves' real results. Capped at
 * 10 per hour per business (each run costs a fraction of a cent). Nothing connected → 404.
 */
export const POST = withBusinessContext('voice/test', async (_req: Request, _ctx, { businessId }) => {
  const rl = await limit('voice:test:' + businessId, { requests: 10, window: '1 h', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited', message: 'Try the test again in a little while.' }, { status: 429 })
  const r = await runRoundTrip(process.env, logVoiceCall, businessId)
  if (!r.tts.provider && !r.stt.provider) return NextResponse.json({ error: 'no_provider', ...r }, { status: 404 })
  return NextResponse.json(r)
})
