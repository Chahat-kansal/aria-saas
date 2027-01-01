export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { openedByLabel, openedAtLabel } from '@/lib/pos/session-header'
import { readTillMoney } from '@/lib/pos/till-money'
import { deviceTime, isOwnClose, isUuid, openElsewhere, closedElsewhere, managerWhoMay } from '@/lib/pos/register-sync'
import { writeAuditLog as writeTillAudit } from '@/lib/pos/check-permission'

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

  const { opening_float, pos_user_id: session_pos_user_id, outlet_id, id: device_id, opened_at } = await req.json();

  // M62 — a register opened with no signal arrives later, perhaps twice. The till gives it its id, so the second time finds the first.
  const own_id = isUuid(device_id) ? device_id : null;
  if (own_id) {
    const { data: mine, error: mineErr } = await supabase.from('pos_cash_sessions').select('*').eq('id', own_id).eq('business_id', bid).maybeSingle();
    if (mineErr) return NextResponse.json({ error: mineErr.message }, { status: 500 });
    if (mine) return NextResponse.json({ cashSession: mine, already: true });
  }

  // The newest open one. `.maybeSingle()` errored when two were open, was not looked at, and let a third open.
  const { data: open, error: openErr } = await supabase.from('pos_cash_sessions')
    .select('id, opened_at, opening_float').eq('business_id', bid).eq('status', 'open').order('opened_at', { ascending: false }).limit(1);
  if (openErr) return NextResponse.json({ error: openErr.message }, { status: 500 });
  if (open?.[0]) return NextResponse.json({ error: 'A session is already open', ...openElsewhere(open[0]) }, { status: 400 });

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
      ...(own_id ? { id: own_id, opened_at: deviceTime(opened_at) } : {}),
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

  if (error?.code === '23505') {
    // The same opening twice at once, or another till's a moment earlier. Look again and say which.
    const { data: now, error: nowErr } = await supabase.from('pos_cash_sessions').select('*').eq('business_id', bid).eq('status', 'open').order('opened_at', { ascending: false }).limit(1);
    if (nowErr) return NextResponse.json({ error: 'That could not be read. Try again.' }, { status: 500 })
    if (now?.[0] && now[0].id === own_id) return NextResponse.json({ cashSession: now[0], already: true });
    if (now?.[0]) return NextResponse.json({ error: 'A session is already open', ...openElsewhere(now[0]) }, { status: 400 });
  }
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

  // M62 — "Switch cashier" sends a name and nothing else. It fell through to the close below, so the register was closed
  // on the server while the till went on selling.
  const counts = body.closing_float !== undefined || body.closing_float_cents !== undefined || body.actual_cash_cents !== undefined;
  if (typeof body.cashier_name === 'string' && !counts) {
    await writeTillAudit(supabase, { business_id: bid, action: 'cashier_switched', performed_by: user.id, reason_note: body.cashier_name.slice(0, 120), metadata: { session_id } });
    return NextResponse.json({ ok: true });
  }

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
    closed_at: body.closed_at ? deviceTime(body.closed_at) : new Date().toISOString(),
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
    .select('id, opened_at, opening_float, status, closed_at, closed_by, actual_cash_cents, expected_cash_cents, variance_cents, total_cash_sales, total_card_sales').eq('id', session_id).eq('business_id', bid).maybeSingle();
  if (metaErr) return NextResponse.json({ error: metaErr.message }, { status: 500 });
  if (!sessionMeta) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  let varianceCents: number | null = null;

  // M62 — closed already. The same close again (its answer was lost) is a yes. Anything else is a question for a person:
  // this used to change nothing and answer "ok", so a second count vanished and nobody was told.
  const settle = body.settle === 'use_this_count' || body.settle === 'count_again' ? body.settle as 'use_this_count' | 'count_again' : null;
  if (sessionMeta.status === 'closed') {
    if (!settle) {
      if (isOwnClose(sessionMeta, updatePayload.closed_at, body)) return NextResponse.json({ ok: true, already: true, expected_cash_cents: sessionMeta.expected_cash_cents ?? null, variance_cents: sessionMeta.variance_cents ?? null });
      return NextResponse.json(closedElsewhere(sessionMeta), { status: 409 });
    }
    // Changing a finished count is for the owner or a manager they allow, and only the count they were looking at.
    if (body.seen_closed_at !== sessionMeta.closed_at) return NextResponse.json(closedElsewhere(sessionMeta), { status: 409 });
    const manager = await managerWhoMay(supabase, bid, body.manager_token);
    if (!manager) return NextResponse.json({ error: 'A manager who may close the register has to approve this with their PIN.', needs_manager: true }, { status: 403 });
    if (settle === 'use_this_count' && !counts) return NextResponse.json({ error: 'There is no count to use.' }, { status: 400 });
    let m;
    try { m = await readTillMoney(supabase, bid, sessionMeta); } catch { return NextResponse.json({ error: 'The sales could not be read, so nothing was changed. Try again.' }, { status: 500 }); }
    const counted = settle === 'count_again' ? sessionMeta.actual_cash_cents : Math.round((body.actual_cash_cents !== undefined ? Number(body.actual_cash_cents) / 100 : Number(body.closing_float)) * 100);
    const expected = Math.round(m.expectedCash * 100);
    const after = { expected_cash_cents: expected, actual_cash_cents: counted, variance_cents: counted === null ? null : counted - expected, closing_float: counted === null ? null : counted / 100, total_cash_sales: m.cashSales, total_card_sales: m.otherSales, total_refunds: m.refunds };
    // The old figures are written down first. No record, no change.
    const kept = await writeTillAudit(supabase, { business_id: bid, action: settle === 'count_again' ? 'register_expected_worked_out_again' : 'register_count_replaced', manager_approved_by: manager, performed_by: user.id, amount: counted === null ? null : counted / 100, metadata: { session_id, before: sessionMeta, after } });
    if (!kept) return NextResponse.json({ error: 'The old figures could not be kept, so nothing was changed. Try again.' }, { status: 500 });
    const { data: changed, error: changeErr } = await supabase.from('pos_cash_sessions').update(after).eq('id', session_id).eq('business_id', bid).eq('closed_at', sessionMeta.closed_at).select('id');
    if (changeErr) return NextResponse.json({ error: changeErr.message }, { status: 500 });
    if (!changed?.length) return NextResponse.json({ error: 'It was changed by somebody else just now. Look again.' }, { status: 409 });
    return NextResponse.json({ ok: true, expected_cash_cents: expected, variance_cents: after.variance_cents });
  }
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

  const { data: closedRows, error } = await supabase
    .from('pos_cash_sessions')
    .update(updatePayload)
    .eq('id', session_id)
    .eq('business_id', bid)
    .eq('status', 'open')
    .select('id');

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
  if (!closedRows?.length) {
    // Closed by another till between the look and the write.
    const { data: now, error: nowErr } = await supabase.from('pos_cash_sessions').select('*').eq('id', session_id).eq('business_id', bid).maybeSingle();
    if (nowErr) return NextResponse.json({ error: 'That could not be read. Try again.' }, { status: 500 })
    if (now?.status === 'closed') return isOwnClose(now, updatePayload.closed_at, body) ? NextResponse.json({ ok: true, already: true, expected_cash_cents: now.expected_cash_cents ?? null, variance_cents: now.variance_cents ?? null }) : NextResponse.json(closedElsewhere(now), { status: 409 });
    return NextResponse.json({ error: 'The register was not closed. Try again.' }, { status: 500 });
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
