export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zNumeric, zFlag } from '@/lib/api/validate'
import { patchToColumns } from '../columns'

// M21 — changes to a scheduled report. Only the fields named here are ever written; the handler
// copies across the ones that are present.
const UpdateScheduledReportBody = z.object({
  is_active: zFlag.nullish(),
  label: z.string().nullish(),
  recipients: z.unknown(),
  hour_aest: zNumeric.nullish(),
  day_of_week: zNumeric.nullish(),
  day_of_month: zNumeric.nullish(),
  include_share_link: zFlag.nullish(),
}).passthrough()

async function verifyOwnership(reportId: string, userId: string) {
  const { data: report } = await supabaseAdmin
    .from('scheduled_pdf_reports').select('id, business_id')
    .eq('id', reportId).maybeSingle()
  if (!report) return null

  const supabase = createServerSupabaseClient()
  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', report.business_id as string).eq('user_id', userId).maybeSingle()
  return biz ? report : null
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const report = await verifyOwnership(params.id, user.id)
  if (!report) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, UpdateScheduledReportBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  // LIVE-REPAIR-3 C3 — hour_aest is written to the real column, send_hour_aest.
  const updates = patchToColumns(body as Record<string, unknown>)

  const { error: updErr } = await supabaseAdmin.from('scheduled_pdf_reports').update(updates).eq('id', params.id)
  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const report = await verifyOwnership(params.id, user.id)
  if (!report) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // LIVE-REPAIR-3 — the delete's error was discarded, so a failed delete still returned ok.
  const { error: delErr } = await supabaseAdmin.from('scheduled_pdf_reports').delete().eq('id', params.id)
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('scheduled-reports/[id]', _PATCH)
export const DELETE = withErrorCapture('scheduled-reports/[id]', _DELETE)
