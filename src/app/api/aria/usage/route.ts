export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { costKind } from '@/lib/aria/ai-usage-month'

// FIX-SAFETY-1 P5 — no consumer in the repo (the page uses /api/aria/usage/breakdown and
// /api/dashboard/ai-usage); fixed anyway, not deleted (RULE 0). Two defects: a NULL cost was summed
// as 0 (now counted as unknown, alongside the known sum), and `total_aud` multiplied US cents by a
// hard-coded 1.55 — no exchange rate is stored anywhere, so it is now null with the reason, and the
// amounts are labelled USD. Every consumer of this route is inside this repo (there are none), so the
// field's type widening proceeds under RULE 20's consumer test.

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ total_cents: 0, by_provider: {}, by_agent: {}, last_7d: [], call_count: 0, success_rate: 100 })

  const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString()
  const { data: calls, error } = await allRows(supabase.from('aria_ai_calls')
    .select('agent_key, provider, cost_usd_cents, success, created_at')
    .eq('business_id', bid).gte('created_at', cutoff).order('id'))

  if (error?.code === '42P01') {
    return NextResponse.json({ total_cents: 0, by_provider: {}, by_agent: {}, last_7d: [], call_count: 0, success_rate: 100, note: 'aria_ai_calls table not yet created' })
  }
  // RULE 7 — any other failed read is an error, never "no usage".
  if (error) return NextResponse.json({ error: 'AI usage could not be read just now' }, { status: 503 })

  const known = (c: { cost_usd_cents: number | null }) => costKind({ cost_usd_cents: c.cost_usd_cents, input_tokens: null, output_tokens: null }) !== 'unknown'
  const totalCents = (calls ?? []).reduce((s, c) => s + (known(c) ? Number(c.cost_usd_cents) : 0), 0)
  const unknownCostCalls = (calls ?? []).filter(c => !known(c)).length
  const byProvider: Record<string, number> = {}
  const byAgent: Record<string, number> = {}
  const unknownByProvider: Record<string, number> = {}
  const unknownByAgent: Record<string, number> = {}
  for (const c of calls ?? []) {
    if (known(c)) {
      byProvider[c.provider] = (byProvider[c.provider] || 0) + Number(c.cost_usd_cents)
      byAgent[c.agent_key] = (byAgent[c.agent_key] || 0) + Number(c.cost_usd_cents)
    } else {
      byProvider[c.provider] = byProvider[c.provider] || 0
      byAgent[c.agent_key] = byAgent[c.agent_key] || 0
      unknownByProvider[c.provider] = (unknownByProvider[c.provider] || 0) + 1
      unknownByAgent[c.agent_key] = (unknownByAgent[c.agent_key] || 0) + 1
    }
  }

  const last7: Record<string, number> = {}
  const last7Unknown: Record<string, number> = {}
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10)
    last7[d] = 0
    last7Unknown[d] = 0
  }
  for (const c of calls ?? []) {
    const day = String(c.created_at).slice(0, 10)
    if (!(day in last7)) continue
    if (known(c)) last7[day] += Number(c.cost_usd_cents)
    else last7Unknown[day] += 1
  }

  return NextResponse.json({
    currency: 'USD',
    total_cents: totalCents,
    // 'unknown' when EVERY call's cost is unrecorded — total_cents is then not a measurement (GROUNDING-TEETH)
    total_cents_status: (calls ?? []).length > 0 && unknownCostCalls === (calls ?? []).length ? 'unknown' : unknownCostCalls > 0 ? 'partial' : 'complete',
    unknown_cost_calls: unknownCostCalls,
    total_aud: null,
    total_aud_note: 'not converted — no exchange rate is stored; amounts are US cents',
    by_provider: byProvider,
    by_agent: byAgent,
    unknown_cost_calls_by_provider: unknownByProvider,
    unknown_cost_calls_by_agent: unknownByAgent,
    last_7d: Object.entries(last7).sort().map(([date, cents]) => ({ date, cents, unknown_cost_calls: last7Unknown[date] ?? 0 })),
    call_count: (calls ?? []).length,
    success_rate: calls && calls.length > 0
      ? +((calls.filter(c => c.success).length / calls.length) * 100).toFixed(1)
      : 100,
  })
}

export const GET = withErrorCapture('aria/usage', _GET)
