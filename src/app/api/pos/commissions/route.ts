export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — one commission row from the terminal. The handler keeps its own 'required' message.
const CommissionBody = z.object({
  business_id: zId.nullish(),
  sale_id: zId.nullish(),
  pos_user_name: z.string().nullish(),
  rule_id: zId.nullish(),
  sale_total_cents: zNumeric.nullish(),
  commission_rate: zNumeric.nullish(),
  commission_cents: zNumeric.nullish(),
}).passthrough();

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, CommissionBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, sale_id, pos_user_name, rule_id, sale_total_cents, commission_rate, commission_cents } = body;
  if (!business_id || !pos_user_name || !commission_cents) {
    return NextResponse.json({ error: 'business_id, pos_user_name, commission_cents required' }, { status: 400 });
  }

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // TILL-FIX-1 P3 — the till repeats the steps after a sale until they have all run: one commission per sale.
  if (sale_id) {
    const { data: done, error: doneErr } = await supabase.from('pos_commissions').select('*').eq('business_id', business_id).eq('sale_id', sale_id).limit(1);
    if (doneErr) return NextResponse.json({ error: doneErr.message }, { status: 500 });
    if (done?.length) return NextResponse.json({ commission: done[0], already: true });
  }

  const { data, error } = await supabase.from('pos_commissions').insert({
    business_id, sale_id: sale_id ?? null, pos_user_name,
    rule_id: rule_id ?? null, sale_total_cents, commission_rate, commission_cents,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ commission: data }, { status: 201 });
}

export const POST = withErrorCapture('pos/commissions', _POST)
