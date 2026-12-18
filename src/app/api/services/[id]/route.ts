export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zNumeric } from '@/lib/api/validate'

// M21 — the billable-service fields an owner may change. Only the keys actually sent are written.
const UpdateServiceBody = z.object({
  name: z.string().nullish(),
  description: z.string().nullish(),
  unit_price: zNumeric.nullish(),
  gst_applicable: zFlag.nullish(),
  recurring: zFlag.nullish(),
  active: zFlag.nullish(),
}).passthrough()

type Params = { params: { id: string } }

async function _PATCH(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: svc } = await supabaseAdmin.from('billable_services').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!svc) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', svc.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, UpdateServiceBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const allowed = ['name', 'description', 'unit_price', 'gst_applicable', 'recurring', 'active']
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const k of allowed) if (k in body) update[k] = body[k]

  const { data, error } = await supabaseAdmin.from('billable_services').update(update).eq('id', params.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ service: data })
}

export const PATCH = withErrorCapture('services/[id]', _PATCH)
