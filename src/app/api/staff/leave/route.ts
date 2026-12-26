import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { leaveToShown, leaveToStored } from '@/lib/staff/leave-status'
import { managerFor } from '@/lib/staff/team-actor'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), staff_id: z.string().optional(), status: z.string().optional() }).passthrough()

// LIVE-REPAIR-4 B1 — the body used to be spread whole into the insert/update, so a caller could
// write business_id, id or created_at. Writes are now built from this allow-list of staff_leave
// columns (database.types.ts) minus id, business_id, created_at, updated_at. business_id always
// comes from the verified owner context. Every column a caller could set before stays writable.
const LEAVE_FIELDS = [
  'approved_at', 'approved_by', 'days_taken', 'end_date', 'leave_type', 'notes', 'return_date',
  'staff_id', 'staff_name', 'start_date', 'status', 'swap_shift_date', 'swap_type', 'swap_with_staff_id',
] as const

const LeaveBody = z.object({
  approved_at: z.string().nullish(),
  approved_by: z.string().nullish(),
  days_taken: zNumeric.nullish(),
  end_date: z.string().nullish(),
  leave_type: z.string().nullish(),
  notes: z.string().nullish(),
  return_date: z.string().nullish(),
  staff_id: z.string().nullish(),
  staff_name: z.string().nullish(),
  start_date: z.string().nullish(),
  status: z.string().nullish(),
  swap_shift_date: z.string().nullish(),
  swap_type: z.string().nullish(),
  swap_with_staff_id: z.string().nullish(),
}).passthrough()

function pickLeaveFields(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of LEAVE_FIELDS) if (k in raw) out[k] = k === 'status' && raw[k] != null ? leaveToStored(raw[k]) : raw[k]
  return out
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function verifyStaffOwnership(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string,
  staffId: string
) {
  // LIVE-REPAIR-4 — .maybeSingle(): an unknown staff id is 0 rows (null → 404/403), and a real read
  // error is thrown so withErrorCapture answers 500 instead of it reading as "not yours".
  const { data, error } = await supabase
    .from('staff_members')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', staffId)
    .maybeSingle();
  if (error) throw new Error(`staff ownership check failed: ${error.message}`);
  if (!data || (data.businesses as any).user_id !== userId) return null;
  return data;
}

// staff_id and swap_with_staff_id both point at staff_members: every one present in a write must be
// a staff member of the same business as the leave row. Returns true when they all are.
async function referencedStaffInBusiness(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string,
  businessId: unknown,
  body: Record<string, unknown>,
  skip: (string | null)[] = [],
): Promise<boolean> {
  for (const k of ['staff_id', 'swap_with_staff_id'] as const) {
    const v = body[k];
    if (typeof v !== 'string' || v === '' || skip.includes(v)) continue;
    const target = await verifyStaffOwnership(supabase, userId, v);
    if (!target || target.business_id !== businessId) return false;
  }
  return true;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { supabaseAdmin } = await import('@/lib/supabase-admin');
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const staff_id = searchParams.get('staff_id');
  const status = searchParams.get('status');

  // Get business_id for this owner
  const { data: ownBiz, error: ownErr } = await supabase.from('businesses').select('id')
    .eq('user_id', user.id).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 });
  // TEAM-3 — not the owner: a staff member gets in only if the owner has let them approve leave.
  const mgr = ownBiz ? null : await managerFor(user.id, 'approve_leave')
  if (!ownBiz && !mgr) return NextResponse.json({ error: 'No business' }, { status: 404 });
  if (mgr && 'denied' in mgr) return mgr.denied
  const biz = { id: ownBiz ? String(ownBiz.id) : (mgr as { actor: { businessId: string } }).actor.businessId }

  // Build query — join staff_members to get name
  let q = supabaseAdmin.from('staff_leave')
    .select('*, staff_members!staff_leave_staff_id_fkey(first_name, last_name, mobile)')
    .eq('business_id', biz.id)
    .order('start_date', { ascending: false });

  if (staff_id) q = q.eq('staff_id', staff_id);
  if (status && status !== 'all') q = q.eq('status', leaveToStored(status));

  // Two foreign keys lead to staff_members (the person, and who they swap with); unnamed, the read is refused.
  const { data, error: leaveErr } = await q;
  if (leaveErr) return NextResponse.json({ error: leaveErr.message }, { status: 500 });

  // Flatten staff name into each row
  const leave = (data ?? []).map((r: Record<string, unknown>) => {
    const sm = r.staff_members as { first_name: string; last_name: string; mobile?: string | null } | null;
    return { ...leaveToShown(r), texts: !!sm?.mobile, staff_name: sm ? `${sm.first_name} ${sm.last_name}` : null, staff_members: undefined };
  });

  return NextResponse.json({ leave });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, LeaveBody);
  if ('error' in parsed) return parsed.error;
  const body = pickLeaveFields(parsed.data as Record<string, unknown>);
  const { staff_id, leave_type, start_date, end_date } = body as Record<string, string | undefined>;
  if (!staff_id || !leave_type || !start_date || !end_date) {
    return NextResponse.json({ error: 'staff_id, leave_type, start_date, end_date required' }, { status: 400 });
  }

  const ownership = await verifyStaffOwnership(supabase, user.id, staff_id);
  if (!ownership) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await referencedStaffInBusiness(supabase, user.id, ownership.business_id, body, [staff_id]))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // TEAM-8 — counted the one way (leave-count.ts) unless a number was given: only days they would have worked, never a public holiday.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || !/^\d{4}-\d{2}-\d{2}$/.test(end_date) || end_date < start_date) return NextResponse.json({ error: 'The last day has to be on or after the first day.' }, { status: 400 });
  const days_taken = body.days_taken ?? (await (await import('@/lib/staff/leave-count-load')).loadLeaveCounter(String(ownership.business_id), [staff_id], start_date, end_date)).count(staff_id, start_date, end_date)?.days ?? null;

  const { data, error: e } = await supabase.from('staff_leave').insert({
    ...(body as { leave_type: string; start_date: string; end_date: string }),
    business_id: ownership.business_id,
    days_taken,
  }).select().single();
  if (e) return NextResponse.json({ error: e.message }, { status: 500 });

  // TEAM-3 — this used to mark the person 'on_leave' when approved leave covered today. Nothing ever marked them back, so after one day
  // off they were gone from the roster, cover and their own app. The leave row already keeps them off those dates.
  return NextResponse.json({ leave: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, LeaveBody);
  if ('error' in parsed) return parsed.error;
  const body = pickLeaveFields(parsed.data as Record<string, unknown>);

  // Verify ownership via staff_id
  const { data: leaveRow } = await supabase.from('staff_leave').select('staff_id').eq('id', id).single();
  if (!leaveRow) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const ownership = await verifyStaffOwnership(supabase, user.id, leaveRow.staff_id);
  if (!ownership) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // Re-pointing the leave (staff_id) or the swap partner (swap_with_staff_id) at another staff
  // member: that staff member must be in the same business.
  if (!(await referencedStaffInBusiness(supabase, user.id, ownership.business_id, body, [leaveRow.staff_id]))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { data, error: e } = await supabase.from('staff_leave').update(body).eq('id', id).select().single();
  if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  return NextResponse.json({ leave: data });
}

export const GET = withErrorCapture('staff/leave', _GET)
export const POST = withErrorCapture('staff/leave', _POST)
export const PATCH = withErrorCapture('staff/leave', _PATCH)
