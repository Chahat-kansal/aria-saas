export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { generateRosterDraft } from '@/lib/aria/agents/rostering-agent'
import { hydrateShiftCosts } from '@/lib/staff/roster'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — the week to draft a roster for, and an optional outlet. The handler keeps its own messages.
const AiDraftBody = z.object({
  week_start: z.string().nullish(),
  outlet_id: zId.nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateBody(req, AiDraftBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  const draft = await generateRosterDraft(bid, weekStart, body.outlet_id ? String(body.outlet_id) : null)
  const shifts = await hydrateShiftCosts(draft.shifts, bid)
  return NextResponse.json({ shifts, reasoning: draft.reasoning, cost_cents: draft.cost_cents, conflicts: draft.conflicts })
}

export const POST = withErrorCapture('staff/roster/ai-draft', _POST)
