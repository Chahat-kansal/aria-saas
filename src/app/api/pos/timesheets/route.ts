export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server'
import { getBid } from '@/lib/auth/get-bid'
import { ownerRoute } from '@/lib/staff/team-actor';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { deviceTime } from '@/lib/pos/register-sync'
import { computeHours } from '@/lib/staff/timesheets'
import { resolveHourlyRateCents } from '@/lib/staff/pay-rates'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueHm } from '@/lib/ui/venue-time'
import { z } from 'zod'
import { validateBody, zId, zNumeric, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

// M21 — clock in: a staff id, or the staff member's name to resolve. The handler keeps its own messages.
const TimesheetPostBody = z.object({
  staff_id: z.string().nullish(),
  staff_name: z.string().nullish(),
}).passthrough()

// M21 — clock out (with optional break minutes) or approve a session. The handler keeps its own messages.
const TimesheetPatchBody = z.object({
  session_id: zId.nullish(),
  break_minutes: zNumeric.nullish(),
  approve: zFlag.nullish(),
  // M34 — clocked out on a till with no signal: when it happened, not when it arrived.
  clock_out_at: z.string().nullish(),
}).passthrough()


/** The saved row, with the wage columns blanked unless the owner is asking. */
async function withoutPay<T extends object>(row: T): Promise<T> {
  return 'denied' in await ownerRoute() ? { ...row, pay_rate_cents: null, total_pay_cents: null } : row
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ sessions: [] });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');

  const to = toParam ? new Date(toParam) : new Date();
  const from = fromParam ? new Date(fromParam) : new Date(to.getTime() - 14 * 24 * 60 * 60 * 1000);

  const { data, error } = await allRows(supabase
    .from('pos_timesheets')
    .select('id, business_id, staff_id, staff_name, clock_in, clock_out, break_minutes, pay_rate_cents, notes, created_at, approved, approved_at, status')
    .eq('business_id', bid)
    .gte('clock_in', from.toISOString())
    .lte('clock_in', to.toISOString())
    .order('clock_in', { ascending: false }).order('id'));

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Compute total_minutes for the client (clock_in → clock_out diff)
  const sessions = (data ?? []).map((s) => {
    const total_minutes = s.clock_out
      ? Math.round((new Date(s.clock_out as string).getTime() - new Date(s.clock_in as string).getTime()) / 60000) - (s.break_minutes ?? 0)
      : null;
    return { ...s, total_minutes };
  });
  // The till's own screen: who is on and for how long. What people are paid is the owner's (founder, 23 Dec 2026).
  if ('denied' in await ownerRoute()) return NextResponse.json({ sessions: sessions.map(s => ({ ...s, pay_rate_cents: null })) });

  return NextResponse.json({ sessions });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, TimesheetPostBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  let { staff_id } = body
  const { staff_name } = body

  // INTEL-COMPUTE-1 — the real caller of this route (dashboard/staff/page.tsx's ClockWidget) only
  // ever sends staff_name, never staff_id — every clock-in attempt through it previously failed
  // outright with "staff_id required". pos_timesheets.staff_id has no FK constraint (confirmed live
  // via information_schema), so resolving a real staff_members row by name and using its id is a
  // safe, additive fix rather than a schema change. This is also what makes it possible to resolve
  // a REAL pay rate below instead of leaving pay_rate_cents unset (the exact inverse of the
  // PAYROLL-HOURS-FIX-1 bug: that one produced correct pay/0 hours, this path was producing
  // 0 pay/correct hours for any shift clocked in here).
  let resolvedStaffMemberId: string | null = null
  if (!staff_id) {
    if (!staff_name?.trim()) return NextResponse.json({ error: 'staff_name or staff_id required' }, { status: 400 });
    const { data: members } = await supabase.from('staff_members')
      .select('id, first_name, last_name').eq('business_id', bid).eq('status', 'active')
    const match = (members ?? []).find(m => `${m.first_name} ${m.last_name}`.trim().toLowerCase() === staff_name.trim().toLowerCase())
    if (!match) {
      return NextResponse.json({ error: `No active staff member named "${staff_name.trim()}" found for this business — ask your manager to add you in Staff settings first.` }, { status: 404 });
    }
    staff_id = match.id
    resolvedStaffMemberId = match.id
  } else {
    // Caller supplied a real staff_id directly (e.g. a future picker-based caller) — still resolve
    // its staff_member_id for the rate lookup below if it happens to already be one.
    resolvedStaffMemberId = staff_id
  }

  // Check for existing open session
  const { data: existing } = await supabase
    .from('pos_timesheets')
    .select('id')
    .eq('staff_id', staff_id)
    .eq('business_id', bid)
    .is('clock_out', null)
    .maybeSingle();

  if (existing) return NextResponse.json({ error: 'Staff member already clocked in' }, { status: 409 });

  const tz = await resolveBusinessTimezone(bid) // TEAM-1 — the venue's evening and weekend, not the server's
  const payRateCents = resolvedStaffMemberId
    ? await resolveHourlyRateCents(bid, resolvedStaffMemberId, new Date(), venueHm(new Date().toISOString(), tz), tz)
    : 0

  // pos_timesheets.staff_name is NOT NULL: clocking in by staff_id alone was refused.
  let clockInName = staff_name?.trim() || ''
  if (!clockInName) {
    const { data: who, error: whoErr } = await supabase.from('staff_members')
      .select('first_name, last_name').eq('id', staff_id).eq('business_id', bid).maybeSingle()
    if (whoErr) return NextResponse.json({ error: whoErr.message }, { status: 500 })
    clockInName = [who?.first_name, who?.last_name].filter(Boolean).join(' ').trim()
    if (!clockInName) return NextResponse.json({ error: 'staff_name required' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('pos_timesheets')
    .insert({
      staff_id,
      staff_member_id: resolvedStaffMemberId,
      staff_name: clockInName,
      business_id: bid,
      clock_in: new Date().toISOString(),
      pay_rate_cents: payRateCents,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ session: await withoutPay(data), pay_rate_resolved: payRateCents > 0 });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, TimesheetPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { session_id, break_minutes } = body;
  if (!session_id) return NextResponse.json({ error: 'session_id required' }, { status: 400 });

  // Approval: manager approves a completed timesheet
  if (body.approve) {
    // Clocking on and off is the till's; approving hours for pay is the owner's.
    const g = await ownerRoute()
    if ('denied' in g) return g.denied
    // APPROVE-FIX-1 — zero rows is not a success: an unfinished or unknown shift must not answer ok:true.
    const { data: approvedRows, error } = await supabase.from('pos_timesheets')
      .update({ approved: true, approved_at: new Date().toISOString(), status: 'approved' })
      .eq('id', session_id).eq('business_id', bid).not('clock_out', 'is', null).select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!approvedRows?.length) return NextResponse.json({ error: 'That shift was not found, or is still open.' }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  // Fetch session to verify it's open
  const { data: session, error: fetchError } = await supabase
    .from('pos_timesheets')
    .select('id, clock_in, pay_rate_cents')
    .eq('id', session_id)
    .eq('business_id', bid)
    .is('clock_out', null)
    .single();

  if (fetchError || !session) return NextResponse.json({ error: 'Open session not found' }, { status: 404 });

  const said = new Date(deviceTime(body.clock_out_at));
  const now = body.clock_out_at && said.getTime() >= new Date(String(session.clock_in)).getTime() ? said : new Date();
  const breakMins = break_minutes !== undefined ? Number(break_minutes) : 0;
  const clockOutTime = now.toISOString();
  const hoursWorked = computeHours(String(session.clock_in), clockOutTime, breakMins);
  const totalPayCents = Math.round(hoursWorked * (Number(session.pay_rate_cents) || 0));

  const updates: Record<string, unknown> = {
    clock_out: clockOutTime,
    break_minutes: breakMins,
    hours_worked: hoursWorked,
    total_pay_cents: totalPayCents,
    status: 'pending',
  };

  const { data, error } = await supabase
    .from('pos_timesheets')
    .update(updates)
    .eq('id', session_id)
    .eq('business_id', bid)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ session: await withoutPay(data) });
}

export const GET = withErrorCapture('pos/timesheets', _GET)
export const POST = withErrorCapture('pos/timesheets', _POST)
export const PATCH = withErrorCapture('pos/timesheets', _PATCH)