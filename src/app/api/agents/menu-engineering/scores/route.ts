export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { userCanUseBusiness } from '@/lib/auth/get-bid';
import { todayAEST, toAESTStart } from '@/lib/date-au';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');

  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — a caller-supplied business_id must be one this user can use
  // (owner or POS user). The lookup below runs on the ADMIN client and, when business_id is given,
  // matched on id alone, so any signed-in user could read any business's agent data by passing its id.
  if (business_id && !(await userCanUseBusiness(user.id, business_id))) {
    return NextResponse.json({ error: 'Business not found' }, { status: 404 });
  }

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq(business_id ? 'id' : 'user_id', business_id ?? user.id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const bid = biz.id;

  // STOCK-PROOF — the agent's newest set, one row per product. Every set ever saved came back (15,540 rows at Sip), so the counts were of history.
  // The agent's rows have no ABC class; the nightly stock reading (src/lib/inventory/daily-scores.ts) has one and is used when the agent has none.
  const newest = () => supabaseAdmin.from('product_performance_scores').select('scored_at').eq('business_id', bid).order('scored_at', { ascending: false }).limit(1)
  const own = await supabaseAdmin.from('product_performance_scores').select('scored_at').eq('business_id', bid).is('abc_tier', null).order('scored_at', { ascending: false }).limit(1).maybeSingle()
  const last = own.error || own.data ? own : await newest().maybeSingle()
  if (last.error) return NextResponse.json({ error: last.error.message }, { status: 500 });
  const { data: scores, error } = await allRows(supabaseAdmin
    .from('product_performance_scores')
    .select('product_id,performance_tier,velocity_vs_avg,margin_score,halo_score,composite_score,recommended_grid_position,scored_at,revenue_4h_before_change,revenue_4h_after_change,recommendation_outcome')
    .eq('business_id', bid)
    .eq('scored_at', last.data?.scored_at ?? '1970-01-01T00:00:00Z')
    .order('composite_score', { ascending: false }).order('id'));

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fetch today's action stats
  const todayStart = new Date(toAESTStart(todayAEST())); // TZ-1: true AEST-midnight instant
  const { data: todayActions } = await supabaseAdmin
    .from('menu_engineering_actions')
    .select('action_type,revenue_impact_actual')
    .eq('business_id', bid)
    .gte('executed_at', todayStart.toISOString());

  const changesToday = (todayActions ?? []).length;
  const revenueToday = (todayActions ?? []).reduce((s, a) => s + Number(a.revenue_impact_actual ?? 0), 0);

  // Detect current mode from recent mode-switching actions
  const { data: modeAction } = await supabaseAdmin
    .from('menu_engineering_actions')
    .select('action_type,executed_at')
    .eq('business_id', bid)
    .in('action_type', ['activate_peak_mode','activate_quiet_mode','activate_margin_mode','restore_normal_mode'])
    .order('executed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let currentMode: 'peak' | 'quiet' | 'margin_max' | 'normal' = 'normal';
  if (modeAction) {
    if (modeAction.action_type === 'activate_peak_mode') currentMode = 'peak';
    else if (modeAction.action_type === 'activate_quiet_mode') currentMode = 'quiet';
    else if (modeAction.action_type === 'activate_margin_mode') currentMode = 'margin_max';
  }

  const list = scores ?? [];
  const byTier = {
    star:      list.filter(s => s.performance_tier === 'star'),
    plowhouse: list.filter(s => s.performance_tier === 'plowhouse'),
    puzzle:    list.filter(s => s.performance_tier === 'puzzle'),
    dog:       list.filter(s => s.performance_tier === 'dog'),
  };

  return NextResponse.json({
    scores: list,
    by_tier: byTier,
    current_mode: currentMode,
    star_count: byTier.star.length,
    plowhouse_count: byTier.plowhouse.length,
    puzzle_count: byTier.puzzle.length,
    dog_count: byTier.dog.length,
    total: list.length,
    changes_today: changesToday,
    revenue_attribution_today: revenueToday,
  });
}

export const GET = withErrorCapture('agents/menu-engineering/scores', _GET);
