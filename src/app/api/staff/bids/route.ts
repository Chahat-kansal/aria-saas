export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { bidsFor } from '@/lib/staff/open-rules-store'
import { requireOwner } from '@/lib/staff/owner-only'
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * TEAM-2 — the owner's side of open shifts. GET ?id= is who has asked for one shift, with what each costs and anything to
 * look at. GET with no id is the skills and who has them. POST adds a skill, or says a person has it or not.
 * Choosing someone is the existing yes on their request (api/staff/swap/[id]).
 */
const Query = z.object({ id: z.string().max(40).optional() }).passthrough()
const Body = z.object({ skill: z.string().trim().min(1).max(60).nullish(), staff_id: z.string().max(40).nullish(), skill_id: z.string().max(40).nullish(), has: z.boolean().nullish() }).passthrough()

async function _GET(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const id = qp.params.get('id')
  if (id) { const r = await bidsFor(o.business_id, id); return r ? NextResponse.json(r) : NextResponse.json({ error: 'That open shift has already been filled or removed.' }, { status: 404 }) }
  const [skills, staff] = await Promise.all([
    supabaseAdmin.from('staff_skills').select('id,name').eq('business_id', o.business_id).order('name'),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,staff_member_skills(skill_id)').eq('business_id', o.business_id).eq('status', 'active').order('first_name'),
  ])
  if (skills.error) return NextResponse.json({ error: skills.error.message }, { status: 500 })
  if (staff.error) return NextResponse.json({ error: staff.error.message }, { status: 500 })
  return NextResponse.json({ skills: skills.data ?? [], people: ((staff.data ?? []) as unknown as Array<{ id: string; first_name: string; last_name: string | null; staff_member_skills: Array<{ skill_id: string }> | null }>).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name ?? ''}`.trim(), skills: (p.staff_member_skills ?? []).map(k => k.skill_id) })) })
}
async function _POST(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.skill) {
    const { error } = await supabaseAdmin.from('staff_skills').insert({ business_id: o.business_id, name: b.skill })
    return error ? NextResponse.json({ error: error.code === '23505' ? 'You already have that one.' : error.message }, { status: error.code === '23505' ? 409 : 500 }) : NextResponse.json({ ok: true }, { status: 201 })
  }
  if (!b.staff_id || !b.skill_id) return NextResponse.json({ error: 'Pick a person and a skill.' }, { status: 400 })
  // Both must be this business's own.
  const [p, k] = await Promise.all([supabaseAdmin.from('staff_members').select('id').eq('id', b.staff_id).eq('business_id', o.business_id).maybeSingle(), supabaseAdmin.from('staff_skills').select('id').eq('id', b.skill_id).eq('business_id', o.business_id).maybeSingle()])
  if (p.error || k.error) return NextResponse.json({ error: (p.error ?? k.error)!.message }, { status: 500 })
  if (!p.data || !k.data) return NextResponse.json({ error: 'That was not found.' }, { status: 404 })
  const { error } = b.has ? await supabaseAdmin.from('staff_member_skills').upsert({ staff_member_id: b.staff_id, skill_id: b.skill_id, certified_at: new Date().toISOString() }, { onConflict: 'staff_member_id,skill_id', ignoreDuplicates: true })
    : await supabaseAdmin.from('staff_member_skills').delete().eq('staff_member_id', b.staff_id).eq('skill_id', b.skill_id)
  return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/bids', _GET)
export const POST = withErrorCapture('staff/bids', _POST)
