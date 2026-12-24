export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

function rfmSegment(r: number, f: number, m: number): string {
  if (r >= 4 && f >= 4 && m >= 4) return 'Champions';
  if (r >= 3 && f >= 3) return 'Loyal';
  if (r >= 4 && f <= 2 && m <= 2) return 'Promising';
  if (r <= 2 && f >= 3) return 'At Risk';
  if (r === 5 && f === 1) return 'New';
  if (r === 1) return 'Lost';
  return 'Promising';
}

// Authenticated RFM trigger — runs RFM for the current user's business only.
// No CRON_SECRET needed; uses session auth instead.
async function _POST(_req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const now = new Date();
  const twelveMonthsAgo = new Date(now);
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

  const { data: customers, error: custErr } = await allRows(supabase.from('customers').select('id,name').eq('business_id', bid).order('id'));
  if (custErr) return NextResponse.json({ error: 'customers read failed: ' + custErr.message }, { status: 500 });
  if (!customers?.length) return NextResponse.json({ processed: 0, segments: {} });

  // Page by page, and stop on an error, as the nightly job (cron/rfm-daily) does: a customer whose sales were
  // not read would be saved as 'Lost', and win-back messages are aimed at that label.
  const PAGE = 1000;
  const salesRaw: Array<{ customer_id: string | null; total_amount: number; created_at: string }> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error: salesErr } = await supabase.from('pos_sales')
      .select('customer_id,total_amount,created_at')
      .eq('business_id', bid)
      .eq('status', 'completed')
      .gte('created_at', twelveMonthsAgo.toISOString())
      .not('customer_id', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1);
    if (salesErr) return NextResponse.json({ error: 'sales read failed, no customer was re-scored: ' + salesErr.message }, { status: 500 });
    salesRaw.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) break;
  }

  const salesByCustomer = new Map<string, Array<{ total_amount: number; created_at: string }>>();
  for (const s of salesRaw) {
    if (!s.customer_id) continue;
    if (!salesByCustomer.has(s.customer_id)) salesByCustomer.set(s.customer_id, []);
    salesByCustomer.get(s.customer_id)!.push(s);
  }

  // Monetary quintiles for this business
  const allSpends = Array.from(salesByCustomer.values())
    .map(ss => ss.reduce((t, s) => t + (s.total_amount ?? 0), 0))
    .sort((a, b) => a - b);
  const q = (p: number) => allSpends[Math.floor(allSpends.length * p)] ?? 0;
  const [q20, q40, q60, q80] = [q(0.2), q(0.4), q(0.6), q(0.8)];

  function mScore(spend: number) {
    if (spend >= q80) return 5;
    if (spend >= q60) return 4;
    if (spend >= q40) return 3;
    if (spend >= q20) return 2;
    return 1;
  }

  // customers.churn_risk is low / medium / high, and name is NOT NULL even on an upsert that only updates:
  // a number and no name meant this button never saved one score.
  const churnLabel = (n: number): 'low' | 'medium' | 'high' => n <= 30 ? 'low' : n <= 70 ? 'medium' : 'high';
  const updates: Array<Record<string, unknown>> = [];
  for (const cust of customers) {
    const ss = salesByCustomer.get(cust.id) ?? [];
    if (ss.length === 0) {
      updates.push({ id: cust.id, name: cust.name, rfm_score: '111', rfm_score_numeric: 111, customer_segment: 'Lost', churn_risk: churnLabel(95), predicted_next_visit: null });
      continue;
    }
    const sorted = [...ss].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const lastDays = Math.floor((now.getTime() - new Date(sorted[0].created_at).getTime()) / 86400000);
    const freq = ss.length;
    const spend = ss.reduce((t, s) => t + (s.total_amount ?? 0), 0);
    const r = lastDays <= 30 ? 5 : lastDays <= 60 ? 4 : lastDays <= 90 ? 3 : lastDays <= 180 ? 2 : 1;
    const f = freq >= 12 ? 5 : freq >= 6 ? 4 : freq >= 3 ? 3 : freq >= 2 ? 2 : 1;
    const m = mScore(spend);
    const seg = rfmSegment(r, f, m);
    const churn = Math.max(0, Math.min(100, Math.round((5 - r) * 20 + (5 - f) * 4)));
    const intervals = sorted.slice(0, -1).map((s, i) => (new Date(s.created_at).getTime() - new Date(sorted[i + 1].created_at).getTime()) / 86400000);
    const avgGap = intervals.length > 0 ? intervals.reduce((t, v) => t + v, 0) / intervals.length : null;
    const predictedNext = avgGap ? new Date(new Date(sorted[0].created_at).getTime() + avgGap * 1.1 * 86400000).toISOString() : null;
    updates.push({ id: cust.id, name: cust.name, rfm_score: `${r}${f}${m}`, rfm_score_numeric: r * 100 + f * 10 + m, customer_segment: seg, churn_risk: churnLabel(churn), predicted_next_visit: predictedNext });
  }

  // Batch upsert in groups of 500
  let failed = 0;
  for (let i = 0; i < updates.length; i += 500) {
    const { error: upsertErr } = await supabase.from('customers').upsert(updates.slice(i, i + 500) as any[], { onConflict: 'id' });
    if (upsertErr) { failed += Math.min(500, updates.length - i); console.error('[rfm-trigger] upsert failed:', upsertErr.message); }
  }
  if (failed > 0) return NextResponse.json({ error: `${failed} customer scores were not saved` }, { status: 500 });

  const segCounts = updates.reduce((acc: Record<string, number>, u) => {
    const s = u.customer_segment as string;
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});

  return NextResponse.json({ processed: updates.length, segments: segCounts });
}

export const POST = withBusinessContext('pos/customers/rfm-trigger', _POST)
