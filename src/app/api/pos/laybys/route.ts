export const dynamic = 'force-dynamic';
export const maxDuration = 20;

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { getPosUser, resolvePermissions } from '@/lib/pos/check-permission'
import { BillRefused, isUuid } from '@/lib/pos/open-bills'
import { cancelLayby, finishLayby, paymentsOf, payLayby, takeDeposit, type Layby } from '@/lib/pos/layby'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ laybys: [] });
  const { searchParams } = new URL(req.url);
  const one = searchParams.get('payments');
  if (one) return NextResponse.json({ payments: await paymentsOf(bid, one) });
  const status = searchParams.get('status') ?? 'active';
  let q = supabase.from('pos_laybys').select('*,pos_customers(name,phone)').eq('business_id', bid).order('created_at', { ascending: false }).limit(100);
  if (status !== 'all') q = q.eq('status', status);
  const { data, error: readErr } = await q;
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  return NextResponse.json({ laybys: data ?? [] });
}

// WIRE-5 — layby create. ALL amounts CENTS (pos_laybys = deposit_cents/paid_cents/total_cents).
async function _POST(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const body = await req.json().catch(() => ({}));
  const total_cents = Math.round(Number(body.total_cents ?? 0));
  const deposit_cents = Math.round(Number(body.deposit_cents ?? 0));
  if (!body.customer_id) return NextResponse.json({ error: 'customer_id required — a layby is held against a customer' }, { status: 400 });
  if (total_cents <= 0) return NextResponse.json({ error: 'total_cents required (cents)' }, { status: 400 });
  if (deposit_cents < 0 || deposit_cents > total_cents) return NextResponse.json({ error: 'deposit_cents must be between 0 and total_cents' }, { status: 400 });

  const { data, error: insErr } = await supabase.from('pos_laybys').insert({
    ...(isUuid(body.id) ? { id: body.id } : {}), // the till's own id: pressed twice is one layby
    business_id: bid,
    customer_id: body.customer_id,
    total_cents,
    deposit_cents,
    paid_cents: deposit_cents,                 // the deposit is the first payment
    due_date: body.due_date ?? null,
    items: Array.isArray(body.items) ? body.items : [],
    notes: body.notes ?? null,
    status: 'active',                          // stays 'active' until completed (CHECK: active|completed|cancelled)
  }).select('*').single();
  let layby = data as Layby | null;
  if (insErr?.code === '23505' && isUuid(body.id)) layby = (await supabase.from('pos_laybys').select('*').eq('id', body.id).eq('business_id', bid).maybeSingle()).data as Layby | null;
  if (!layby) return NextResponse.json({ error: insErr?.message ?? 'The layby was not saved.' }, { status: 500 });
  if (body.deposit_method === 'cash' || body.deposit_method === 'card') {
    try { await takeDeposit(bid, layby, body.deposit_method, userId) } catch (e) { console.error('[pos/laybys] deposit not recorded:', (e as Error).message); return NextResponse.json({ error: 'The deposit was not recorded. Press Save again.' }, { status: 500 }) }
  }
  return NextResponse.json({ layby }, { status: 201 });
}

// PATCH actions: 'pay' (CENTS, with its own id), 'complete' (one ordinary sale), 'cancel' (what is given back),
// or a scoped notes/due date update. See lib/pos/layby.ts. business_id-scoped (no cross-business writes).
async function _PATCH(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? '');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  try {
    const method = body.method === 'cash' ? 'cash' as const : 'card' as const
    if (body.action === 'pay') {
      if (!['cash', 'card'].includes(body.method)) return NextResponse.json({ error: 'Say whether it was cash or card.' }, { status: 400 });
      const l = await payLayby(bid, { layby_id: id, payment_id: String(body.payment_id ?? ''), method, amount_cents: Math.round(Number(body.amount_cents ?? 0)), user: userId });
      const paid = Number(l.paid_cents ?? 0);
      return NextResponse.json({ layby: l, paid_cents: paid, remaining_cents: l.total_cents - paid, fully_paid: paid >= l.total_cents });
    }
    if (body.action === 'complete') return NextResponse.json(await finishLayby(supabase, bid, id, userId));
    if (body.action === 'cancel') {
      if (body.pos_user_id) {
        const u = await getPosUser(supabase, String(body.pos_user_id), bid);
        if (!u || resolvePermissions(u).can_refund !== true) return NextResponse.json({ error: 'Someone who can refund has to cancel a layby.' }, { status: 403 });
      }
      return NextResponse.json(await cancelLayby(bid, { layby_id: id, give_back_cents: Math.round(Number(body.give_back_cents ?? 0)), method, user: userId }));
    }
  } catch (e) {
    if (e instanceof BillRefused) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[pos/laybys]', body.action, (e as Error).message);
    return NextResponse.json({ error: 'This was not saved. Try again.' }, { status: 500 });
  }

  // ── Scoped status/notes/due_date update ──
  const patch: Record<string, unknown> = {};
  // POS-2 — a status on its own closed a layby without a sale, or cancelled one without a word about its money.
  if (body.status !== undefined) return NextResponse.json({ error: 'Reload this page, then finish or cancel the layby again.' }, { status: 409 });
  if (body.due_date !== undefined) patch.due_date = body.due_date;
  if (body.notes !== undefined) patch.notes = body.notes;
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  const { data, error: upErr } = await supabase.from('pos_laybys').update(patch).eq('id', id).eq('business_id', bid).select('*').maybeSingle();
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Layby not found' }, { status: 404 });
  return NextResponse.json({ layby: data });
}

export const GET = withErrorCapture('pos/laybys', _GET)
export const POST = withBusinessContext('pos/laybys', _POST)
export const PATCH = withBusinessContext('pos/laybys', _PATCH)
