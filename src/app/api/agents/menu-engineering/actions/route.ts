export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { userCanUseBusiness } from '@/lib/auth/get-bid';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { MenuEngineeringAgent } from '@/lib/agents/menu-engineering-agent';
import { z } from 'zod';
import { validateOptionalBody } from '@/lib/api/validate';
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), limit: z.string().optional() }).passthrough()

// M21 — which business to run the menu-engineering agent for. The handler keeps its own 'business_id required'.
const RunMenuAgentBody = z.object({
  business_id: z.string().nullish(),
}).passthrough();

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '50'), 200);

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

  const { data: actions, error } = await supabaseAdmin
    .from('menu_engineering_actions')
    .select('*,pos_products(name)')
    .eq('business_id', biz.id)
    .order('executed_at', { ascending: false })
    .limit(limit);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ actions: actions ?? [], total: (actions ?? []).length });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, RunMenuAgentBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  if (!body?.business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('id', body.business_id)
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (!biz) return NextResponse.json({ error: 'Business not found or unauthorized' }, { status: 403 });

  // Manual trigger — runs the agent now
  const agent = new MenuEngineeringAgent(supabase);
  const result = await agent.run(biz.id);

  return NextResponse.json({
    ok: true,
    decisions: result.decisions.length,
    duration_ms: result.duration_ms,
    errors: result.errors.map(e => e.message),
  });
}

export const GET = withErrorCapture('agents/menu-engineering/actions', _GET);
export const POST = withErrorCapture('agents/menu-engineering/actions', _POST);
