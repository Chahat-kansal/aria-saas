export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody, zNumeric } from '@/lib/api/validate'

// M21 — updating a supplier negotiation brief: its status, the outcome notes and the saving achieved.
// The handler keeps its own messages.
const NegotiationBriefPatchBody = z.object({
  status: z.string().nullish(),
  outcome_notes: z.string().nullish(),
  actual_saving_achieved: zNumeric.nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // An unreadable body has always been answered 'Body required'. parseBody keeps that; a
  // mis-shaped body gets the same answer.
  const parsed = await parseBody(req, NegotiationBriefPatchBody)
  if (!parsed.ok) return NextResponse.json({ error: 'Body required' }, { status: 400 })
  const body = parsed.data

  const validStatuses = ['pending', 'in_progress', 'won', 'lost', 'deferred']
  if (body.status && !validStatuses.includes(body.status)) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}
  if (body.status) updates.status = body.status
  if (body.outcome_notes != null) updates.outcome_notes = body.outcome_notes
  if (body.actual_saving_achieved != null) {
    const saving = Number(body.actual_saving_achieved)
    if (!Number.isFinite(saving) || saving < 0) return NextResponse.json({ error: 'The saving must be zero or more' }, { status: 400 })
    updates.actual_saving_achieved = saving
  }
  if (!Object.keys(updates).length) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 })

  const { error } = await supabaseAdmin
    .from('supplier_negotiation_briefs')
    .update(updates)
    .eq('id', params.id)
    .eq('business_id', biz.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('agents/negotiation/briefs/[id]', _PATCH)
