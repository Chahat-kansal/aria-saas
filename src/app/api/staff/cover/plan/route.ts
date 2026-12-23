export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60
/** TEAM-3 — someone is away for a few days: each shift they had, and who is free for it. READ-ONLY; putting someone on is POST /api/staff/cover. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { coverPlan } from '@/lib/staff/cover-plan'

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), Query = z.object({ staff_id: z.string().max(40).optional(), from: ymd, to: ymd }).passthrough()
async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const bid = g.actor.businessId, who = qp.params.get('staff_id'), from = qp.params.get('from'), to = qp.params.get('to')
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name').eq('business_id', bid).eq('status', 'active').order('first_name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const team = ((data ?? []) as Array<{ id: string; first_name: string; last_name: string | null }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim() }))
  if (!who || !from || !to) return NextResponse.json({ team, plan: null })
  if (to < from) return NextResponse.json({ error: 'The last day is before the first.' }, { status: 400 })
  return NextResponse.json({ team, plan: await coverPlan(bid, who, from, to) })
}
export const GET = withErrorCapture('staff/cover/plan', _GET)
