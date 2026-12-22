export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { campaignStatus } from '@/lib/marketing/campaign-status'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ page: z.string().optional(), status: z.string().optional(), type: z.string().optional() }).passthrough()

// M21 — a new campaign as the marketing page sends it. The handler keeps its own
// 'name, type, channel, message required'.
const CreateCampaignBody = z.object({
  name: z.string().nullish(),
  type: z.string().nullish(),
  channel: z.string().nullish(),
  target_type: z.string().nullish(),
  target_segment: z.string().nullish(),
  target_tag: z.string().nullish(),
  message: z.string().nullish(),
  subject: z.string().nullish(),
  email_body: z.string().nullish(),
  template_id: zId.nullish(),
  scheduled_at: z.string().nullish(),
  aria_generated: zFlag.nullish(),
  aria_rationale: z.string().nullish(),
}).passthrough()

async function getActiveBid(userId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  return data?.business_id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getActiveBid(user.id)
  if (!bid) return NextResponse.json({ error: 'No active business' }, { status: 400 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const type = searchParams.get('type')
  const status = searchParams.get('status')
  const page = parseInt(searchParams.get('page') ?? '1')
  const limit = 20

  let q = supabaseAdmin.from('campaigns')
    .select('*', { count: 'exact' })
    .eq('business_id', bid)
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1)

  if (type) q = (q as typeof q).eq('type', type)
  if (status === 'draft') q = (q as typeof q).eq('status', 'scheduled').is('scheduled_at', null)
  else if (status) q = (q as typeof q).eq('status', status)

  const { data, count, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ campaigns: (data ?? []).map(c => ({ ...c, status: campaignStatus(c) })), total: count ?? 0 })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getActiveBid(user.id)
  if (!bid) return NextResponse.json({ error: 'No active business' }, { status: 400 })

  const parsed = await validateBody(req, CreateCampaignBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { name, type, channel, target_type, target_segment, target_tag, message, subject, email_body, template_id, scheduled_at, aria_generated, aria_rationale } = body

  if (!name || !type || !channel || !message) {
    return NextResponse.json({ error: 'name, type, channel, message required' }, { status: 400 })
  }

  const { data: campaign, error } = await supabaseAdmin.from('campaigns').insert({
    business_id: bid,
    name, type, channel,
    target_type: target_type ?? 'manual',
    target_segment: target_segment ?? null,
    target_tag: target_tag ?? null,
    message, subject: subject ?? null,
    email_body: email_body ?? null,
    template_id: template_id ?? null,
    scheduled_at: scheduled_at ?? null,
    // BROKEN-WRITES-1 (B12) — campaigns.status allows scheduled | sent | completed | active. 'draft' was refused,
    // so "Send now" could never save. Not sent yet = 'scheduled' with no scheduled_at (see campaignStatus).
    status: 'scheduled',
    aria_generated: aria_generated ?? false,
    aria_rationale: aria_rationale ?? null,
  }).select().maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ campaign })
}

export const GET  = withErrorCapture('marketing/campaigns', _GET)
export const POST = withErrorCapture('marketing/campaigns', _POST)
