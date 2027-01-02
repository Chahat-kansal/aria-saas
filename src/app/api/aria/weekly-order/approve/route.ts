export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { claimWrites, releaseWrites, writesOf } from '@/lib/decisions/write-claims'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — approve a draft order with its lines as the owner edited them. The handler keeps its
// own 'draft_id and business_id required'.
const ApproveDraftBody = z.object({
  draft_id: z.string().nullish(),
  business_id: z.string().nullish(),
  items: z.array(z.unknown()).nullish(),
  even: z.string().nullish(), // M11P2
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ApproveDraftBody);
  if ('error' in parsed) return parsed.error;
  const { draft_id, business_id, items } = parsed.data;
  if (!draft_id || !business_id) return NextResponse.json({ error: 'draft_id and business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  // Recalculate totals from items (with manual_qty overrides)
  const updatedItems = (items || []).map((item: any) => ({
    ...item,
    total_cost_cents: (item.manual_qty ?? item.suggested_qty) * (item.unit_cost_cents || 0),
  }));
  const totalCost = updatedItems.reduce((s: number, i: any) =>
    s + ((i.manual_qty ?? i.suggested_qty) * (i.unit_cost_cents || 0)), 0);

  // M11P2 — another order for the same item was approved since this one was drawn up: say so, and ask.
  const { data: made, error: madeErr } = await supabase.from('purchase_order_drafts').select('created_at').eq('id', draft_id).eq('business_id', business_id).maybeSingle();
  if (madeErr) return NextResponse.json({ error: madeErr.message }, { status: 500 });
  const ref = 'draft:' + draft_id;
  const may = await claimWrites(business_id, { ref, who: 'Weekly order', made_at: made?.created_at ?? null, writes: writesOf({ items: updatedItems }) }, parsed.data.even);
  if (!may.ok) return NextResponse.json({ error: may.says, already: true, even: may.even, first: may.first }, { status: 409 });

  const { data: draft, error } = await supabase.from('purchase_order_drafts')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      items: updatedItems,
      total_cost_cents: totalCost,
    })
    .eq('id', draft_id).eq('business_id', business_id)
    .select().single();

  if (error) { await releaseWrites(business_id, ref); return NextResponse.json({ error: error.message }, { status: 500 }); }
  return NextResponse.json({ draft });
}

export const POST = withErrorCapture('aria/weekly-order/approve', _POST)
