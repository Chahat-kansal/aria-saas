export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag, validateQuery } from '@/lib/api/validate'
import { SCHEDULED_REPORT_SELECT, rowToApi, pagesToPagePath } from './columns'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — a scheduled PDF report as both forms send it: the day and hour are real numbers, the
// recipients and pages are lists the handler stores. The handler keeps its own messages.
const ScheduledReportBody = z.object({
  business_id: z.string().nullish(),
  label: z.string().nullish(),
  frequency: z.string().nullish(),
  day_of_week: z.number().nullish(),
  day_of_month: z.number().nullish(),
  hour_aest: z.number().nullish(),
  recipients: z.array(z.unknown()).nullish(),
  pages_allowed: z.array(z.unknown()).nullish(),
  include_share_link: zFlag.nullish(),
}).passthrough()

function computeNextSend(freq: string, dayOfWeek: number | null, dayOfMonth: number | null, hourAest: number): Date {
  const now = new Date()
  const hourUtc = (hourAest - 10 + 24) % 24

  if (freq === 'daily') {
    const next = new Date(now)
    next.setUTCHours(hourUtc, 0, 0, 0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1)
    return next
  }
  if (freq === 'weekly' && dayOfWeek !== null) {
    const next = new Date(now)
    next.setUTCHours(hourUtc, 0, 0, 0)
    const daysUntil = (dayOfWeek - now.getUTCDay() + 7) % 7 || 7
    next.setUTCDate(next.getUTCDate() + daysUntil)
    return next
  }
  if (freq === 'monthly' && dayOfMonth !== null) {
    const next = new Date(now)
    next.setUTCDate(Math.min(dayOfMonth, 28))
    next.setUTCHours(hourUtc, 0, 0, 0)
    if (next <= now) next.setUTCMonth(next.getUTCMonth() + 1)
    return next
  }
  return now
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // LIVE-REPAIR-3 C3 — real columns are send_hour_aest/page_path; rowToApi keeps the response shape.
  const { data: reports, error: listErr } = await supabaseAdmin
    .from('scheduled_pdf_reports')
    .select(SCHEDULED_REPORT_SELECT)
    .eq('business_id', business_id)
    .order('created_at', { ascending: false })
  if (listErr) return NextResponse.json({ error: listErr.message }, { status: 500 })

  return NextResponse.json({ reports: (reports ?? []).map(r => rowToApi(r as Record<string, unknown>)) })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, ScheduledReportBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const { business_id, label, frequency, recipients } = body
  if (!business_id || !label || !frequency || !recipients?.length) {
    return NextResponse.json({ error: 'business_id, label, frequency, and recipients required' }, { status: 400 })
  }

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const hourAest = body.hour_aest ?? 8
  const dayOfWeek = body.day_of_week ?? null
  const dayOfMonth = body.day_of_month ?? null
  const next_send_at = computeNextSend(frequency, dayOfWeek, dayOfMonth, hourAest)

  const { data: report, error: insertErr } = await supabaseAdmin
    .from('scheduled_pdf_reports')
    .insert({
      business_id, label, frequency,
      created_by: user.id,
      day_of_week: dayOfWeek, day_of_month: dayOfMonth,
      // LIVE-REPAIR-3 C3 — the table's columns are send_hour_aest + page_path (see ./columns).
      send_hour_aest: hourAest,
      recipients: body.recipients,
      page_path: pagesToPagePath(body.pages_allowed),
      include_share_link: body.include_share_link ?? true,
      is_active: true,
      next_send_at: next_send_at.toISOString(),
    })
    .select('id, next_send_at').single()

  if (insertErr || !report) {
    return NextResponse.json({ error: insertErr?.message ?? 'Failed to create report' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, id: report.id, next_send_at: report.next_send_at })
}

export const GET = withErrorCapture('scheduled-reports', _GET)
export const POST = withErrorCapture('scheduled-reports', _POST)
