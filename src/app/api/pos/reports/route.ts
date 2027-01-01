export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { dayRunsOver, tradingDate, tradingWindow } from '@/lib/money/trading-day'
import { tradingDayWords } from '@/lib/money/made'
import { businessToday, addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { readAll } from '@/lib/pos/read-all'
import { venueDailySeries } from '@/lib/pos/daily-series'
import { REPORTABLE_STATUSES } from '@/lib/pos/revenue'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ days: z.string().optional(), from: z.string().optional(), to: z.string().optional() }).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  // FIX-SWEEP-A P12 (RULE 7) — a failed read throws (→ 500) instead of reading as "no business".
  const { data: active, error: activeErr } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (activeErr) throw new Error('active business read failed: ' + activeErr.message);
  if (active?.business_id) return active.business_id as string;
  const { data, error } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('business read failed: ' + error.message);
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ summary: null, daily: [] });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  // FIX-SWEEP-A P12 — the venue's calendar, not the server's. Defaults and day boundaries use the
  // business's own zone; `?days=N` (additive) asks for the N venue days ending today, zero-filled, so a
  // client never has to work out "today" from its own or the server's clock.
  const tz = await resolveBusinessTimezone(bid);
  const daysParam = Number(searchParams.get('days'));
  const days = Number.isInteger(daysParam) && daysParam > 0 && daysParam <= 92 ? daysParam : null;
  // MS-MONEY — "the last N days" is what Home asks for, and it is the shop's own trading days: one that closes at 2 am ends its day at 2 am.
  // Dates somebody names (from, to) stay calendar dates, as every report and tax figure does.
  const over = days && !searchParams.get('from') && !searchParams.get('to') ? await dayRunsOver(bid) : 0;
  const today = over ? tradingDate(new Date(), tz, over) : businessToday(tz);
  const from = searchParams.get('from') ?? (days ? addDaysYmd(today, -(days - 1)) : addDaysYmd(today, -30));
  const to = searchParams.get('to') ?? today;

  // INTEL-COMPUTE-2 — status filter was already canonical; boundary was a naive UTC-day string
  // (no offset). toAESTStart/toAESTEnd give the real local trading day, the same canonical boundary
  // getRevenueSnapshot() uses — this feeds RetailDashboard's top-of-page "Revenue today/this week" KPI.
  const span = tradingWindow(from, to, tz, over);
  let rows: Array<{ id: string; total_amount: number | null; tax_amount: number | null; discount_amount: number | null; payment_method: string | null; created_at: string; status: string }>;
  try { rows = await readAll((a, b) => supabase
    .from('pos_sales')
    .select('id, total_amount, tax_amount, discount_amount, payment_method, created_at, status')
    .eq('business_id', bid)
    .in('status', REPORTABLE_STATUSES)
    .not('sale_number', 'is', null)
    .gte('created_at', span.start)
    .lte('created_at', span.end)
    .order('created_at').order('id').range(a, b)); }
  // FIX-SWEEP-A P12 (RULE 7) — a failed read used to report $0 for the period.
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }

  const totalRevenue = rows.reduce((s, r) => s + (r.total_amount ?? 0), 0);
  const totalTax = rows.reduce((s, r) => s + (r.tax_amount ?? 0), 0);
  const totalDiscount = rows.reduce((s, r) => s + (r.discount_amount ?? 0), 0);
  const cashSales = rows.filter(r => r.payment_method === 'cash').reduce((s, r) => s + (r.total_amount ?? 0), 0);
  const cardSales = rows.filter(r => r.payment_method === 'card').reduce((s, r) => s + (r.total_amount ?? 0), 0);

  // FIX-SWEEP-A P12 — grouped by the VENUE's day (was `created_at.slice(0, 10)`, the UTC day).
  const daily = venueDailySeries(rows, tz, days ? { from, to } : undefined, over);

  return NextResponse.json({
    summary: {
      total_revenue: totalRevenue, total_tax: totalTax, total_discount: totalDiscount,
      transaction_count: rows.length, cash_sales: cashSales, card_sales: cardSales,
      avg_transaction: rows.length ? totalRevenue / rows.length : 0,
    },
    daily,
    // FIX-SWEEP-A P12 — additive: the venue's today and the window actually used.
    today, from, to,
    ...(over ? { trading_day: tradingDayWords(over) } : {}),
  });
}

export const GET = withErrorCapture('pos/reports', _GET)

