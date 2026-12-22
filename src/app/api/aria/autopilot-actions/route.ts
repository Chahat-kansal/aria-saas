export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// PHONE-PASS — four screens (briefing, intelligence, profit leaks) have always reported "the owner acted on this" to this
// address, and it did not exist, so nothing was kept. It is a note in the owner's activity feed (activity_log), not an
// action: nothing here creates, approves or runs anything.
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'

const Body = z.object({
  action_type: z.enum(['briefing_rec_actioned', 'intelligence_action_taken', 'profit_leak_fixed']),
  payload: z.object({ title: z.string().max(300).optional(), category: z.string().max(80).optional(), event_type: z.string().max(80).optional(), verdict: z.string().max(40).optional() }).optional(),
}).passthrough()

const WORDS = { briefing_rec_actioned: 'You acted on a briefing suggestion', intelligence_action_taken: 'You acted on an alert', profit_leak_fixed: 'You fixed a profit leak' } as const

async function _POST(req: Request, _ctx: unknown, { supabase, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { action_type, payload } = parsed.data
  const { error } = await supabase.from('activity_log').insert({
    business_id: businessId, action_type, description: WORDS[action_type] + (payload?.title ? ': ' + payload.title : ''), metadata: payload ?? {},
  })
  if (error) { console.error('[autopilot-actions]', error.message); return NextResponse.json({ error: 'Not recorded' }, { status: 500 }) }
  return NextResponse.json({ ok: true })
}

export const POST = withBusinessContext('aria/autopilot-actions', _POST)
