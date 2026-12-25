export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function verifySupplier(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, supplierId: string) {
  const { data } = await supabase
    .from('pos_suppliers')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', supplierId)
    .single();
  if (!data || (data.businesses as any).user_id !== userId) return null;
  return data;
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rec = await verifySupplier(supabase, user.id, params.id);
  if (!rec) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await req.json();
  // Only columns pos_suppliers has. Naming one it does not have (updated_at was always sent) refused the whole edit.
  const EDITABLE = ['name', 'contact_name', 'email', 'phone', 'address', 'notes', 'delivery_days', 'order_cutoff_days', 'region', 'short_code', 'order_email', 'custom_columns'];
  const patch = Object.fromEntries(Object.entries(body as Record<string, unknown>).filter(([k]) => EDITABLE.includes(k)));
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Nothing here can be saved' }, { status: 400 });

  const { data, error: e } = await supabase
    .from('pos_suppliers')
    .update(patch)
    .eq('id', params.id)
    .select()
    .single();

  if (e) return NextResponse.json({ error: e.message }, { status: 500 });
  return NextResponse.json({ supplier: data });
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rec = await verifySupplier(supabase, user.id, params.id);
  if (!rec) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // This set pos_suppliers.is_active, a column that does not exist: every press failed, and the page closed as if it had worked.
  // Switching a supplier off needs ddl-pack/23 block 4. Until then nothing is touched and the owner is told.
  return NextResponse.json({ error: 'A supplier cannot be switched off here yet. Nothing was changed.' }, { status: 409 })
}

export const PATCH = withErrorCapture('warehouse/suppliers/[id]', _PATCH)
export const DELETE = withErrorCapture('warehouse/suppliers/[id]', _DELETE)
