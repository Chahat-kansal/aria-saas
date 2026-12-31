import { inSlowLane } from '@/lib/db/slow-lane'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ariaInvoke } from '@/lib/aria/invoke'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 45;

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

// Sprint Intel v2: route through full 4-layer architecture (judge + rate limit + observability)
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ narrative: null, reason: 'No business' })

  // Cache in Supabase for 1 hour — avoid calling Sonnet on every dashboard load
  const cacheKey = `live_intel_${bid}`
  // BROKEN-WRITES-1 (B7) — keyed on cache_key (the table's only unique key) and expires_at. It used an
  // updated_at column that does not exist, so nothing was ever cached and every dashboard load paid for a
  // new answer. No business_id on the row, like the other two UI caches: rows that carry one are read into
  // Ask Aria's context as business signals, and this is a finished sentence, not a signal.
  const { data: cached, error: cacheErr } = await supabaseAdmin
    .from('aria_signal_cache')
    .select('payload, expires_at')
    .eq('cache_key', cacheKey)
    .maybeSingle()
  if (cacheErr) console.error('[live-intelligence] cache read failed:', cacheErr.message)

  if (cached?.payload && new Date(cached.expires_at as string).getTime() > Date.now()) {
    const p = cached.payload as Record<string, unknown>
    return NextResponse.json({ narrative: p.narrative, title: p.title, action: p.action, insight: p.narrative, cached: true })
  }

  const result = await ariaInvoke('ops_narrative', bid, { includeWeather: true })
  // Save to cache
  const narrative = result.recommendation?.description ?? null
  const title = result.recommendation?.title ?? null
  const action = (result.recommendation?.payload as Record<string, unknown> | undefined)?.action ?? null
  if (narrative) { // an empty answer is not worth holding for an hour
    const { error: saveErr } = await supabaseAdmin.from('aria_signal_cache').upsert({
      cache_key: cacheKey, signal_type: 'live_intelligence',
      payload: { narrative, title, action },
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(), // 1 hour cache
    }, { onConflict: 'cache_key' })
    if (saveErr) console.error('[live-intelligence] cache write failed:', saveErr.message)
  }

  return NextResponse.json({
    narrative: result.recommendation?.description ?? null,
    title: result.recommendation?.title ?? null,
    action: (result.recommendation?.payload as Record<string, unknown> | undefined)?.action ?? null,
    insight: result.recommendation?.description ?? null,
    reason: result.reason,
    cost_usd_cents: result.total_cost_cents,
  })
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ live_summary: null, data_status: { freshness: 'empty' } })

  const { supabaseAdmin } = await import('@/lib/supabase-admin')

  // Get today's sales
  const { todayAEST, toAESTStart } = await import('@/lib/date-au')
  const todayStart = new Date(toAESTStart(todayAEST())) // TZ-1: true AEST-midnight instant
  const { data: todaySales } = await allRows(supabaseAdmin
    .from('pos_sales').select('total_amount, created_at')
    .eq('business_id', bid).eq('status', 'completed')
    .gte('created_at', todayStart.toISOString()).order('id'))

  const todayRevenue = (todaySales ?? []).reduce((s, r) => s + (Number(r.total_amount) || 0), 0)
  const lastSale = todaySales?.length ? todaySales[todaySales.length - 1].created_at : null

  // Get fresh signals from cache
  const { data: signals } = await supabaseAdmin
    .from('aria_signal_cache')
    .select('signal_type, payload')
    .eq('business_id', bid)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(5)

  // Get latest aria action as narrative
  const { data: latestAction } = await supabaseAdmin
    .from('aria_actions')
    .select('title, recommendation')
    .eq('business_id', bid).eq('status', 'pending')
    .or(OWNER_VISIBLE_ACTIONS_OR) // MOBILE-CHECK-2 F2 — no ops alerts to owners
    .order('created_at', { ascending: false })
    .limit(1).maybeSingle()

  const freshness = todaySales?.length ? 'live' : 'stale'

  return NextResponse.json({
    live_summary: {
      today_revenue_cents: Math.round(todayRevenue * 100),
      sale_count: todaySales?.length ?? 0,
    },
    data_status: {
      freshness,
      last_sale_at: lastSale,
    },
    narrative: (latestAction as Record<string,unknown> | null)?.recommendation ?? null,
    title: (latestAction as Record<string,unknown> | null)?.title ?? null,
    signals: signals ?? [],
  })
}

export const GET = withErrorCapture('aria/live-intelligence', (req: any) => inSlowLane(async () => _GET(req)))
export const POST = withErrorCapture('aria/live-intelligence', (req: any) => inSlowLane(async () => _POST(req)))
