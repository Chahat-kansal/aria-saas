export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — early pay, the owner's side: the switch and limits, each request with its effect on this week's cash, and what is still to come off a pay. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { teamGate } from '@/lib/staff/team-actor'
import { ownerView, saveEarlyPaySettings } from '@/lib/staff/early-pay-store'

async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  return NextResponse.json(await ownerView(g.actor.businessId))
}

const Body = z.object({
  on: z.boolean().optional(), share_pct: z.number().min(1).max(100).optional(), max_request_cents: z.number().int().positive().nullable().optional(), max_period_cents: z.number().int().positive().nullable().optional(),
  blackout_days: z.number().int().min(0).max(14).optional(), auto_approve: z.boolean().optional(), pay_day_anchor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  pay_every_days: z.union([z.literal(7), z.literal(14), z.literal(28)]).nullable().optional(), tips_split: z.enum(['by_hours']).nullable().optional(),
})
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const logged = await logAuditEvent(supabaseAdmin, { businessId: g.actor.businessId, userId: g.actor.userId, action: 'team.early_pay_settings', resourceType: 'early_pay', request: req, metadata: parsed.data })
  if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so it was not changed. Try again.' }, { status: 500 })
  return NextResponse.json({ ok: true, settings: await saveEarlyPaySettings(g.actor.businessId, parsed.data) })
}
export const GET = withErrorCapture('staff/early-pay', _GET)
export const PUT = withErrorCapture('staff/early-pay', _PUT)
