export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { chosenRewardsName, rewardsName } from '@/lib/brand/brand';
import { withErrorCapture } from '@/lib/api/with-error-capture';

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
  if (!bid) return NextResponse.json({ branding: null });
  const { data } = await supabase.from('businesses')
    .select('name, loyalty_program_name, loyalty_points_name, loyalty_points_expiry_months')
    .eq('id', bid).maybeSingle();
  // An empty name means nobody has chosen one; `shown_as` is what customers read until they do.
  const { data: till, error: tillErr } = await supabase.from('pos_settings').select('loyalty_program_name').eq('business_id', bid).maybeSingle();
  if (tillErr) console.warn('[branding] till could not be read:', tillErr.message)
  const { name: _shop, ...saved } = data ?? { name: null, loyalty_program_name: null, loyalty_points_name: 'points', loyalty_points_expiry_months: 12 };
  return NextResponse.json({ branding: { ...saved, loyalty_program_name: chosenRewardsName(saved.loyalty_program_name) ?? '' }, shown_as: rewardsName(data, till?.loyalty_program_name) });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  const body = await req.json();
  const patch: Record<string, unknown> = {};
  if (body.loyalty_program_name !== undefined) patch.loyalty_program_name = body.loyalty_program_name;
  if (body.loyalty_points_name !== undefined) patch.loyalty_points_name = body.loyalty_points_name;
  if (body.loyalty_points_expiry_months !== undefined) patch.loyalty_points_expiry_months = body.loyalty_points_expiry_months;
  const { error } = await supabase.from('businesses').update(patch).eq('id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('loyalty/branding', _GET);
export const PATCH = withErrorCapture('loyalty/branding', _PATCH);
