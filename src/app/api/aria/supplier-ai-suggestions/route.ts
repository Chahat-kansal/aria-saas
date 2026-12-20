export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { userCanUseBusiness } from '@/lib/auth/get-bid'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — accept or dismiss one suggestion. `accepted` is stored as sent; the handler keeps its
// own 'id required'.
const SuggestionPatchBody = z.object({
  id: z.string().nullish(),
  accepted: zFlag.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const requestedBid = searchParams.get('business_id')
  const bid = requestedBid ?? await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — the read below is on the ADMIN client; a caller-supplied
  // business_id returned any business's supplier suggestions. It must be one this user can use.
  if (requestedBid && !(await userCanUseBusiness(user.id, requestedBid))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await supabaseAdmin
    .from('supplier_ai_suggestions')
    .select('*')
    .eq('business_id', bid)
    .is('accepted', null)
    .gte('created_at', since)
    .order('stock_days_remaining', { ascending: true })
    .limit(8)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ suggestions: data ?? [] })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, SuggestionPatchBody)
  if ('error' in parsed) return parsed.error
  const { id, accepted } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // SECURITY-CRITICAL-4 (Tier 2) — was a raw id update via supabaseAdmin (no RLS backstop), zero
  // ownership check, unlike this file's own GET. Fetch the suggestion's business_id first and
  // verify it belongs to the caller before accepting/rejecting it.
  const { data: suggestion } = await supabaseAdmin.from('supplier_ai_suggestions').select('business_id').eq('id', id).maybeSingle()
  if (!suggestion) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', suggestion.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { error } = await supabaseAdmin
    .from('supplier_ai_suggestions')
    .update({ accepted })
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('aria/supplier-ai-suggestions', _GET)
export const PATCH = withErrorCapture('aria/supplier-ai-suggestions', _PATCH)
