export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — the staff member's answer to a labour suggestion. The handler keeps its own
// 'staff_response required' and 'Invalid staff_response'.
const LabourActionPatchBody = z.object({
  staff_response: z.string().nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const { data: actions, error } = await supabaseAdmin
    .from('labour_optimisation_actions')
    .select('id,action_type,target_date,target_hour_start,target_hour_end,message_sent,reasoning,staff_response,labour_cost_saving,executed_at:created_at,staff_member_id')
    .eq('business_id', biz.id)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // staff_member_id has no foreign key, so the names cannot be embedded.
  const staffIds = [...new Set((actions ?? []).map(a => a.staff_member_id).filter(Boolean))] as string[]
  const { data: people, error: peopleErr } = staffIds.length
    ? await supabaseAdmin.from('staff_members').select('id,first_name,last_name').eq('business_id', biz.id).in('id', staffIds)
    : { data: [], error: null }
  if (peopleErr) console.error('[labour/actions] staff names read failed:', peopleErr.message)
  const nameOf = new Map((people ?? []).map(p => [p.id as string, { first_name: p.first_name as string, last_name: p.last_name as string }]))
  const list = (actions ?? []).map(a => ({ ...a, staff_members: nameOf.get(a.staff_member_id as string) ?? null }))
  const pending = list.filter(a => a.staff_response === 'pending')
  const accepted = list.filter(a => a.staff_response === 'accepted')
  const declined = list.filter(a => a.staff_response === 'declined')
  const totalSavings = accepted.reduce((s, a) => s + Number(a.labour_cost_saving ?? 0), 0)

  return NextResponse.json({
    actions: list,
    pending_responses: pending.length,
    accepted_count: accepted.length,
    declined_count: declined.length,
    total_savings_realised: Math.round(totalSavings * 100) / 100,
  })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const parsed = await validateOptionalBody(req, LabourActionPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body?.staff_response) return NextResponse.json({ error: 'staff_response required' }, { status: 400 })
  if (!['accepted', 'declined', 'no_response'].includes(body.staff_response)) {
    return NextResponse.json({ error: 'Invalid staff_response' }, { status: 400 })
  }

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })

  const { error } = await supabaseAdmin
    .from('labour_optimisation_actions')
    .update({ staff_response: body.staff_response })
    .eq('id', id)
    .eq('business_id', biz.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('agents/labour/actions', _GET)
export const PATCH = withErrorCapture('agents/labour/actions', _PATCH)
