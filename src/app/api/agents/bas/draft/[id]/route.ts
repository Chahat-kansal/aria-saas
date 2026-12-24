export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody } from '@/lib/api/validate'

// M21 — moving a BAS draft to a new status, optionally with the lodged time. The handler keeps its own messages.
const BasDraftPatchBody = z.object({
  status: z.string().nullish(),
  lodged_at: z.string().nullish(),
}).passthrough()

async function _GET(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const { data: draft, error } = await supabaseAdmin
    .from('bas_drafts')
    .select('*')
    .eq('id', params.id)
    .eq('business_id', biz.id)
    .maybeSingle()

  if (error || !draft) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Get super obligations for the period
  const { data: superObligations } = await supabaseAdmin
    .from('super_obligations')
    .select('*')
    .eq('business_id', biz.id)
    .eq('period_start', String(draft.period_start))

  return NextResponse.json({ draft: { ...draft, lodged_at: draft.status === 'lodged' ? draft.submitted_at : null }, super_obligations: superObligations ?? [] })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // An unreadable body has always been answered 'Body required'. parseBody keeps that; a
  // mis-shaped body gets the same answer.
  const parsed = await parseBody(req, BasDraftPatchBody)
  if (!parsed.ok) return NextResponse.json({ error: 'Body required' }, { status: 400 })
  const body = parsed.data

  const updates: Record<string, unknown> = {}
  if (body.status) {
    const validStatuses = ['draft', 'reviewed', 'lodged', 'amended']
    if (!validStatuses.includes(body.status)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
    // The live CHECK allows draft / submitted / lodged. 'reviewed' and 'amended' wait for ddl-pack/23; saying
    // 'submitted' in their place would tell an accountant the BAS had gone to the ATO.
    if (body.status === 'reviewed' || body.status === 'amended') return NextResponse.json({ error: 'Marking a BAS as ' + body.status + ' is not switched on yet. Nothing was changed.' }, { status: 409 })
    updates.status = body.status
    if (body.status === 'lodged') updates.submitted_at = body.lodged_at ?? new Date().toISOString()
  }

  const { error } = await supabaseAdmin
    .from('bas_drafts')
    .update(updates)
    .eq('id', params.id)
    .eq('business_id', biz.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('agents/bas/draft/[id]', _GET)
export const PATCH = withErrorCapture('agents/bas/draft/[id]', _PATCH)
