export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { isMonthly } from '@/lib/money/made';
import { validateOptionalBody } from '@/lib/api/validate';

// M21 — the owner's full list of manual expenses (replace-all). The handler keeps its own row filtering.
const ExpensesBody = z.object({
  expenses: z.array(z.unknown()).nullish(),
}).passthrough();

interface ExpenseInput { label: string; amount: number | string }

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ expenses: [] });

  const { data } = await allRows(supabase.from('business_expenses')
    .select('id, label, amount, sort_order, expense_date, date, supplier_invoice_id, created_at')
    .eq('business_id', bid)
    .order('sort_order', { ascending: true }).order('id'));

  // MS-MONEY — this list is the monthly costs. Receipts and dated bills live in the same table and are not monthly.
  return NextResponse.json({ expenses: (data ?? []).filter(isMonthly).map(({ id, label, amount, sort_order }) => ({ id, label, amount, sort_order })) });
}

async function _PUT(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, ExpensesBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  // LIVE-REPAIR-4 B4 — a missing `expenses` used to be read as [] and wiped every expense. Only an
  // explicit array may replace the list; an explicit [] still clears it, as before.
  if (!Array.isArray(body.expenses)) {
    return NextResponse.json({ error: 'expenses array required' }, { status: 400 });
  }
  const incoming = body.expenses as ExpenseInput[];

  // Replace-all semantics, made failure-safe: note the current rows, insert the new list, and only
  // then delete the old rows by id. A failed insert leaves the old list in place (it used to delete
  // first, unchecked, so a failed insert left zero rows).
  const { data: existing, error: existingErr } = await allRows(supabaseAdmin.from('business_expenses')
    .select('id, expense_date, date, supplier_invoice_id, created_at').eq('business_id', bid).order('id'));
  if (existingErr) return NextResponse.json({ error: existingErr.message }, { status: 500 });
  // Only the rows this list shows are replaced. Saving used to delete every receipt too, and write it back as a monthly cost.
  const oldIds = (existing ?? []).filter(isMonthly).map(r => r.id as string);

  async function deleteOld(): Promise<NextResponse | null> {
    if (oldIds.length === 0) return null;
    const { error: delErr } = await supabaseAdmin.from('business_expenses')
      .delete().eq('business_id', bid).in('id', oldIds);
    return delErr ? NextResponse.json({ error: delErr.message }, { status: 500 }) : null;
  }

  if (incoming.length === 0) return (await deleteOld()) ?? NextResponse.json({ expenses: [] });

  const rows = incoming
    .filter(e => typeof e.label === 'string' && e.label.trim().length > 0)
    .map((e, i) => ({
      business_id: bid,
      label: e.label.trim().slice(0, 80),
      amount: Number(e.amount) || 0,
      sort_order: i,
    }));
  if (rows.length === 0) return (await deleteOld()) ?? NextResponse.json({ expenses: [] });

  const { data, error } = await supabaseAdmin.from('business_expenses')
    .insert(rows).select('id, label, amount, sort_order');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const delFail = await deleteOld();
  if (delFail) return delFail;
  return NextResponse.json({ expenses: data ?? [] });
}

export const GET = withErrorCapture('business-expenses', _GET);
export const PUT = withBusinessContext('business-expenses', _PUT);
