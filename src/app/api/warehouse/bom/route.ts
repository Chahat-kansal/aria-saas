export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { productIdsByName } from '@/lib/inventory/product-by-name'

type SupabaseClient = ReturnType<typeof createServerSupabaseClient>;

async function verifyOwnership(supabase: SupabaseClient, userId: string, businessId: string) {
  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', businessId)
    .eq('user_id', userId)
    .single();
  return biz ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const biz = await verifyOwnership(supabase, user.id, business_id);
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data } = await supabase
    .from('warehouse_bom')
    .select('*, warehouse_bom_components(*)')
    .eq('business_id', business_id)
    .order('created_at', { ascending: false });

  return NextResponse.json({ boms: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json() as {
    business_id: string;
    finished_item_id?: string;
    finished_item_name: string;
    notes?: string;
    components: Array<{
      component_item_id?: string;
      component_item_name: string;
      quantity_required: number;
      unit: string;
      notes?: string;
    }>;
  };

  const { business_id, finished_item_id, finished_item_name, notes, components } = body;
  if (!business_id || !finished_item_name) {
    return NextResponse.json({ error: 'business_id and finished_item_name required' }, { status: 400 });
  }

  const biz = await verifyOwnership(supabase, user.id, business_id);
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Both item ids are NOT NULL, and finishing an assembly moves stock by them. The page sends names, so each
  // name is matched to a product; one that matches none is named instead of failing the save.
  const wanted = [{ id: finished_item_id, name: finished_item_name }, ...(components ?? []).map(c => ({ id: c.component_item_id, name: c.component_item_name }))];
  const ids = new Map<string, string>();
  if (wanted.some(w => !w.id)) {
    const byName = await productIdsByName(supabase, business_id, wanted.filter(w => !w.id).map(w => w.name));
    if ('error' in byName) return NextResponse.json({ error: byName.error }, { status: 500 });
    if (byName.missing.length) return NextResponse.json({ error: 'No product found called ' + byName.missing.join(', ') + '. Add it to your products first, or use its exact name.' }, { status: 400 });
    byName.ids.forEach((v, k) => ids.set(k, v));
  }
  const idFor = (id: string | undefined, name: string) => id ?? ids.get(name.trim().toLowerCase())!;

  const { data: bomData, error: bomErr } = await supabase
    .from('warehouse_bom')
    .insert({ business_id, finished_item_id: idFor(finished_item_id, finished_item_name), finished_item_name, notes: notes ?? null, version: 1, is_active: true })
    .select()
    .single();

  if (bomErr || !bomData) {
    return NextResponse.json({ error: bomErr?.message ?? 'Failed to create BOM' }, { status: 500 });
  }

  if (components && components.length > 0) {
    const rows = components.map(c => ({
      business_id,
      bom_id: bomData.id as string,
      component_item_id: idFor(c.component_item_id, c.component_item_name),
      component_item_name: c.component_item_name,
      quantity_required: c.quantity_required,
      unit: c.unit,
      notes: c.notes ?? null,
    }));
    const { error: compErr } = await supabase.from('warehouse_bom_components').insert(rows);
    if (compErr) {
      const { error: undoErr } = await supabase.from('warehouse_bom').delete().eq('id', bomData.id).eq('business_id', business_id);
      if (undoErr) console.error('[warehouse/bom] empty bill left behind:', undoErr.message);
      return NextResponse.json({ error: compErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({ bom: bomData }, { status: 201 });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const body = await req.json() as {
    business_id: string;
    is_active?: boolean;
    notes?: string;
    version?: number;
  };

  const { business_id } = body;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const biz = await verifyOwnership(supabase, user.id, business_id);
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const updates: Record<string, unknown> = {};
  if (body.is_active !== undefined) updates.is_active = body.is_active;
  if (body.notes !== undefined) updates.notes = body.notes;
  if (body.version !== undefined) updates.version = body.version;

  const { data, error } = await supabase
    .from('warehouse_bom')
    .update(updates)
    .eq('id', id)
    .eq('business_id', business_id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ bom: data });
}

export const GET = withErrorCapture('warehouse/bom', _GET)
export const POST = withErrorCapture('warehouse/bom', _POST)
export const PATCH = withErrorCapture('warehouse/bom', _PATCH)
