export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows, readAll } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { generateInsight } from '@/lib/aria-insights';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { toAESTStart, toAESTEnd } from '@/lib/date-au'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ rows: [], insight: null });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const from = searchParams.get('from') ?? new Date(Date.now() - 29 * 86400000).toISOString().split('T')[0];
  const to   = searchParams.get('to')   ?? new Date().toISOString().split('T')[0];

  // INTEL-COMPUTE-3 — naive UTC boundary (no offset) fixed to AEST via toAESTStart/toAESTEnd.
  const tz = await resolveBusinessTimezone(bid);
  type Sale = { total_amount: number | null; payment_method: string; status: string; served_by: string | null; discount_amount: number | null };
  let saleRows: Sale[];
  try {
    saleRows = await readAll<Sale>((a, b) => supabase
      .from('pos_sales')
      .select('id, total_amount, payment_method, status, served_by, discount_amount')
      .eq('business_id', bid)
      .in('status', ['completed', 'refunded'])
      .gte('created_at', toAESTStart(from, tz))
      .lte('created_at', toAESTEnd(to, tz))
      .order('id').range(a, b));
  } catch (e) { return NextResponse.json({ error: 'The sales could not be read: ' + (e as Error).message }, { status: 500 }); }

  // Also load action log for voids / no-sale-opens
  const { data: actionLogRaw } = await allRows(supabase
    .from('pos_action_log')
    .select('action_type, user_id')
    .eq('business_id', bid)
    .gte('created_at', toAESTStart(from))
    .lte('created_at', toAESTEnd(to))
    .in('action_type', ['void', 'refund', 'no_sale_open', 'discount_apply']).order('id'));
  const actionLog = actionLogRaw ?? [];

  const cashierMap = new Map<string, {
    name: string; sales: number; transactions: number;
    voids: number; refunds: number; noSaleOpens: number; discountTotal: number;
  }>();

  for (const s of saleRows) {
    const key = (s as any).served_by ?? 'Unknown';
    const e = cashierMap.get(key) ?? { name: key, sales: 0, transactions: 0, voids: 0, refunds: 0, noSaleOpens: 0, discountTotal: 0 };
    // INTEL-COMPUTE-3 — was `!== 'voided' && !== 'refunded'`, which still counted draft (held/
    // parked cart) rows as a cashier's revenue. status === 'completed' is the canonical filter.
    const amt = s.total_amount ?? 0;
    if (s.status === 'completed') {
      e.sales += amt;
      e.transactions += 1;
    } else if (s.status === 'refunded') {
      e.refunds += 1;
    }
    e.discountTotal += (s as any).discount_amount ?? 0;
    cashierMap.set(key, e);
  }

  for (const a of (actionLog as Array<{ action_type: string; user_id: string }>)) {
    const key = a.user_id ?? 'Unknown';
    const e = cashierMap.get(key) ?? { name: key, sales: 0, transactions: 0, voids: 0, refunds: 0, noSaleOpens: 0, discountTotal: 0 };
    if (a.action_type === 'void') e.voids += 1;
    else if (a.action_type === 'refund') e.refunds += 1;
    else if (a.action_type === 'no_sale_open') e.noSaleOpens += 1;
    cashierMap.set(key, e);
  }

  const rows = Array.from(cashierMap.values())
    .map(r => ({ ...r, avg_sale: r.transactions > 0 ? r.sales / r.transactions : 0 }))
    .sort((a, b) => b.sales - a.sales);

  let insight: { bullets: string[] } | null = null;
  try {
    const top = rows[0];
    const res = await generateInsight({
      business_id: bid,
      context: `cashier_report top_cashier="${top?.name ?? ''}" revenue=${top?.sales ?? 0} transactions=${top?.transactions ?? 0}`,
      data: { rows: rows.slice(0, 3) },
      maxBullets: 2,
    });
    insight = { bullets: res.bullets };
  } catch { /* insight is optional */ }

  return NextResponse.json({ rows, insight });
}

export const GET = withErrorCapture('pos/reports/cashier', _GET)
