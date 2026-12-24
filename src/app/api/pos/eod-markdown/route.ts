export const maxDuration = 30
export const dynamic = 'force-dynamic'
import { must } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// LIVE-REPAIR-5 A4 — PATCH (service role) used `.update(everything but id)`, so a request could
// rewrite business_id or created_at, and its error was never read. Writable = live
// pos_eod_markdown_rules columns (18 Dec 2026) minus id, business_id and created_at.
const EOD_RULE_WRITABLE = ['name', 'trigger_time', 'discount_pct', 'category_id', 'is_active', 'days_of_week'] as const
const EodRulePatchBody = z.object({ id: zId.nullish() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ rules: [] })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ rules: [] })
  const { data } = await supabase.from('pos_eod_markdown_rules').select('*').eq('business_id', bid).order('trigger_time')
  return NextResponse.json({ rules: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const body = await req.json()
  const { data, error } = await supabaseAdmin.from('pos_eod_markdown_rules').insert({
    business_id: bid,
    name: String(body.name ?? 'End of day discount'),
    trigger_time: body.trigger_time ?? '16:00',
    discount_pct: Number(body.discount_pct ?? 50),
    category_id: body.category_id ?? null,
    days_of_week: body.days_of_week ?? [0,1,2,3,4,5,6],
    is_active: true,
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ rule: data }, { status: 201 })
}

async function _PATCH(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, EodRulePatchBody)
  if ('error' in parsed) return parsed.error
  const { id, ...rest } = parsed.data as Record<string, unknown>
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const update: Record<string, unknown> = {}
  for (const k of EOD_RULE_WRITABLE) if (k in rest) update[k] = rest[k]
  if (Object.keys(update).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 })
  const { error } = await supabaseAdmin.from('pos_eod_markdown_rules').update(update).eq('id', id as string).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  const { id } = await req.json()
  must(await supabaseAdmin.from('pos_eod_markdown_rules').delete().eq('id', id).eq('business_id', bid ?? ''), 'pos_eod_markdown_rules delete')
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/eod-markdown', _GET)
export const POST = withBusinessContext('pos/eod-markdown', _POST)
export const PATCH = withBusinessContext('pos/eod-markdown', _PATCH)
export const DELETE = withErrorCapture('pos/eod-markdown', _DELETE)
