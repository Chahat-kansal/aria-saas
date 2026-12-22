export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// LIVE-REPAIR-5 A4 — PATCH used `.update(body)`, so a request could rewrite id, business_id or
// created_at. Writable = live pos_customer_groups columns (18 Dec 2026) minus those three. The
// /pos/customer-groups page also sends `description`, which is not a live column, so it is not written.
const CUSTOMER_GROUP_WRITABLE = ['name', 'discount_percent'] as const
const CustomerGroupPatchBody = z.object({
  name: z.string().nullish(),
  discount_percent: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ groups: [] });

  const { data, error } = await supabase.from('pos_customer_groups').select('*').eq('business_id', bid).order('name');
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ groups: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ groups: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const { name, discount_percent, price_list_id } = await req.json();
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  // pos_customer_groups has no price_list_id: the link is kept on the price list (customer_group_ids).
  const { data, error } = await supabase.from('pos_customer_groups').insert({
    business_id: bid, name, discount_percent: discount_percent ?? 0,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (price_list_id) {
    const { data: list, error: listErr } = await supabase.from('pos_price_lists')
      .select('customer_group_ids').eq('id', price_list_id).eq('business_id', bid).maybeSingle();
    const { error: linkErr } = listErr || !list ? { error: listErr ?? { message: 'price list not found' } } : await supabase.from('pos_price_lists')
      .update({ customer_group_ids: [...new Set([...((list.customer_group_ids as string[] | null) ?? []), data.id as string])] })
      .eq('id', price_list_id).eq('business_id', bid);
    if (linkErr) return NextResponse.json({ error: 'The group was saved, but not linked to the price list: ' + linkErr.message, group: data }, { status: 500 });
  }
  return NextResponse.json({ group: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, CustomerGroupPatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of CUSTOMER_GROUP_WRITABLE) if (k in raw) body[k] = raw[k];
  if (Object.keys(body).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 });
  const { error } = await supabase.from('pos_customer_groups').update(body).eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const { error } = await supabase.from('pos_customer_groups').delete().eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/customer-groups', _GET)
export const POST = withErrorCapture('pos/customer-groups', _POST)
export const PATCH = withErrorCapture('pos/customer-groups', _PATCH)
export const DELETE = withErrorCapture('pos/customer-groups', _DELETE)
