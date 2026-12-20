export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { normalizePlan } from '@/lib/plans/resolve-plan'
import { summariseMonthUsage, type MonthUsageRow } from '@/lib/aria/ai-usage-month'
import { featureLabel } from '@/lib/aria/usage-breakdown'

const PLAN_DEFAULTS: Record<string, number> = { starter: 1000, growth: 3000, pro: 8000 }

// Friendly feature labels for the agent_key breakdown.
const FEATURE_LABELS: Record<string, string> = {
  ask_aria: 'Ask Aria', daily_briefing: 'Daily briefings', briefing: 'Daily briefings',
  seo_fix: 'SEO fixes', council: 'Aria council', autopilot: 'Autopilot',
  competitor_intel: 'Competitor intel', bundle_builder: 'Bundle builder',
}
// FIX-ROUND-4A P3 — unmapped keys fall back to the shared label table (usage-breakdown.ts) instead of a
// second, drifting copy; its fallback is the same de-underscored key, and null still reads 'other'.
const labelFor = (k: string | null) => FEATURE_LABELS[k ?? ''] ?? (k ? featureLabel(k) : 'other')

async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const now = new Date()
  const ym = now.toISOString().slice(0, 7)
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  // FIX-SAFETY-1 P5 — read from whichever is earlier, so "this month" is whole on the 31st too.
  const since = monthStart < thirtyDaysAgo ? monthStart : thirtyDaysAgo

  const [{ data: spend, error: spendErr }, { data: sub, error: subErr }] = await Promise.all([
    supabaseAdmin.from('aria_monthly_spend').select('sonnet_cents, total_cents').eq('business_id', bid).eq('year_month', ym).maybeSingle(),
    supabaseAdmin.from('business_subscriptions').select('tier, sonnet_monthly_budget_cents').eq('business_id', bid).eq('status', 'active').maybeSingle(),
  ])
  // RULE 7 — a failed read is an error the page can say, never a silent "no usage".
  if (spendErr || subErr) {
    console.error('[dashboard/ai-usage] read failed:', (spendErr ?? subErr)?.message)
    return NextResponse.json({ error: 'AI usage could not be read just now' }, { status: 503 })
  }

  // FIX-SAFETY-1 P5 — every call, no longer only cost > 0: that filter dropped calls whose cost
  // was never recorded (NULL → unknown) and calls under one cent (stored as 0 in whole cents). Paged,
  // because PostgREST stops at 1,000 rows and a busy month passes that.
  const calls: MonthUsageRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from('aria_ai_calls')
      .select('agent_key, cost_usd_cents, input_tokens, output_tokens, created_at')
      .eq('business_id', bid).gte('created_at', since.toISOString())
      .order('created_at', { ascending: true }).order('id', { ascending: true })
      .range(from, from + 999)
    if (error) {
      console.error('[dashboard/ai-usage] call read failed:', error.message)
      return NextResponse.json({ error: 'AI usage could not be read just now' }, { status: 503 })
    }
    const page = (data ?? []) as MonthUsageRow[]
    calls.push(...page)
    if (page.length < 1000 || calls.length >= 20_000) break
  }

  // MS12 PHASE 3 — the tier resolves through the ONE vocabulary before it keys anything: a live
  // 'autonomous' (or null) tier previously missed PLAN_DEFAULTS entirely and fell to the generic
  // 3000, silently mis-budgeting the exact row the alias exists for.
  const budget = (sub?.sonnet_monthly_budget_cents as number) ?? PLAN_DEFAULTS[normalizePlan(sub?.tier as string | null)] ?? 3000
  const sonnetUsed = spend?.sonnet_cents ?? 0
  const totalThisMonth = spend?.total_cents ?? 0

  const view = summariseMonthUsage(calls, now, labelFor)

  return NextResponse.json({
    tier: (sub?.tier as string) ?? 'starter',
    budget_cents: budget,
    sonnet_used_cents: sonnetUsed,
    total_this_month_cents: totalThisMonth,
    percent_used: Math.min(100, Math.round((sonnetUsed / Math.max(1, budget)) * 100)),
    // Every *_cents figure here is US cents (aria_ai_calls.cost_usd_cents, summed by the
    // accumulate_monthly_spend trigger). Not converted: no exchange rate is stored to convert with.
    currency: view.currency,
    daily: view.daily,
    by_feature: view.by_feature,
    unknown_cost_calls_this_month: view.unknown_cost_calls_this_month,
    sub_cent_calls_this_month: view.sub_cent_calls_this_month,
    unknown_cost_calls_30d: view.unknown_cost_calls_30d,
  })
}

export const GET = withBusinessContext('dashboard/ai-usage', _GET)
