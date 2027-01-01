export const dynamic = 'force-dynamic';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { sweepSoon } from '@/lib/bookings/waitlist'
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { openBillOnTable } from '@/lib/pos/open-bills'

// LIVE-REPAIR-5 A4 — PATCH deleted three keys from the body and wrote the rest. Writable is now an
// allow-list: live pos_tables columns (18 Dec 2026) minus id, business_id, created_at and
// updated_at (set below).
const TABLE_WRITABLE = [
  'table_number', 'name', 'zone', 'capacity', 'status', 'current_sale_id', 'occupied_since', 'notes',
  'pos_x', 'pos_y', 'shape', 'section', 'seats', 'seated_at', 'is_guest_selectable', 'seating_area',
  'display_name', 'rotation', 'width', 'height', 'archived_at', 'element_type',
] as const
const TablePatchBody = z.object({}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

type Params = { params: Promise<{ id: string }> }

async function _PATCH(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, TablePatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of TABLE_WRITABLE) if (k in raw) body[k] = raw[k];
  // POS-2 — a table with an unpaid bill cannot be freed, given another bill, or put away: the bill would be off the plan.
  if (((body.status && body.status !== 'occupied') || 'current_sale_id' in body || body.archived_at) && await openBillOnTable(bid, id)) {
    return NextResponse.json({ error: 'This table has an unpaid bill. Pay it, move it or close it first.' }, { status: 409 })
  }
  // A freed table lets go of its bill and its clock; it kept both, so it still looked busy.
  if (body.status === 'available') Object.assign(body, { current_sale_id: null, occupied_since: null, seated_at: null })
  if (body.status === 'occupied' && !('occupied_since' in body)) body.occupied_since = new Date().toISOString()
  body.updated_at = new Date().toISOString()

  const { data, error } = await supabase
    .from('pos_tables')
    .update(body)
    .eq('id', id)
    .eq('business_id', bid)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (body.status === 'available') sweepSoon(bid) // MS-BOOK — somebody may be waiting for it
  return NextResponse.json({ ok: true, table: data });
}

async function _DELETE(_req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  if (await openBillOnTable(bid, id)) return NextResponse.json({ error: 'This table has an unpaid bill. Pay it, move it or close it first.' }, { status: 409 })
  const { error } = await supabase.from('pos_tables').delete().eq('id', id).eq('business_id', bid);
  // BOOKINGS-MOCKUP-MATCH — never hard-delete a table with historical bookings (RULE0: don't
  // lose data). Postgres 23503 = foreign key violation (bookings.table_id references this row).
  if (error) {
    if (error.code === '23503') {
      return NextResponse.json({ error: 'This table has booking history — archive it instead of deleting.' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true });
}

export const PATCH  = withErrorCapture('pos/tables/[id]', _PATCH)
export const DELETE = withErrorCapture('pos/tables/[id]', _DELETE)
