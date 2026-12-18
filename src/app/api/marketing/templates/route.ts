export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// LIVE-REPAIR-3 B8 — the insert used to spread the whole body (business_id and is_global were
// overridden, but id / created_at were not). The writable list is the campaign_templates columns
// from src/types/database.types.ts minus id, business_id, created_at and is_global (both forced
// below), so every non-protected column stays writable (RULE 0). Other keys are not written.
const TEMPLATE_FIELDS = [
  'channel', 'email_body', 'email_subject', 'name', 'sms_body', 'type', 'updated_at', 'variables',
] as const
const CampaignTemplateBody = z.object({
  name: z.string().nullish(),
  type: z.string().nullish(),
  channel: z.string().nullish(),
  sms_body: z.string().nullish(),
  email_subject: z.string().nullish(),
  email_body: z.string().nullish(),
  updated_at: z.string().nullish(),
  variables: z.unknown().optional(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: uab } = await supabaseAdmin.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = uab?.business_id

  let q = supabaseAdmin.from('campaign_templates').select('*').eq('is_global', true)
  if (bid) q = supabaseAdmin.from('campaign_templates').select('*').or(`business_id.eq.${bid},is_global.eq.true`)

  const { data } = await q.order('is_global', { ascending: false }).order('created_at', { ascending: false })
  return NextResponse.json({ templates: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: uab } = await supabaseAdmin.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = uab?.business_id
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateBody(req, CampaignTemplateBody)
  if ('error' in parsed) return parsed.error
  const raw = parsed.data as Record<string, unknown>
  const body: Record<string, unknown> = {}
  for (const k of TEMPLATE_FIELDS) if (k in raw) body[k] = raw[k]
  const { data, error } = await supabaseAdmin.from('campaign_templates').insert({
    ...body,
    business_id: bid,
    is_global: false,
  }).select().maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ template: data })
}

export const GET  = withErrorCapture('marketing/templates', _GET)
export const POST = withErrorCapture('marketing/templates', _POST)
