export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — marking one super obligation paid, with the amount paid. Both are optional; the handler fills the default status.
const SuperPaidBody = z.object({
  status: z.string().nullish(),
  payment_amount: zNumeric.nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const { data: obligations, error } = await supabaseAdmin
    .from('super_obligations')
    .select('*')
    .eq('business_id', biz.id)
    .order('period_end', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ obligations: obligations ?? [] })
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

  // An unreadable body has always been answered with 'Body required'. parseBody keeps that reply;
  // a mis-shaped body gets the same one.
  const parsed = await parseBody(req, SuperPaidBody)
  if (!parsed.ok) return NextResponse.json({ error: 'Body required' }, { status: 400 })
  const body = parsed.data

  const { error } = await supabaseAdmin
    .from('super_obligations')
    .update({
      status: body.status ?? 'paid',
      paid_at: new Date().toISOString(),
      // payment_amount has no column: the amount owed (super_amount_owed) is what is marked paid.
    })
    .eq('id', id)
    .eq('business_id', biz.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('agents/bas/super', _GET)
export const PATCH = withErrorCapture('agents/bas/super', _PATCH)
