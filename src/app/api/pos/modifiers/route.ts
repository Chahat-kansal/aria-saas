export const dynamic = 'force-dynamic';
import { bothOptionPrices } from '@/lib/pos/option-price'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// LIVE-REPAIR-5 A4 — PATCH used `.update(fields)` with everything but id, so a request could
// rewrite business_id (moving the modifier to another business). Writable = live pos_modifiers
// columns (information_schema, 18 Dec 2026) minus id and business_id. Keys that are not live
// columns (the /pos/modifiers page sends modifier_group and available) are not written.
const MODIFIER_WRITABLE = [
  'group_id', 'name', 'price_cents', 'is_active', 'sort_order', 'price_adjustment',
  'price_per_size', 'is_default', 'allow_quantity', 'max_quantity', 'inventory_link',
  'display_order', 'updated_at', 'kds_color',
] as const
const ModifierPatchBody = z.object({ id: zId.nullish() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ modifiers: [], groups: [] });

  const { data, error } = await supabase
    .from('pos_modifiers')
    .select('*, pos_modifier_groups(name)')
    .eq('business_id', bid)
    .order('name', { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // modifier_group was a column in an older schema; the group is now a row the modifier points at.
  const modifiers = (data ?? []).map(({ pos_modifier_groups: g, ...m }) => ({ ...m, available: m.is_active !== false, modifier_group: (g as { name?: string } | null)?.name ?? null }))
    .sort((a, b) => String(a.modifier_group ?? '').localeCompare(String(b.modifier_group ?? '')));
  const groupSet = new Set<string>();
  for (const m of modifiers) {
    if (m.modifier_group) groupSet.add(m.modifier_group as string);
  }

  return NextResponse.json({ modifiers, groups: Array.from(groupSet) });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const { name, price_adjustment, available, group_id, allow_quantity, max_quantity, is_default } = await req.json();
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 });

  // LIVE-REPAIR-5 B13 — ModifierEditor sends group_id, allow_quantity, max_quantity, is_default
  // (all live pos_modifiers columns) and POST never stored them; it also wrote modifier_group and
  // available, which are NOT live columns, so the insert was rejected. Live columns only now;
  // `available` maps to is_active. A group_id must belong to this business.
  if (group_id) {
    const { data: grp, error: grpErr } = await supabase.from('pos_modifier_groups')
      .select('id').eq('id', group_id).eq('business_id', bid).limit(1).maybeSingle();
    if (grpErr) return NextResponse.json({ error: grpErr.message }, { status: 500 });
    if (!grp) return NextResponse.json({ error: 'Modifier group not found' }, { status: 404 });
  }

  const { data, error } = await supabase
    .from('pos_modifiers')
    .insert({
      name,
      ...bothOptionPrices({ price_adjustment: price_adjustment ?? 0 }),
      group_id: group_id ?? null,
      is_active: available ?? true,
      allow_quantity: allow_quantity ?? false,
      max_quantity: Number.isFinite(Number(max_quantity)) && Number(max_quantity) > 0 ? Math.round(Number(max_quantity)) : 1,
      is_default: is_default ?? false,
      business_id: bid,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ modifier: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, ModifierPatchBody);
  if ('error' in parsed) return parsed.error;
  const { id, ...rest } = parsed.data as Record<string, unknown>;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const fields: Record<string, unknown> = {};
  for (const k of MODIFIER_WRITABLE) if (k in rest) fields[k] = rest[k];
  if (typeof rest.available === 'boolean') fields.is_active = rest.available; // the page's word for it, as POST does
  Object.assign(fields, bothOptionPrices(fields));
  if (Object.keys(fields).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 });

  const { error } = await supabase
    .from('pos_modifiers')
    .update(fields)
    .eq('id', id as string)
    .eq('business_id', bid);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const { error } = await supabase
    .from('pos_modifiers')
    .delete()
    .eq('id', id)
    .eq('business_id', bid);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/modifiers', _GET)
export const POST = withErrorCapture('pos/modifiers', _POST)
export const PATCH = withErrorCapture('pos/modifiers', _PATCH)
export const DELETE = withErrorCapture('pos/modifiers', _DELETE)
