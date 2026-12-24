export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { BasAgent, getCurrentQuarter } from '@/lib/agents/bas-agent'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — an optional BAS period. With no body (how the dashboard calls it) the current quarter is used.
const BasDraftBody = z.object({
  period_start: z.string().nullish(),
  period_end: z.string().nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id, timezone').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const { data: drafts, error } = await supabaseAdmin
    .from('bas_drafts')
    .select('*')
    .eq('business_id', biz.id)
    .order('period_end', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // FIX-HONESTY-1 — the page used to label `drafts[0]` (the latest STORED draft) as "Current Quarter",
  // so an April–June draft was shown as current in December. The server now says which quarter is
  // current, by the venue's local calendar, and the page matches a draft to it (additive field).
  const q = getCurrentQuarter(new Date(), (biz as { timezone?: string | null }).timezone ?? null)
  const ymd = (d: Date) => d.toISOString().slice(0, 10)
  return NextResponse.json({
    drafts: (drafts ?? []).map(d => ({ ...d, lodged_at: d.status === 'lodged' ? d.submitted_at : null })), // the column is submitted_at
    current_quarter: { quarter: q.quarter, period_start: ymd(q.period_start), period_end: ymd(q.period_end), due_date: ymd(q.due_date) },
  })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id, timezone').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, BasDraftBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  let periodStart: Date
  let periodEnd: Date

  if (body?.period_start && body?.period_end) {
    periodStart = new Date(body.period_start)
    periodEnd = new Date(body.period_end)
  } else {
    const q = getCurrentQuarter(new Date(), (biz as { timezone?: string | null }).timezone ?? null)
    periodStart = q.period_start
    periodEnd = q.period_end
  }

  const agent = new BasAgent(supabase)
  await agent.generateBasDraft(biz.id, periodStart, periodEnd)

  const { data: draft } = await supabaseAdmin
    .from('bas_drafts')
    .select('*')
    .eq('business_id', biz.id)
    .eq('period_start', periodStart.toISOString().slice(0, 10))
    .maybeSingle()

  return NextResponse.json({ ok: true, draft })
}

export const GET = withErrorCapture('agents/bas/draft', _GET)
export const POST = withErrorCapture('agents/bas/draft', _POST)
