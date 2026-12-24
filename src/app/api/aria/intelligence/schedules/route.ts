export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { trackUsage } from '@/lib/track-usage'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'
import { normalizeFrequency, isDeliverableSchedule, readDeliverableSpec } from '@/lib/reports/schedule-due'

// M21 — a new scheduled report. The handler keeps its own messages.
const CreateScheduleBody = z.object({
  name: z.string().nullish(),
  // LIVE-REPAIR-2 — what the two deliverable surfaces have always sent (see _POST).
  label: z.string().nullish(),
  frequency: z.string().nullish(),
  deliverable_spec: z.unknown(),
  report_type: z.string().nullish(),
  send_at_hour: zNumeric.nullish(),
  send_on_days: z.array(z.unknown()).nullish(),
  recipients: z.array(z.unknown()).nullish(),
}).passthrough()

// M21 — switch one schedule on or off. The handler keeps its own 'id required'.
const ToggleScheduleBody = z.object({
  id: z.string().nullish(),
  is_active: zFlag.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ schedules: [] }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ schedules: [] })
  const { data } = await supabaseAdmin.from('aria_scheduled_reports')
    .select('*').eq('business_id', bid).order('created_at', { ascending: false })
  return NextResponse.json({ schedules: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, CreateScheduleBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  // LIVE-REPAIR-2 — "Schedule this" on a deliverable (the Made-for-you room and the classic Ask
  // page) sends `label`, `frequency` and `deliverable_spec`. This handler read `name` only, so it
  // answered 'name required' to every one of them and no deliverable schedule was ever saved.
  // `label` is now accepted as the name, and the two fields the senders need are stored.
  const name = (body.name ?? body.label ?? '').trim()
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 })
  const frequency = normalizeFrequency(body.frequency)
  const deliverableSpec = isDeliverableSchedule(body.report_type) ? readDeliverableSpec(body.deliverable_spec) : null
  if (isDeliverableSchedule(body.report_type) && !deliverableSpec) {
    // A deliverable with no task could never produce anything — refuse it rather than store a
    // schedule that looks saved and silently never sends.
    return NextResponse.json({ error: 'deliverable_spec.task_prompt required' }, { status: 400 })
  }
  const recipients = (body.recipients ?? []).filter(Boolean)
  if (recipients.length === 0) return NextResponse.json({ error: 'At least one recipient required' }, { status: 400 })

  const { data, error } = await supabaseAdmin.from('aria_scheduled_reports').insert({
    business_id: bid,
    name,
    report_type: body.report_type ?? 'daily_summary',
    send_at_hour: Number(body.send_at_hour) || 18,
    send_on_days: Array.isArray(body.send_on_days) ? body.send_on_days : [1,2,3,4,5,6,7],
    recipients,
    // Omitted when absent so the column defaults ('daily', null) apply exactly as before.
    ...(frequency ? { frequency } : {}),
    ...(deliverableSpec ? { deliverable_spec: deliverableSpec } : {}),
  }).select('*').single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // MS14 PHASE 3 — meter the routine count the limit is about. Placed AFTER the error check so
  // a failed insert is never counted as a routine (fire-and-forget, counts only — the schedule's
  // name and recipients are deliberately not sent).
  trackUsage({ business_id: bid, event_type: 'routine_created' })

  return NextResponse.json({ schedule: data })
}

async function _PATCH(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ToggleScheduleBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  must(await supabaseAdmin.from('aria_scheduled_reports').update({ is_active: body.is_active }).eq('id', body.id).eq('business_id', bid), 'aria_scheduled_reports update')
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('aria/intelligence/schedules:GET', _GET)
export const POST = withBusinessContext('aria/intelligence/schedules:POST', _POST)
export const PATCH = withBusinessContext('aria/intelligence/schedules:PATCH', _PATCH)
