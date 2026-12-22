import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — a staff document record. The handler keeps its own 'staff_id, document_type, document_name required'.
const StaffDocumentBody = z.object({
  staff_id: zId.nullish(),
  business_id: zId.nullish(),
  document_type: z.string().nullish(),
  document_name: z.string().nullish(),
  file_url: z.string().nullish(),
  file_size: zNumeric.nullish(),
  expiry_date: z.string().nullish(),
  notes: z.string().nullish(),
}).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function verifyStaffOwnership(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string,
  staffId: string
) {
  const { data } = await supabase
    .from('staff_members')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', staffId)
    .maybeSingle();
  if (!data || (data.businesses as any).user_id !== userId) return null;
  return data;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, StaffDocumentBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { staff_id, document_type, document_name, file_url, file_size, expiry_date, notes } = body;

  if (!staff_id || !document_type || !document_name) {
    return NextResponse.json({ error: 'staff_id, document_type, document_name required' }, { status: 400 });
  }

  const ownership = await verifyStaffOwnership(supabase, user.id, staff_id as string);
  if (!ownership) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data, error: e } = await supabase.from('staff_documents').insert({
    // LIVE-REPAIR-4 A5 — always the verified staff member's business; never the body's.
    business_id: ownership.business_id,
    staff_id, document_type, document_name,
    file_url: file_url ?? null,
    file_size: file_size ?? null,
    expiry_date: expiry_date ?? null,
    notes: notes ?? null,
  }).select().single();

  if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  return NextResponse.json({ document: data });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // Verify doc belongs to a staff member owned by this user
  const { data: doc, error: docErr } = await supabase.from('staff_documents')
    .select('id, staff_id')
    .eq('id', id)
    .maybeSingle();
  if (docErr) return NextResponse.json({ error: docErr.message }, { status: 500 });
  if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const ownership = await verifyStaffOwnership(supabase, user.id, doc.staff_id);
  if (!ownership) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { error: delErr } = await supabase.from('staff_documents').delete().eq('id', id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// TEAM-1 — the owner says they have seen the real certificate.
const CheckBody = z.object({ id: zId }).passthrough()
async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = await validateBody(req, CheckBody);
  if ('error' in parsed) return parsed.error;
  const id = String(parsed.data.id);
  const { data: doc, error: docErr } = await supabase.from('staff_documents').select('id, staff_id').eq('id', id).maybeSingle();
  if (docErr) return NextResponse.json({ error: docErr.message }, { status: 500 });
  if (!doc || !(await verifyStaffOwnership(supabase, user.id, doc.staff_id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { error: e } = await supabase.from('staff_documents').update({ is_verified: true, verified_by: user.id, verified_at: new Date().toISOString() }).eq('id', id);
  return e ? NextResponse.json({ error: e.message }, { status: 500 }) : NextResponse.json({ ok: true });
}

export const PATCH = withErrorCapture('staff/documents', _PATCH)
export const POST = withErrorCapture('staff/documents', _POST)
export const DELETE = withErrorCapture('staff/documents', _DELETE)
