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
  type Sale = { id: string; total_amount: number | null; payment_method: string; status: string; served_by: string | null; discount_amount: number | null };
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

  // MS-WATCH — cancelled sales and drawer openings come from pos_audit_log, where the till writes them. This read pos_action_log, which nothing
  // writes them to, so both columns were 0 for everybody. Discounts taken off a line are on the line: the sale's own figure holds only offers and rewards.
  const [audit, users, lines] = await Promise.all([
    allRows(supabase.from('pos_audit_log').select('id, action, pos_user_id').eq('business_id', bid).in('action', ['void', 'drawer_opened'])
      .gte('created_at', toAESTStart(from, tz)).lte('created_at', toAESTEnd(to, tz)).order('id')),
    allRows(supabase.from('pos_users').select('id, name, display_name').eq('business_id', bid).order('id')),
    allRows(supabase.from('pos_sale_items').select('id, sale_id, quantity, unit_price, discount_percent').eq('business_id', bid).gt('discount_percent', 0)
      .gte('created_at', toAESTStart(from, tz)).lte('created_at', toAESTEnd(to, tz)).order('id')),
  ]);
  for (const r of [audit, users, lines]) if (r.error) return NextResponse.json({ error: 'The report could not be read: ' + r.error.message }, { status: 500 });
  // A sale carries the name; the audit log carries the person. Joined by whichever of their names the sales use.
  const onSales = new Set(saleRows.map(s => s.served_by));
  const nameOf = new Map((users.data as Array<{ id: string; name: string | null; display_name: string | null }>).map(u => [u.id, [u.display_name, u.name].find(x => x && onSales.has(x)) ?? u.display_name ?? u.name ?? 'Unknown']));
  const lineOff = new Map<string, number>();
  for (const l of lines.data as Array<{ sale_id: string; quantity: number | null; unit_price: number | null; discount_percent: number | null }>) lineOff.set(l.sale_id, (lineOff.get(l.sale_id) ?? 0) + (Number(l.unit_price) || 0) * (Number(l.quantity) || 0) * (Number(l.discount_percent) || 0) / 100);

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
    e.discountTotal += (Number(s.discount_amount) || 0) + (s.status === 'completed' ? lineOff.get(s.id) ?? 0 : 0);
    cashierMap.set(key, e);
  }

  for (const a of audit.data as Array<{ action: string; pos_user_id: string | null }>) {
    const key = (a.pos_user_id && nameOf.get(a.pos_user_id)) || 'Unknown';
    const e = cashierMap.get(key) ?? { name: key, sales: 0, transactions: 0, voids: 0, refunds: 0, noSaleOpens: 0, discountTotal: 0 };
    if (a.action === 'void') e.voids += 1;
    else e.noSaleOpens += 1;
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
