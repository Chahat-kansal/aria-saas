export const dynamic = 'force-dynamic';
import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'
import { PURCHASE_ORDER_WRITABLE, pickWritable } from '@/lib/orders/queries'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// LIVE-REPAIR-5 A3 — POST spread the whole body into the insert and PATCH used `.update(body)`;
// both now write only PURCHASE_ORDER_WRITABLE (live columns minus id, business_id, created_at).
const PurchaseOrderBody = z.object({
  supplier_id: zId.nullish(),
  status: z.string().nullish(),
  source: z.string().nullish(),
  created_by: z.string().nullish(),
  notes: z.string().nullish(),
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
  if (!bid) return NextResponse.json({ orders: [] });

  const { data, error: ordErr } = await allRows(supabase
    .from('pos_purchase_orders')
    .select('*, pos_suppliers(name)')
    .eq('business_id', bid)
    .order('created_at', { ascending: false }).order('id'));

  if (ordErr?.code === '42P01') return NextResponse.json({ orders: [] });
  return NextResponse.json({ orders: data || [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  // Try the generate_po_number RPC first, fall back to count-based
  const { data: numData } = noted(await supabase.rpc('generate_po_number', { p_business_id: bid }), 'generate_po_number rpc');
  let orderNumber = numData as string | null;
  if (!orderNumber) {
    const { count } = await supabase.from('pos_purchase_orders').select('id', { count: 'exact', head: true }).eq('business_id', bid);
    const year = new Date().getFullYear();
    orderNumber = `PO-${year}-${String((count ?? 0) + 1).padStart(4, '0')}`;
  }

  const parsed = await validateBody(req, PurchaseOrderBody);
  if ('error' in parsed) return parsed.error;
  const body = pickWritable(parsed.data, PURCHASE_ORDER_WRITABLE);
  delete body.order_number; // set below from generate_po_number
  const createdBy = (body.created_by as string | null | undefined) ?? user.email ?? 'Unknown';
  const { data: order, error } = await supabase
    .from('pos_purchase_orders')
    .insert({ status: 'draft', source: 'manual', ...body, business_id: bid, order_number: orderNumber, created_by: createdBy })
    .select('*, pos_suppliers(name)')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ order });
}

async function _PATCH(req: Request) {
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

  const parsed = await validateBody(req, PurchaseOrderBody);
  if ('error' in parsed) return parsed.error;
  const body = pickWritable(parsed.data, PURCHASE_ORDER_WRITABLE);
  if (Object.keys(body).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 });
  const { error } = await supabase.from('pos_purchase_orders').update(body).eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/orders', _GET)
export const POST = withErrorCapture('pos/orders', _POST)
export const PATCH = withErrorCapture('pos/orders', _PATCH)
