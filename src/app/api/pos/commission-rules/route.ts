export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — a commission rule. The handler keeps its own 'business_id, name, rate required'.
const CommissionRuleBody = z.object({
  business_id: z.string().nullish(),
  name: z.string().nullish(),
  rule_type: z.string().nullish(),
  rate: zNumeric.nullish(),
  min_sale_cents: zNumeric.nullish(),
  applies_to_pos_users: z.array(z.string()).nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data } = await supabase.from('pos_commission_rules').select('*').eq('business_id', business_id).eq('is_active', true).order('name');
  return NextResponse.json({ rules: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, CommissionRuleBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { name, rule_type = 'percentage', rate, min_sale_cents = 0, applies_to_pos_users = null } = body;
  // The report page does not know the business id and never sent one, so no rule was ever saved. Without one: the open shop.
  const business_id = body.business_id ?? await resolveOwnerBusinessId(supabase, user.id);
  if (!business_id || !name || !(Number(rate) > 0)) return NextResponse.json({ error: 'Give the rule a name and a rate above 0.' }, { status: 400 });
  if (rule_type === 'percentage' && Number(rate) > 100) return NextResponse.json({ error: 'A percentage cannot be over 100.' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data, error } = await supabase.from('pos_commission_rules').insert({
    business_id, name, rule_type, rate: parseFloat(String(rate)), min_sale_cents, applies_to_pos_users: applies_to_pos_users?.length ? applies_to_pos_users : null,
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rule: data }, { status: 201 });
}

export const GET = withErrorCapture('pos/commission-rules', _GET)
export const POST = withErrorCapture('pos/commission-rules', _POST)
