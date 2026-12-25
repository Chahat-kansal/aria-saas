export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { generateRosterDraft } from '@/lib/aria/agents/rostering-agent'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — the week to draft a roster for, and an optional outlet. The handler keeps its own messages.
const AiDraftBody = z.object({
  week_start: z.string().nullish(),
  outlet_id: zId.nullish(),
  min_cover: z.number().int().min(1).max(20).nullish(),
  open_holidays: z.array(z.string()).max(14).nullish(),
}).passthrough()

async function _POST(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const parsed = await validateBody(req, AiDraftBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  const draft = await generateRosterDraft(bid, weekStart, body.outlet_id ? String(body.outlet_id) : null, { minCover: body.min_cover ?? undefined, openHolidays: body.open_holidays ?? undefined })
  // ROSTER-ONE — the draft is already priced by the award engine (scheduler-load.ts).
  return NextResponse.json({ shifts: draft.shifts, reasoning: draft.reasoning, cost_cents: draft.cost_cents, conflicts: draft.conflicts, holidays: draft.holidays, forecast: draft.forecast, openings: draft.openings })
}

export const POST = withErrorCapture('staff/roster/ai-draft', _POST)
