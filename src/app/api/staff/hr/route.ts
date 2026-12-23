export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — one person's award settings, owner only: classification level, whether they serve alcohol, agreed hours, who they
 * report to and which other sites they work at. GET also says what Aria will use as their award minimum today and why, so
 * "unknown" is visible before it costs anything. No pay rate is read or written here.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { patchHr, readHr } from '@/lib/staff/person-hr'
import { loadAwardContext } from '@/lib/staff/roster'
import { AWARD_RULES, classificationOf, personFloor } from '@/lib/staff/award-rules'
import { venueToday } from '@/lib/staff/schedule-week'

const Query = z.object({ staff_member_id: z.string() }).passthrough()

async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const id = qp.params.get('staff_member_id') ?? '', bid = g.actor.businessId
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,employment_type,date_of_birth,start_date,award_classification,custom_fields').eq('id', id).eq('business_id', bid).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const p = data as { first_name: string; employment_type: string | null; date_of_birth: string | null; start_date: string | null; award_classification: string | null; custom_fields: unknown }
  const hr = readHr(p.custom_fields), ctx = await loadAwardContext(bid), today = venueToday(ctx.timezone as string)
  const f = personFloor({ employment_type: p.employment_type, date_of_birth: p.date_of_birth, start_date: p.start_date, award_classification: p.award_classification, serves_alcohol: hr.serves_alcohol }, ctx.awards, today)
  return NextResponse.json({
    first_name: p.first_name, award_classification: p.award_classification, date_of_birth_set: !!p.date_of_birth, age: f.age, hr,
    awards: ctx.awards.map(k => ({ kind: k, name: AWARD_RULES[k].name, url: AWARD_RULES[k].source_url, current_to: AWARD_RULES[k].current_to, levels: AWARD_RULES[k].classifications, chosen: classificationOf(AWARD_RULES[k], p.award_classification)?.id ?? null, floor: f.floor[k] ?? null, junior_liquor_rule: !!AWARD_RULES[k].junior?.adult_if_liquor })),
    award_confirmed: ctx.awards.length === 1, notes: f.notes,
  })
}

const Body = z.object({
  staff_member_id: z.string(), award_classification: z.string().max(40).nullish(), serves_alcohol: z.boolean().nullish(),
  week_hours: z.number().positive().max(38).nullish(), day_hours: z.number().positive().max(12).nullish(), reports_to: z.string().nullish(), outlets: z.array(z.string()).max(20).nullish(),
})

async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId
  const { data: p, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', b.staff_member_id).eq('business_id', bid).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  if (b.reports_to) {
    if (b.reports_to === b.staff_member_id) return NextResponse.json({ error: 'Nobody reports to themselves.' }, { status: 400 })
    const { data: boss, error: bossErr } = await supabaseAdmin.from('staff_members').select('id').eq('id', b.reports_to).eq('business_id', bid).limit(1).maybeSingle()
    if (bossErr) return NextResponse.json({ error: bossErr.message }, { status: 500 })
    if (!boss) return NextResponse.json({ error: 'That manager is not on your team.' }, { status: 400 })
  }
  if (b.award_classification !== undefined) {
    const { error: wErr } = await supabaseAdmin.from('staff_members').update({ award_classification: b.award_classification || null, updated_at: new Date().toISOString() }).eq('id', b.staff_member_id).eq('business_id', bid)
    if (wErr) return NextResponse.json({ error: wErr.message }, { status: 500 })
  }
  const patch: Record<string, unknown> = {}
  for (const k of ['serves_alcohol', 'week_hours', 'day_hours', 'reports_to', 'outlets'] as const) if (b[k] !== undefined) patch[k] = b[k]
  if (Object.keys(patch).length) {
    const r = await patchHr(bid, b.staff_member_id, patch)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  }
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/hr', _GET)
export const PUT = withErrorCapture('staff/hr', _PUT)
