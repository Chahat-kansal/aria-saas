export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { proposeOutboundCall, listOutboundCalls } from '@/lib/voice/telephony/outbound'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// proposeOutboundCall() validates every field itself and answers with its own 400 message.
const CallBody = z.object({ to: z.unknown().optional(), script: z.unknown().optional(), purpose: z.unknown().optional() }).passthrough()

/**
 * VOICE-1 PHASE 4 — outbound calls, owner-authenticated.
 *   GET  → this business's proposed / approved / placed calls (numbers masked).
 *   POST { to, script, purpose? } → a PENDING decision. Nothing dials here — see outbound.ts.
 */
export const GET = withBusinessContext('voice/calls', async (_req: Request, _ctx, { businessId }) => {
  try {
    return NextResponse.json({ calls: await listOutboundCalls(businessId) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not list calls' }, { status: 500 })
  }
})

export const POST = withBusinessContext('voice/calls', async (req: Request, _ctx, { businessId }) => {
  const parsed = await validateOptionalBody(req, CallBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const r = await proposeOutboundCall({ businessId, to: body.to, script: body.script, purpose: body.purpose, talk: body.talk === true })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ decision_id: r.id, status: 'pending', note: 'Queued for your approval in Decisions. Nothing has been dialled.' })
})
