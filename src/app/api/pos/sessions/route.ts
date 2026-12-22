export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { openedByLabel, openedAtLabel } from '@/lib/pos/session-header'
import { readTillMoney } from '@/lib/pos/till-money'

async function getBusinessId(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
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

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ openSession: null, sessions: [] });

  const { searchParams } = new URL(req.url);
  const history = searchParams.get('history') === 'true';
  const sessionId = searchParams.get('id');
  const openOnly = searchParams.get('open') === 'true';
  const status = searchParams.get('status');

  // Fetch a specific session by ID
  if (sessionId) {
    const { data: session } = await supabase
      .from('pos_cash_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('business_id', bid)
      .maybeSingle();
    return NextResponse.json({ session: session || null });
  }

  // ?status=open — return open session with payment totals for close page
  if (status === 'open') {
    const { data: session } = await supabase
      .from('pos_cash_sessions')
      .select('*')
      .eq('business_id', bid)
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!session) return NextResponse.json({ session: null, payment_totals: {} });

    // POS-1 — the one register count: refunds off, both halves of a split bill, cash put in and taken out.
    try {
      const m = await readTillMoney(supabase, bid, session);
      return NextResponse.json({
        session,
        payment_totals: { ...m.tenders, cash: m.tenders.cash ?? 0 },
        total_transactions: m.saleCount + m.refundCount,
        total_revenue: m.takings,
        till: m,
      });
    } catch (e) {
      console.error('[pos/sessions] register count failed', (e as Error).message);
      return NextResponse.json({ session, payment_totals: {}, error: 'The sales of this register could not be read. Try again before you close it.' }, { status: 500 });
    }
  }

  const { data: openSession } = await supabase
    .from('pos_cash_sessions')
    .select('*')
    .eq('business_id', bid)
    .eq('status', 'open')
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // FIX-ROUND-3A P3 (audit N4) — additive display fields so the POS header never shows the raw
  // opened_by UUID or a dateless browser-zone time. Every existing field is unchanged.
  let openMeta: { opened_by_name: string | null; opened_at_label: string | null; timezone: string | null } | Record<string, never> = {};
  if (openSession) {
    const { data: owner, error: ownerErr } = await supabase
      .from('businesses').select('user_id, owner_name, timezone').eq('id', bid).maybeSingle();
    if (ownerErr) console.error('[pos/sessions] owner read failed', ownerErr.message);
    const tz = (owner?.timezone as string | null | undefined) ?? null;
    openMeta = {
      opened_by_name: openedByLabel({ openedBy: openSession.opened_by as string | null, ownerUserId: owner?.user_id as string | null, ownerName: owner?.owner_name as string | null, viewerUserId: user.id }),
      opened_at_label: openedAtLabel(openSession.opened_at as string | null, tz),
      timezone: tz,
    };
  }

  // ?open=true — return open session under 'session' key for close page
  if (openOnly) return NextResponse.json({ session: openSession || null, openSession: openSession || null, ...openMeta });

  if (!history) return NextResponse.json({ openSession: openSession || null, ...openMeta });

  const { data: sessions } = await supabase
    .from('pos_cash_sessions')
    .select('*')
    .eq('business_id', bid)
    .order('opened_at', { ascending: false })
    .limit(20);

  return NextResponse.json({ openSession: openSession || null, sessions: sessions || [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const { data: existing } = await supabase
    .from('pos_cash_sessions')
    .select('id')
    .eq('business_id', bid)
    .eq('status', 'open')
    .maybeSingle();

  if (existing) return NextResponse.json({ error: 'A session is already open' }, { status: 400 });

  const { opening_float, pos_user_id: session_pos_user_id, outlet_id } = await req.json();

  // ── Permission check: open register ───────────────────────────────
  if (session_pos_user_id) {
    const { getPosUser, resolvePermissions, checkFlag, writeAuditLog } = await import('@/lib/pos/check-permission')
    const posUser = await getPosUser(supabase, session_pos_user_id, bid)
    if (posUser) {
      const perms = resolvePermissions(posUser)
      if (!checkFlag(perms, 'can_open_register')) {
        return NextResponse.json({ error: 'You do not have permission to open the register', requires_override: true, flag: 'can_open_register' }, { status: 403 })
      }
      await writeAuditLog(supabase, { business_id: bid, action: 'register_opened', pos_user_id: session_pos_user_id, performed_by: user.id })
    }
  }

  const { data: cashSession, error } = await supabase
    .from('pos_cash_sessions')
    .insert({
      business_id: bid,
      opened_by: user.id,
      opening_float: opening_float ?? 0,
      status: 'open',
      total_cash_sales: 0,
      total_card_sales: 0,
      outlet_id: outlet_id ?? null,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Log register open (non-blocking dynamic import)
  import('@/lib/aria/brain').then(({ logActivity }) => {
    logActivity(bid, 'register_opened', `Register opened · A$${opening_float ?? 0} float`,
      { session_id: cashSession?.id, opening_float: opening_float ?? 0 }).catch(() => {})
  }).catch(() => {})

  return NextResponse.json({ cashSession });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const { searchParams } = new URL(req.url);
  const queryId = searchParams.get('id');

  const body = await req.json();
  // Support both legacy { session_id } body and new ?id= query param
  const session_id = queryId ?? body.session_id;
  if (!session_id) return NextResponse.json({ error: 'session_id required' }, { status: 400 });
  const patch_pos_user_id: string | null = body.pos_user_id ?? null;

  // ── Permission check: close register ─────────────────────────────
  if (patch_pos_user_id) {
    const { getPosUser, resolvePermissions, checkFlag, writeAuditLog } = await import('@/lib/pos/check-permission')
    const posUser = await getPosUser(supabase, patch_pos_user_id, bid)
    if (posUser) {
      const perms = resolvePermissions(posUser)
      if (!checkFlag(perms, 'can_close_register')) {
        return NextResponse.json({ error: 'You do not have permission to close the register', requires_override: true, flag: 'can_close_register' }, { status: 403 })
      }
      await writeAuditLog(supabase, { business_id: bid, action: 'register_closed', pos_user_id: patch_pos_user_id, performed_by: user.id })
    }
  }

  // Build update payload — support both legacy closing_float and new detailed fields
  const updatePayload: Record<string, unknown> = {
    status: 'closed',
    closed_at: body.closed_at ?? new Date().toISOString(),
  };
  if (body.closing_float !== undefined) updatePayload.closing_float = body.closing_float;
  if (body.closing_float_cents !== undefined) updatePayload.closing_float = body.closing_float_cents / 100;
  if (body.actual_cash_cents !== undefined) {
    updatePayload.actual_cash_cents = body.actual_cash_cents;
  }
  if (body.expected_cash_cents !== undefined) {
    updatePayload.expected_cash_cents = body.expected_cash_cents;
  }
  if (body.variance_cents !== undefined) {
    updatePayload.variance_cents = body.variance_cents;
  }
  if (body.notes !== undefined) updatePayload.notes = body.notes;
  if (body.closure_note !== undefined) updatePayload.closure_note = body.closure_note;
  if (body.closed_by !== undefined) updatePayload.closed_by = body.closed_by;

  // POS-1 — what the drawer should hold is worked out here, from the sales, not taken from the page.
  // A register closed on figures that could not be read cannot be counted again, so that stops the close.
  const { data: sessionMeta, error: metaErr } = await supabase.from('pos_cash_sessions')
    .select('id, opened_at, opening_float').eq('id', session_id).eq('business_id', bid).maybeSingle();
  if (metaErr) return NextResponse.json({ error: metaErr.message }, { status: 500 });
  if (!sessionMeta) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  let varianceCents: number | null = null;
  try {
    const m = await readTillMoney(supabase, bid, sessionMeta);
    updatePayload.total_cash_sales = m.cashSales;
    updatePayload.total_card_sales = m.otherSales;
    updatePayload.total_refunds = m.refunds;
    // A page from before this change counts without the float; the till's own close box counts the drawer.
    const floatCents = Math.round((Number(sessionMeta.opening_float) || 0) * 100);
    const counted = body.actual_cash_cents !== undefined
      ? Math.round(Number(body.actual_cash_cents) || 0) + (body.count_includes_float ? 0 : floatCents)
      : body.closing_float !== undefined ? Math.round((Number(body.closing_float) || 0) * 100) : null;
    updatePayload.expected_cash_cents = Math.round(m.expectedCash * 100);
    if (counted !== null) {
      varianceCents = counted - Math.round(m.expectedCash * 100);
      updatePayload.actual_cash_cents = counted;
      updatePayload.variance_cents = varianceCents;
      updatePayload.closing_float = counted / 100;
    }
  } catch (e) {
    console.error('[pos/sessions] register count failed, not closed', (e as Error).message);
    return NextResponse.json({ error: 'The sales could not be read, so the register was not closed. Try again.' }, { status: 500 });
  }

  const { error } = await supabase
    .from('pos_cash_sessions')
    .update(updatePayload)
    .eq('id', session_id)
    .eq('business_id', bid)
    .eq('status', 'open');

  if (error) {
    // Schema cache miss — retry with minimal payload
    if (error.message?.includes('schema cache') || (error as any).code === 'PGRST204') {
      console.error('[sessions/PATCH] schema cache error, retrying minimal payload:', error.message);
      const minPayload: Record<string, unknown> = {
        status: 'closed',
        closed_at: updatePayload.closed_at ?? new Date().toISOString(),
      };
      if (updatePayload.closing_float !== undefined) minPayload.closing_float = updatePayload.closing_float;
      if (updatePayload.notes !== undefined) minPayload.notes = updatePayload.notes;
      if (updatePayload.closure_note !== undefined) minPayload.closure_note = updatePayload.closure_note;
      const { error: retryErr } = await supabase.from('pos_cash_sessions')
        .update(minPayload).eq('id', session_id).eq('business_id', bid).eq('status', 'open');
      if (retryErr) return NextResponse.json({ error: retryErr.message }, { status: 500 });
      return NextResponse.json({ ok: true, schema_cache_fallback: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Log register close + Aria brain (non-blocking dynamic import)
  import('@/lib/aria/brain').then(({ logActivity, ariaObserve }) => {
    logActivity(bid, 'register_closed', 'Register closed', { session_id }).catch(() => {})
    ariaObserve({
      business_id: bid,
      category: 'cashflow',
      event_type: 'register_closed',
      triggered_by: 'register_close',
      data: {
        session_id,
        variance_cents: varianceCents ?? 0,
        total_cash: updatePayload.total_cash_sales ?? 0,
        total_card: updatePayload.total_card_sales ?? 0,
      },
    }).catch(() => {})
  }).catch(() => {})

  return NextResponse.json({ ok: true, expected_cash_cents: updatePayload.expected_cash_cents ?? null, variance_cents: varianceCents });
}

export const GET = withErrorCapture('pos/sessions', _GET)
export const POST = withErrorCapture('pos/sessions', _POST)
export const PATCH = withErrorCapture('pos/sessions', _PATCH)
