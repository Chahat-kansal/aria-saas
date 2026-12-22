export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — how the owner resolved an expense anomaly. The handler keeps its own 'Body required'
// and 'Invalid status'.
const AnomalyPatchBody = z.object({
  status: z.string().nullish(),
  explanation: z.string().nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const { data: anomalies, error } = await supabaseAdmin
    .from('expense_anomalies')
    .select('*')
    .eq('business_id', biz.id)
    .eq('status', 'open')
    .order('deviation_pct', { ascending: false })
    .limit(50)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ anomalies: anomalies ?? [] })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // An unreadable body has always been answered with 'Body required'. parseBody keeps that;
  // a mis-shaped body gets the same answer.
  const parsed = await parseBody(req, AnomalyPatchBody)
  if (!parsed.ok) return NextResponse.json({ error: 'Body required' }, { status: 400 })
  const body = parsed.data

  const validStatuses = ['explained', 'error', 'accepted']
  if (body.status && !validStatuses.includes(body.status)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 })

  // The owner's note is kept with the possible causes: there is no column of its own for it.
  let causes: string | undefined
  if (body.explanation) {
    const { data: row, error: rowErr } = await supabaseAdmin.from('expense_anomalies').select('possible_causes').eq('id', id).eq('business_id', biz.id).maybeSingle()
    if (rowErr) return NextResponse.json({ error: rowErr.message }, { status: 500 })
    causes = [row?.possible_causes, 'Owner: ' + body.explanation].filter(Boolean).join('\n')
  }

  const { error } = await supabaseAdmin
    .from('expense_anomalies')
    .update({
      status: body.status ?? 'explained',
      ...(causes ? { possible_causes: causes } : {}),
    })
    .eq('id', id)
    .eq('business_id', biz.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('agents/reconciliation/anomalies', _GET)
export const PATCH = withErrorCapture('agents/reconciliation/anomalies', _PATCH)
