export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { userCanUseBusiness } from '@/lib/auth/get-bid';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { CLV_PREDICTION_GROUNDING } from '@/lib/agents/clv-agent';
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { reportsDenied } from '@/lib/access/membership'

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
  const denied = business_id ? await reportsDenied(user.id, business_id) : null // with no id they get the shop they own
  if (denied) return denied

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq(business_id ? 'id' : 'user_id', business_id ?? user.id)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const [{ data: portfolio }, { data: topOpportunities }] = await Promise.all([
    supabaseAdmin
      .from('clv_portfolio_summary')
      .select('*')
      .eq('business_id', biz.id)
      .maybeSingle(),
    supabaseAdmin
      .from('customer_clv_scores')
      .select('id,customer_id,clv_tier,intervention_priority,predicted_annual_revenue,predicted_3yr_clv,recommended_offer_type,recommended_offer_value,recommended_message,days_since_last_visit,scored_at,pos_customers(name,email,phone)')
      .eq('business_id', biz.id)
      .in('intervention_priority', ['urgent', 'high'])
      .is('intervention_sent_at', null)
      .order('scored_at', { ascending: false })
      .limit(10),
  ]);

  // Deduplicate top opportunities by customer (latest score per customer)
  const seen = new Set<string>();
  const dedupedOpportunities = (topOpportunities ?? []).filter(r => {
    if (seen.has(r.customer_id)) return false;
    seen.add(r.customer_id);
    return true;
  });

  return NextResponse.json({
    portfolio: portfolio ?? null,
    top_opportunities: dedupedOpportunities,
    // INTEL-TRUTH-1 — every predicted_*/at_risk_annual_revenue/avg_clv_* figure in `portfolio` and
    // `top_opportunities` is a forecast, not a database fact. See CLV_PREDICTION_GROUNDING.
    figure_grounding: CLV_PREDICTION_GROUNDING,
  });
}

export const GET = withErrorCapture('agents/clv', _GET);
