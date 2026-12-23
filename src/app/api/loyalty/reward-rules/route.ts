export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { POINT_REWARD_TYPE, STAMP_REWARD_TYPE } from '@/lib/loyalty/point-rewards';
import { checkReward } from '@/lib/loyalty/check-reward';

// LOY-REWARD-RULES — behaviour-triggered rule types (evaluated in the sale hook) added alongside the
// legacy behaviour rewards (kept for back-compat).
const RULE_TYPES = ['review_left','birthday_visit','referral_made','fifth_visit','spending_milestone','spend_threshold','visit_count','category_purchase', POINT_REWARD_TYPE, STAMP_REWARD_TYPE];

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ rules: [] });
  const { data } = await supabase.from('loyalty_reward_rules').select('*').eq('business_id', bid);
  return NextResponse.json({ rules: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  const body = await req.json();
  if (!RULE_TYPES.includes(body.rule_type)) {
    return NextResponse.json({ error: 'invalid rule_type' }, { status: 400 });
  }
  // POS-1 — a reward customers buy: the owner had no screen for these, and the till needs to know the item.
  if (body.rule_type === POINT_REWARD_TYPE || body.rule_type === STAMP_REWARD_TYPE) {
    const c = await checkReward(supabase, bid, body.rule_type, body.threshold_value, body.config);
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: c.status });
    body.config = c.config; body.points_value = 0; body.threshold_value = c.cost;
    if (body.rule_type === STAMP_REWARD_TYPE) {
      const { data: has, error: hasErr } = await supabase.from('loyalty_reward_rules').select('id').eq('business_id', bid).eq('rule_type', STAMP_REWARD_TYPE).limit(1);
      if (hasErr) return NextResponse.json({ error: hasErr.message }, { status: 500 });
      if (has?.length) return NextResponse.json({ error: 'The stamp card reward is already set. Change that one.' }, { status: 409 });
    }
  }
  const insert: Record<string, unknown> = {
    business_id: bid,
    rule_type: body.rule_type,
    points_value: body.points_value ?? 25,
    is_active: body.is_active ?? true,
  };
  if (body.threshold_value !== undefined && body.threshold_value !== null && body.threshold_value !== '') insert.threshold_value = Number(body.threshold_value);
  if (body.config !== undefined && body.config !== null && typeof body.config === 'object') insert.config = body.config;
  const { data, error } = await supabase.from('loyalty_reward_rules').insert(insert).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rule: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const body = await req.json();
  const patch: Record<string, unknown> = {};
  if (body.points_value !== undefined) patch.points_value = body.points_value;
  if (body.is_active !== undefined) patch.is_active = body.is_active;
  if (body.threshold_value !== undefined) patch.threshold_value = body.threshold_value === null || body.threshold_value === '' ? null : Number(body.threshold_value);
  if (body.config !== undefined && typeof body.config === 'object' && body.config !== null) patch.config = body.config;
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  const { data: was, error: wasErr } = await supabase.from('loyalty_reward_rules').select('rule_type, threshold_value, config').eq('id', id).eq('business_id', bid).maybeSingle();
  if (wasErr) return NextResponse.json({ error: wasErr.message }, { status: 500 });
  if (!was) return NextResponse.json({ error: 'That rule was not found.' }, { status: 404 });
  if ((was.rule_type === POINT_REWARD_TYPE || was.rule_type === STAMP_REWARD_TYPE) && (patch.config !== undefined || patch.threshold_value !== undefined)) {
    // What the screen does not show (picture, description) is kept.
    const c = await checkReward(supabase, bid, was.rule_type, patch.threshold_value ?? was.threshold_value, { ...(was.config ?? {}), ...((patch.config as object | undefined) ?? {}) });
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: c.status });
    patch.config = c.config; patch.threshold_value = c.cost;
  }
  const { error: upErr } = await supabase.from('loyalty_reward_rules').update(patch).eq('id', id).eq('business_id', bid);
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const { error: delErr } = await supabase.from('loyalty_reward_rules').delete().eq('id', id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('loyalty/reward-rules', _GET);
export const POST = withErrorCapture('loyalty/reward-rules', _POST);
export const PATCH = withErrorCapture('loyalty/reward-rules', _PATCH);
export const DELETE = withErrorCapture('loyalty/reward-rules', _DELETE);
