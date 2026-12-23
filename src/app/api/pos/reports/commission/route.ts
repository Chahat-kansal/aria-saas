export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { readAll } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { commissionRows, ruleText, type CommissionRule } from '@/lib/pos/commission'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { generateInsight } from '@/lib/aria-insights';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { toAESTStart, toAESTEnd } from '@/lib/date-au'
import { REPORTABLE_STATUSES } from '@/lib/pos/revenue'
import { z } from 'zod';
import { validateOptionalBody, zId } from '@/lib/api/validate';
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ from: z.string().optional(), to: z.string().optional() }).passthrough()

// M21 — mark one staff member's pending commissions. No in-repo PATCH caller, so kept wide.
const CommissionPayBody = z.object({
  pos_user_name: zId.nullish(),
  status: z.unknown(),
}).passthrough();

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
  if (!bid) return NextResponse.json({ rows: [], rules: [], totalRevenue: 0, totalCommission: 0, commissionPct: 0, insight: null });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const from = searchParams.get('from') ?? new Date(Date.now() - 29 * 86400000).toISOString().split('T')[0];
  const to   = searchParams.get('to')   ?? new Date().toISOString().split('T')[0];

  // INTEL-COMPUTE-2 — completed sales only, on the shop's own days (never drafts or voids in a staff payout).
  const tz = await resolveBusinessTimezone(bid);
  let sales: Array<{ total_amount: number | null; served_by: string | null }>;
  try {
    sales = await readAll((a, b) => supabase.from('pos_sales').select('id, total_amount, served_by')
      .eq('business_id', bid).in('status', REPORTABLE_STATUSES)
      .gte('created_at', toAESTStart(from, tz)).lte('created_at', toAESTEnd(to, tz)).order('id').range(a, b));
  } catch (e) { return NextResponse.json({ error: 'The sales could not be read: ' + (e as Error).message }, { status: 500 }); }
  const { data: rules, error: rulesErr } = await supabase.from('pos_commission_rules').select('id, name, rule_type, rate, min_sale_cents, applies_to_pos_users, created_at')
    .eq('business_id', bid).eq('is_active', true).is('effective_until', null).order('created_at', { ascending: false }).limit(50);
  if (rulesErr) return NextResponse.json({ error: 'The commission rules could not be read: ' + rulesErr.message }, { status: 500 });
  const ruleList = ((rules ?? []) as CommissionRule[]).map(r => ({ ...r, text: ruleText(r) }));
  const rows = commissionRows(sales, ruleList);

  const totalRevenue    = rows.reduce((s, r) => s + r.total, 0);
  const totalCommission = rows.reduce((s, r) => s + r.commission, 0);
  const commissionPct   = totalRevenue > 0 ? (totalCommission / totalRevenue) * 100 : 0;

  let insight: { bullets: string[] } | null = null;
  try {
    const top = rows[0];
    const res = await generateInsight({
      business_id: bid,
      context: `commission_report top="${top?.name ?? ''}" commission=${totalCommission.toFixed(0)} pct=${commissionPct.toFixed(1)}`,
      data: { totalRevenue, totalCommission, rows: rows.slice(0, 3) },
      maxBullets: 2,
    });
    insight = { bullets: res.bullets };
  } catch { /* insight is optional */ }

  return NextResponse.json({ rows, rules: ruleList, totalRevenue, totalCommission, commissionPct, insight });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateOptionalBody(req, CommissionPayBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { pos_user_name, status = 'paid' } = body;
  if (!pos_user_name) return NextResponse.json({ error: 'pos_user_name required' }, { status: 400 });

  // LIVE-REPAIR-5 B9 — pos_user_name / status / paid_at live on pos_commissions (the per-sale
  // commission rows), not pos_commission_rules, which has none of them — every call failed silently.
  const { error: payErr } = await supabase.from('pos_commissions')
    .update({ status, paid_at: status === 'paid' ? new Date().toISOString() : null })
    .eq('business_id', bid)
    .eq('pos_user_name', pos_user_name)
    .eq('status', 'pending');
  if (payErr) return NextResponse.json({ error: payErr.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/reports/commission', _GET)
export const PATCH = withErrorCapture('pos/reports/commission', _PATCH)
