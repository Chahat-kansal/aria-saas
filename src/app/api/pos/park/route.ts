export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { readUnfinished, UNFINISHED } from '@/lib/pos/unfinished-bills'
import { voidSale } from '@/lib/pos/void-sale'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — a parked cart from the terminal. items is stored whole, so it stays open.
const ParkBody = z.object({
  label: z.string().nullish(),
  items: z.unknown(),
  customer_id: zId.nullish(),
  subtotal: zNumeric.nullish(),
  total: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ parked_sales: [] });

  const [{ data, error }, unfinished] = await Promise.all([
    supabase.from('pos_parked_sales').select('*').eq('business_id', bid).order('created_at', { ascending: false }),
    readUnfinished(supabase, bid),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ parked_sales: [...(data ?? []), ...unfinished] });
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ParkBody)
  if ('error' in parsed) return parsed.error
  const { label, items, customer_id, subtotal, total } = parsed.data;

  const { data, error } = await supabase
    .from('pos_parked_sales')
    .insert({ business_id: bid, label: label || null, items: items || [], customer_id: customer_id || null, subtotal: subtotal || 0, total: total || 0 })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ parked_sale: data });
}

async function _DELETE(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // POS-1 — an unfinished split bill shown with the held ones: it is in the cart now, so its old draft is closed.
  if (id.startsWith(UNFINISHED)) {
    const { data: sale, error } = await supabase.from('pos_sales').select('*').eq('id', id.slice(UNFINISHED.length)).eq('business_id', bid).eq('status', 'draft').maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!sale) return NextResponse.json({ error: 'That bill was already finished or closed.' }, { status: 409 });
    const done = await voidSale(supabase, { businessId: bid, sale, userId, reason: 'Unfinished split bill opened again in the till', writtenBy: 'pos/park' });
    return done.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: done.error }, { status: done.status });
  }

  const { data: gone, error } = await supabase.from('pos_parked_sales').delete().eq('id', id).eq('business_id', bid).select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Two tills opening the same held bill: only the one that takes it off the list has it.
  if (!gone?.length) return NextResponse.json({ error: 'That bill was already opened somewhere else.' }, { status: 409 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/park', _GET)
export const POST = withBusinessContext('pos/park', _POST)
export const DELETE = withBusinessContext('pos/park', _DELETE)
