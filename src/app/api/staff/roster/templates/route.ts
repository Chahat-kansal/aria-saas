export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { ownerRoute } from '@/lib/staff/team-actor'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'

// M21 — a roster saved as a reusable template. The handler keeps its own defaults.
const RosterTemplateBody = z.object({
  name: z.string().nullish(),
  shifts: z.unknown(),
  week_start: z.string().nullish(),
  total_hours: zNumeric.nullish(),
  total_cost_cents: zNumeric.nullish(),
}).passthrough()

async function _GET(_req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied.status === 400 ? NextResponse.json({ templates: [] }) : g.denied
  const { bid } = g
  const { data, error } = await supabaseAdmin.from('pos_roster_templates')
    .select('id,name,week_starting,shifts,total_hours,total_cost_cents,status,created_at')
    .eq('business_id', bid).order('created_at', { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: data ?? [] })
}

async function _POST(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g

  const parsed = await validateBody(req, RosterTemplateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { data, error } = await supabaseAdmin.from('pos_roster_templates').insert({
    business_id: bid,
    name: String(body.name ?? 'Roster template').slice(0, 100),
    week_starting: String(body.week_start ?? new Date().toISOString().slice(0, 10)),
    shifts: body.shifts ?? [],
    total_hours: Number(body.total_hours) || 0,
    total_cost_cents: Number(body.total_cost_cents) || 0,
    status: 'draft',
  }).select('id,name').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ template: data }, { status: 201 })
}

async function _DELETE(req: Request) {
  // Founder, 23 Dec 2026: the business owner only. A till or staff login of the business is refused.
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const { bid } = g
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error } = await supabaseAdmin.from('pos_roster_templates').delete().eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/roster/templates', _GET)
export const POST = withErrorCapture('staff/roster/templates', _POST)
export const DELETE = withErrorCapture('staff/roster/templates', _DELETE)
