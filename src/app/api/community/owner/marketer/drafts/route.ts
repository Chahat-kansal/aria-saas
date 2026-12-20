export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveOwnerBusinessId as getBid } from '@/lib/community/resolveOwnerBusinessId'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 B6 — owner edits a marketing draft. Channel/type/status values are checked by the handler.
const DraftPatchBody = z.object({
  id: zId.nullish(),
  draft_title: z.union([z.string(), z.number()]).nullish(),
  draft_body: z.union([z.string(), z.number()]).nullish(),
  draft_hashtags: z.array(z.string()).nullish(),
  channels: z.array(z.string()).nullish(),
  suggested_for_at: z.string().nullish(),
  post_type: z.string().nullish(),
  status: z.string().nullish(),
}).passthrough()

const VALID_TYPES = new Set(['update', 'offer', 'new_stock', 'event', 'story'])
const VALID_CHANNELS = new Set(['community', 'instagram', 'facebook', 'google_business'])
const VALID_STATUS = new Set(['proposed', 'approved', 'rejected', 'posted'])


// PATCH — edit a single draft (title/body/hashtags/channels/timing) and/or change status
async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const bodyParse = await validateOptionalBody(req, DraftPatchBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as {
    id?: string
    draft_title?: string | null
    draft_body?: string
    draft_hashtags?: string[]
    channels?: string[]
    suggested_for_at?: string | null
    post_type?: string
    status?: string
  }
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.draft_title !== undefined) patch.draft_title = body.draft_title ? String(body.draft_title).slice(0, 200) : null
  if (body.draft_body !== undefined) patch.draft_body = String(body.draft_body).slice(0, 4000)
  if (Array.isArray(body.draft_hashtags)) patch.draft_hashtags = body.draft_hashtags.slice(0, 8)
  if (Array.isArray(body.channels)) {
    const c = body.channels.filter(c => VALID_CHANNELS.has(c))
    if (c.length === 0) return NextResponse.json({ error: 'Pick at least one channel.' }, { status: 400 })
    patch.channels = c
  }
  if (body.suggested_for_at !== undefined) patch.suggested_for_at = body.suggested_for_at
  if (body.post_type !== undefined && VALID_TYPES.has(body.post_type)) patch.post_type = body.post_type
  if (body.status !== undefined && VALID_STATUS.has(body.status)) patch.status = body.status

  if (Object.keys(patch).length === 1) return NextResponse.json({ error: 'No changes' }, { status: 400 })

  const { error } = await supabaseAdmin.from('aria_marketing_drafts').update(patch).eq('id', body.id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// DELETE — remove a draft
async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  // FIX-SWEEP-A P13 (RULE 7) — check only (same delete, same scope): a rejected delete reported ok.
  const { error } = await supabaseAdmin.from('aria_marketing_drafts').delete().eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH  = withErrorCapture('community/owner/marketer/drafts', _PATCH)
export const DELETE = withErrorCapture('community/owner/marketer/drafts', _DELETE)
