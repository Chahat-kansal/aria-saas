export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zNumeric, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — a new billable service as the invoices page sends it. The handler keeps its own
// 'business_id and name required'.
const CreateServiceBody = z.object({
  business_id: z.string().nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  unit_price: zNumeric.nullish(),
  gst_applicable: zFlag.nullish(),
  recurring: zFlag.nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data, error } = await supabaseAdmin
    .from('billable_services')
    .select('*')
    .eq('business_id', business_id)
    .order('name')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ services: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, CreateServiceBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { business_id, name, description, unit_price, gst_applicable, recurring } = body
  if (!business_id || !name?.trim()) return NextResponse.json({ error: 'business_id and name required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data, error } = await supabaseAdmin.from('billable_services').insert({
    business_id,
    name: name.trim(),
    description: description?.trim() || null,
    unit_price: Number(unit_price) || 0,
    gst_applicable: gst_applicable !== false,
    recurring: recurring === true,
    active: true,
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ service: data }, { status: 201 })
}

export const GET  = withErrorCapture('services', _GET)
export const POST = withErrorCapture('services', _POST)
