export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { hourOfDayAEST, nowAEST } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { resolveCostBatch, type ResolvedCost } from '@/lib/inventory/resolve-cost'
import { bookingStatus } from '@/lib/bookings/no-show'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { ARIA_VOICE } from '@/lib/aria-voice-guide';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { sharedBusinessContext } from '@/lib/aria/shared-business-context'
import { inSlowLane } from '@/lib/db/slow-lane'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { z } from 'zod'
import { validateOptionalBody, zJsonObject } from '@/lib/api/validate'
import { visaInsight } from '@/lib/aria/all-clear-verdict'
import { computeSlowDay } from '@/lib/aria/slow-day'
import { SLOW_DAY_WINDOW_DAYS } from '@/lib/aria/slow-day-rank'
import { accountAgeDays, accountAgeFact, loyaltyFacts, marketingEmptyVerdict, observedWindow } from '@/lib/aria/insight-window'
import { getBusinessLifecycle } from '@/lib/aria/business-lifecycle'
import { finishInsight, withInsightLink } from '@/lib/aria/insight-text'

// M21 — which page wants an insight, for which business, plus optional page data. The handler keeps its own answers.
const PageInsightBody = z.object({
  business_id: z.string().nullish(),
  page: z.string().nullish(),
  page_data: zJsonObject.nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function getBid(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string
): Promise<string | null> {
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

// FAB-FIX-1 — canonical on-hand per product (items_on_hand summed across outlets), replacing the demoted
// pos_products.stock_quantity cache for every displayed stock figure on this surface.
async function onHandByProduct(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  businessId: string,
): Promise<Record<string, number>> {
  const { data } = await allRows(supabase.from('pos_outlet_inventory')
    .select('product_id, items_on_hand').eq('business_id', businessId).order('id'));
  const m: Record<string, number> = {};
  for (const r of (data ?? []) as Array<{ product_id: string; items_on_hand: number | null }>) {
    m[r.product_id] = (m[r.product_id] ?? 0) + (Number(r.items_on_hand) || 0);
  }
  return m;
}

/** Every page with a branch below. Kept in step by speed-2.test.ts. */
const PAGES_WITH_A_REMARK = new Set(['stock', 'warehouse/stock', 'winback', 'reviews', 'staff', 'variance', 'profit-leaks', 'profit_leaks', 'reorder', 'pos/terminal', 'dashboard', 'cash-flow', 'orders', 'stocktake', 'suppliers', 'parcel-tracking', 'delivery', 'bookings', 'invoices', 'quotes', 'quote-builder', 'loyalty', 'customers', 'marketing', 'weekly-reports', 'shift-reports', 'seo', 'missed-demand', 'slow-day', 'audit-checks'])

type Priority = 'info' | 'warning' | 'critical';

interface PageInsightResult {
  insight: string | null;
  priority?: Priority;
  link?: string;
  no_data?: boolean;
}

async function callClaude(prompt: string, systemPrompt?: () => Promise<string>): Promise<string | null> {
  const sys = systemPrompt ? await systemPrompt() : 'You are Aria, an AI business co-owner. Be specific and concise.'
  const msg = await trackAICall(
    { route: 'aria/page-insight', model: 'claude-sonnet-4-6', businessId: undefined, purpose: 'page-insight' },
    () => anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      // FIX-ROUND-5 P5 (audit U1) — 80 cut two-sentence answers mid-word ("…add your products at
      // ariaos.site/menu/my"). 200 fits a full 1–2 sentence insight; RULE 11 entry
      // fix_round_5_page_insight_max_tokens_200 (+~$0.009/business/day mid).
      max_tokens: 200,
      temperature: 0.4,
      system: [{ type: 'text' as const, text: sys, cache_control: { type: 'ephemeral' as const } }],
      messages: [{ role: 'user', content: prompt }],
    })
  )
  // FIX-ROUND-4A P2 (audit T2) — every surface shows this as ONE plain sentence (AriaSays, the
  // awareness strip, the POS strip, the Ask-Aria link). The model sometimes answers in **bold**;
  // strip it at the source so no consumer can print the asterisks.
  // FIX-ROUND-5 P5 (audit U1) — and never a truncated or link-bearing one: finishInsight keeps only
  // complete sentences with no model-written URL/path (the card's action link is the route's own
  // `link`, through insightAction). Nothing honest left → null, which every card already renders as
  // "no insight" rather than a fragment.
  const block = msg.content.find(b => b.type === 'text')
  return block && block.type === 'text' ? finishInsight(block.text) : null;
}

async function _POST(req: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('[page-insight] ANTHROPIC_API_KEY is not set')
    return NextResponse.json({ insight: null }, { status: 503 });
  }

  const supabase = createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const parsed = await validateOptionalBody(req, PageInsightBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;

  const business_id = body.business_id ?? (await getBid(supabase, user.id));
  if (!business_id) return NextResponse.json({ insight: null });

  // Ownership check
  const { data: biz } = await supabase
    .from('businesses')
    .select('id, name, timezone, created_at')
    .eq('id', business_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!biz) return NextResponse.json({ insight: null });

  const page = (body.page ?? '').toLowerCase().trim();
  pageOf.set(req, page); // FIX-ROUND-7 P1 — for _POSTLinked's self-link check (no second body read)
  // SPEED-2 — a page with nothing to say is answered here. It used to read the whole business (about 60 reads) and then say nothing.
  if (!PAGES_WITH_A_REMARK.has(page)) return NextResponse.json({ insight: null } satisfies PageInsightResult);

  const _tz = (biz as { timezone?: string | null }).timezone ?? null
  // FIX-ROUND-4A P1 (audit T1) — the account's real age and lifecycle stage go into every insight
  // prompt (RULE 19: give the model the fact, don't forbid the symptom). A failed lifecycle read is
  // logged and the line omitted — never replaced by a guessed stage.
  const ageDays = accountAgeDays((biz as { created_at?: string | null }).created_at ?? null, _tz)
  // SPEED-2 — read only when a remark is really going to be written: several pages answer "no data" without one.
  const systemPrompt = async () => {
    const [_bizCtx, _stageFact] = await Promise.all([
      sharedBusinessContext(business_id, { fresh: (body as { fresh?: unknown }).fresh === true }),
      getBusinessLifecycle(business_id, _tz).then(l => l.stage_fact, e => { console.error('[page-insight] lifecycle read failed', e); return '' }),
    ])
    let _industry = 'retail'
    try { _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail' } catch { /* keep default */ }
    return [getSystemPrompt(_industry as string, _bizCtx), accountAgeFact(ageDays), _stageFact ? `LIFECYCLE (fact): ${_stageFact}` : '']
      .filter(Boolean).join('\n\n')
  }
  /** The honest label for an N-day window: min(account age, N). */
  const W = (n: number) => observedWindow(n, ageDays).label

  const bizName = (biz as { id: string; name: string }).name ?? 'your business';

  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];
    const today = now.toISOString().split('T')[0];

    if (page === 'stock' || page === 'warehouse/stock') {
      const { data: products } = await allRows(supabase
        .from('pos_products')
        .select('id, name, low_stock_threshold')
        .eq('business_id', business_id)
        .eq('track_stock', true).not('track_inventory', 'is', false).order('id'));
      const onHand = await onHandByProduct(supabase, business_id);

      const below = (products ?? []).filter(
        (p: { id: string; low_stock_threshold: number | null }) =>
          (onHand[p.id] ?? 0) <= (p.low_stock_threshold ?? 0)
      );
      const outOfStock = below.filter(
        (p: { id: string }) => (onHand[p.id] ?? 0) <= 0
      );
      const context = `${below.length} products below threshold, ${outOfStock.length} out of stock. Items: ${below
        .slice(0, 5)
        .map(
          (p: { id: string; name: string; low_stock_threshold: number | null }) =>
            `${p.name} (${onHand[p.id] ?? 0} left, threshold ${p.low_stock_threshold ?? 0})`
        )
        .join(', ')}`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about stock for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority =
        outOfStock.length > 0 ? 'critical' : below.length > 0 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/reorder' } satisfies PageInsightResult);
    }

    if (page === 'winback') {
      const { data: lapsed } = await allRows(supabase
        .from('pos_customers')
        .select('id, name, last_visit')
        .eq('business_id', business_id)
        .lt('last_visit', sixtyDaysAgo).order('id'));

      const count = (lapsed ?? []).length;
      const context = `${count} customers have not visited in over 60 days.${observedWindow(60, ageDays).full ? '' : ` (The account is only ${ageDays} day${ageDays === 1 ? '' : 's'} old, so any such visit dates come from imported history, not from Aria.)`}`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about winback for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = count > 20 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/winback' } satisfies PageInsightResult);
    }

    if (page === 'reviews') {
      const { data: unanswered } = await allRows(supabase
        .from('google_reviews')
        .select('id, rating')
        .eq('business_id', business_id)
        .eq('has_reply', false).order('id'));

      const count = (unanswered ?? []).length;
      const ratings = (unanswered ?? []).map(
        (r: { rating: number | null }) => r.rating ?? 0
      );
      const avgRating =
        ratings.length > 0
          ? ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length
          : 0;

      const context = `${count} unanswered reviews. Average rating of unanswered: ${avgRating.toFixed(1)}.`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about reviews for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = count > 5 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/reviews' } satisfies PageInsightResult);
    }

    if (page === 'staff') {
      // FIX-ROUND-3A P2 (audit N5) — with 0 staff the model was told "0 staff members have visa
      // expiring" and answered "your team's compliance is clear". Count what there is to check first.
      const [{ count: staffTotal, error: totalErr }, { count: withVisaDate, error: visaErr }] = await Promise.all([
        supabase.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', business_id),
        supabase.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', business_id).not('visa_expiry_date', 'is', null),
      ]);
      if (totalErr || visaErr) throw new Error('staff count failed: ' + (totalErr ?? visaErr)!.message);
      const { data: staff, error: staffErr } = await supabase
        .from('staff_members')
        .select('id, first_name, last_name, visa_expiry_date')
        .eq('business_id', business_id)
        .lte('visa_expiry_date', thirtyDaysFromNow)
        .gte('visa_expiry_date', today);
      if (staffErr) throw new Error('staff visa read failed: ' + staffErr.message);

      const count = (staff ?? []).length;
      const verdict = visaInsight({ staffTotal: staffTotal ?? 0, withVisaDate: withVisaDate ?? 0, expiringSoon: count });
      if (verdict.kind === 'no_data') return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/staff' } satisfies PageInsightResult);
      if (verdict.kind === 'text') return NextResponse.json({ insight: verdict.text, priority: 'info', link: '/dashboard/staff' } satisfies PageInsightResult);
      const context = `${count} staff members have visa expiring within 30 days. Names: ${(staff ?? [])
        .slice(0, 3)
        .map(
          (s: { first_name: string; last_name: string; visa_expiry_date: string | null }) =>
            `${s.first_name} ${s.last_name} (expires ${s.visa_expiry_date ?? 'unknown'})`
        )
        .join(', ')}`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about staff compliance for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = count > 0 ? 'critical' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/staff' } satisfies PageInsightResult);
    }

    if (page === 'variance') {
      const [movementsRes, salesRes] = await Promise.all([
        allRows(supabase
          .from('stock_movements')
          .select('item_id, quantity:quantity_added, movement_type')
          .eq('business_id', business_id)
          .gte('created_at', `${thirtyDaysAgo}T00:00:00`).order('id')),
        allRows(supabase
          .from('pos_sales')
          .select('total_amount')
          .eq('business_id', business_id)
          .eq('status', 'completed')
          .gte('created_at', `${thirtyDaysAgo}T00:00:00`).order('id')),
      ]);

      // stock_movements carries no cost, so each adjustment is valued at what the product costs now
      // (lib/inventory/resolve-cost: a recorded delivery or order price before the catalogue estimate).
      const adjustedIds = [...new Set((movementsRes.data ?? []).filter(m => m.movement_type === 'adjustment').map(m => String(m.item_id)))].filter(id => /^[0-9a-f-]{36}$/i.test(id));
      const costOf = adjustedIds.length ? await resolveCostBatch(supabase, business_id, null) : new Map<string, ResolvedCost>();
      const movements = (movementsRes.data ?? []).map(m => ({ ...m, cost_price: costOf.get(String(m.item_id))?.cost ?? null }));
      const sales = salesRes.data ?? [];
      const totalSales = sales.reduce(
        (s: number, x: { total_amount: number | null }) => s + (x.total_amount ?? 0),
        0
      );
      const adjustments = movements.filter(
        (m: { movement_type: string }) => m.movement_type === 'adjustment'
      );
      // MS11 PHASE 2 — movement-snapshot cost is the right historical source, but adjustments
      // without one are counted and named, never folded into the $ figure as $0.00.
      const varianceValue = adjustments.reduce(
        (s: number, m: { quantity: number | null; cost_price: number | null }) =>
          s + Math.abs((m.quantity ?? 0) * (m.cost_price ?? 0)),
        0
      );
      const uncostedAdj = adjustments.filter(
        (m: { cost_price: number | null }) => !(Number(m.cost_price) > 0)
      ).length;

      const context = `${W(30)}: A$${totalSales.toFixed(2)} in sales, ${adjustments.length} stock adjustments worth ~A$${varianceValue.toFixed(2)} in variance${uncostedAdj > 0 ? ` (${uncostedAdj} adjustments have no recorded cost and are excluded from that $ figure — do not treat it as the complete variance)` : ''}.`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about variance for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = varianceValue > 500 ? 'critical' : varianceValue > 100 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/variance' } satisfies PageInsightResult);
    }

    if (page === 'profit-leaks' || page === 'profit_leaks') {
      const { data: discountedItems } = await allRows(supabase
        .from('pos_sale_items')
        .select('product_name, discount_percent, unit_price, quantity')
        .eq('business_id', business_id)
        .gt('discount_percent', 0)
        .gte('created_at', `${thirtyDaysAgo}T00:00:00`).order('id'));

      const items = discountedItems ?? [];
      const totalDiscountValue = items.reduce(
        (
          s: number,
          i: {
            discount_percent: number | null;
            unit_price: number | null;
            quantity: number | null;
          }
        ) =>
          s +
          ((i.discount_percent ?? 0) / 100) *
            (i.unit_price ?? 0) *
            (i.quantity ?? 1),
        0
      );

      const byProduct: Record<string, number> = {};
      for (const item of items) {
        const name = (item as { product_name: string | null }).product_name ?? 'Unknown';
        byProduct[name] =
          (byProduct[name] ?? 0) +
          (((item as { discount_percent: number | null }).discount_percent ?? 0) / 100) *
            ((item as { unit_price: number | null }).unit_price ?? 0) *
            ((item as { quantity: number | null }).quantity ?? 1);
      }
      const topLeak = Object.entries(byProduct).sort((a, b) => b[1] - a[1])[0];

      const context = `${items.length} discounted line items (${W(30).toLowerCase()}), total discount value A$${totalDiscountValue.toFixed(2)}. Biggest leak: ${topLeak ? `${topLeak[0]} (A$${topLeak[1].toFixed(2)})` : 'none identified'}.`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about profit leaks for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = totalDiscountValue > 500 ? 'critical' : totalDiscountValue > 100 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/profit-leaks' } satisfies PageInsightResult);
    }

    if (page === 'reorder') {
      const { data: reorderItems } = await allRows(supabase
        .from('pos_products')
        .select('id, name, low_stock_threshold')
        .eq('business_id', business_id)
        .eq('track_stock', true).not('track_inventory', 'is', false).order('id'));
      const onHand = await onHandByProduct(supabase, business_id);

      const belowReorder = (reorderItems ?? []).filter(
        (p: { id: string; low_stock_threshold: number | null }) =>
          (onHand[p.id] ?? 0) <= (p.low_stock_threshold ?? 0)
      );

      const context = `${belowReorder.length} products below reorder point. Most critical: ${belowReorder
        .slice(0, 3)
        .map(
          (p: {
            id: string;
            name: string;
            low_stock_threshold: number | null;
          }) => `${p.name} (${onHand[p.id] ?? 0} left)`
        )
        .join(', ')}`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about reorder for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const outOfStock = belowReorder.filter(
        (p: { id: string }) => (onHand[p.id] ?? 0) <= 0
      );
      const priority: Priority =
        outOfStock.length > 0 ? 'critical' : belowReorder.length > 0 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/reorder' } satisfies PageInsightResult);
    }

    if (page === 'pos/terminal') {
      const { data: sales } = await allRows(supabase
        .from('pos_sales')
        .select('created_at, total_amount')
        .eq('business_id', business_id)
        .eq('status', 'completed')
        .gte('created_at', `${thirtyDaysAgo}T00:00:00`).order('id'));

      const shopTz = await resolveBusinessTimezone(business_id);
      const byHour: Record<number, number> = {};
      for (const sale of sales ?? []) {
        const hour = hourOfDayAEST((sale as { created_at: string }).created_at, shopTz);
        byHour[hour] = (byHour[hour] ?? 0) + 1;
      }

      const currentHour = nowAEST(shopTz).getUTCHours();
      const upcomingHours = [1, 2, 3].map((offset) => (currentHour + offset) % 24);
      const upcomingBusy = upcomingHours
        .map((h) => ({ hour: h, count: byHour[h] ?? 0 }))
        .sort((a, b) => b.count - a.count)[0];

      const context = `Upcoming busy hour: ${upcomingBusy?.hour ?? 'unknown'}:00 with avg ${upcomingBusy?.count ?? 0} transactions (based on: ${W(30).toLowerCase()}).`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about pos/terminal for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      return NextResponse.json({
        insight,
        priority: 'info' as Priority,
        link: '/pos/terminal',
      } satisfies PageInsightResult);
    }

    if (page === 'dashboard') {
      const [salesRes, productsRes, onHand] = await Promise.all([
        allRows(supabase
          .from('pos_sales')
          .select('total_amount')
          .eq('business_id', business_id)
          .eq('status', 'completed')
          .gte('created_at', `${today}T00:00:00`).order('id')),
        allRows(supabase
          .from('pos_products')
          .select('id')
          .eq('business_id', business_id)
          .eq('track_stock', true).not('track_inventory', 'is', false).order('id')),
        onHandByProduct(supabase, business_id),
      ]);

      const todayRevenue = (salesRes.data ?? []).reduce(
        (s: number, x: { total_amount: number | null }) => s + (x.total_amount ?? 0),
        0
      );
      const todayTx = (salesRes.data ?? []).length;
      // FAB-FIX-1 — out-of-stock from canonical items_on_hand (a missing outlet row counts as 0 on hand).
      const outOfStockCount = (productsRes.data ?? []).filter(
        (p: { id: string }) => (onHand[p.id] ?? 0) <= 0
      ).length;

      const context = `Today: A$${todayRevenue.toFixed(2)} from ${todayTx} transactions. Out-of-stock items: ${outOfStockCount}.`;

      const insight = await callClaude(
        `In ONE sentence, give the most important insight about dashboard for ${bizName} based on this data: ${context}. Be specific with numbers. Australian business context.`
      , systemPrompt);

      const priority: Priority = outOfStockCount > 0 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority } satisfies PageInsightResult);
    }

    if (page === 'cash-flow') {
      const { data: sales } = await allRows(supabase.from('pos_sales')
        .select('total_amount, created_at, status')
        .eq('business_id', business_id).eq('status', 'completed')
        .gte('created_at', thirtyDaysAgo).order('id'));
      const { data: expenses } = await allRows(supabase.from('business_expenses')
        .select('label, amount').eq('business_id', business_id).order('id'));
      const rev = (sales ?? []).reduce((s: number, r: { total_amount: number | null }) => s + (Number(r.total_amount ?? 0)), 0);
      // FIX-ROUND-4A P1 — revenue per day over the days Aria could have seen, not a fixed 30.
      const revDays = Math.max(1, observedWindow(30, ageDays).days);
      const dailyRev = rev / revDays;
      const monthExp = (expenses ?? []).reduce((s: number, e: { amount: number | null }) => s + Number(e.amount ?? 0), 0);
      const dailyExp = monthExp / 30;
      const net = dailyRev - dailyExp;
      const ctx = `${W(30)}: revenue A$${rev.toFixed(0)} (≈A$${dailyRev.toFixed(0)}/day). Monthly fixed expenses entered: A$${monthExp.toFixed(0)} (≈A$${dailyExp.toFixed(0)}/day). Net A$${net.toFixed(0)}/day.${(body.page_data && (body.page_data as { negative_day?: string }).negative_day) ? ` Forecast dips negative on ${(body.page_data as { negative_day?: string }).negative_day}.` : ''}`;
      const insight = await callClaude(`In ONE sentence, give the most important cash-flow insight for ${bizName} from this data: ${ctx}. Be specific with the A$ numbers. If net is negative, suggest one concrete deferral.`, systemPrompt);
      const priority: Priority = net < 0 ? 'critical' : net < dailyExp * 0.2 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/cash-flow' } satisfies PageInsightResult);
    }

    if (page === 'orders') {
      const { data: pos } = await allRows(supabase.from('pos_purchase_orders')
        .select('id, status, total, created_at, supplier_id')
        .eq('business_id', business_id).gte('created_at', thirtyDaysAgo).order('id'));
      const list = pos ?? [];
      // FIX-ROUND-3A P6 (audit row 46) — with 0 purchase orders the model filled the gap with "connect
      // supplier orders in Settings", an option that does not exist. Nothing to read → say so.
      if (list.length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/orders' } satisfies PageInsightResult);
      const totals = list.map((p: { total: number | null }) => Number(p.total ?? 0));
      const avg = totals.length > 0 ? totals.reduce((a, b) => a + b, 0) / totals.length : 0;
      const big = totals.filter(t => avg > 0 && t > avg * 2).length;
      const open = list.filter((p: { status: string | null }) => p.status === 'sent' || p.status === 'draft').length;
      const ctx = `${W(30)}: ${list.length} purchase orders, ${open} still open. Average order A$${avg.toFixed(0)}. ${big} orders >2× average.`;
      const insight = await callClaude(`In ONE sentence, give the most important orders insight for ${bizName}: ${ctx}. Be specific with numbers.`, systemPrompt);
      const priority: Priority = big > 0 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/orders' } satisfies PageInsightResult);
    }

    if (page === 'stocktake') {
      const { data: products } = await allRows(supabase.from('pos_products')
        .select('id, name').eq('business_id', business_id).eq('track_stock', true).not('track_inventory', 'is', false).order('id'));
      const onHand = await onHandByProduct(supabase, business_id);
      const { data: sales } = await allRows(supabase.from('pos_sale_items')
        .select('product_id, quantity, pos_sales!inner(business_id, created_at)')
        .eq('pos_sales.business_id', business_id).gte('pos_sales.created_at', thirtyDaysAgo).order('id'));
      type SI = { product_id: string | null; quantity: number | null };
      const sold: Record<string, number> = {};
      for (const r of (sales ?? []) as unknown as SI[]) {
        if (!r.product_id) continue;
        sold[r.product_id] = (sold[r.product_id] ?? 0) + Number(r.quantity ?? 0);
      }
      const fast = (products ?? []).map((p: { id: string; name: string }) => ({ name: p.name, stock: onHand[p.id] ?? 0, sold30: sold[p.id] ?? 0 }))
        .filter(p => p.sold30 > 10)
        .sort((a, b) => b.sold30 - a.sold30).slice(0, 5);
      const ctx = `Top movers (${W(30).toLowerCase()}) (name · current stock · sold): ${fast.map(p => `${p.name} · ${p.stock} · ${p.sold30}`).join('; ')}`;
      const insight = await callClaude(`In ONE sentence, tell ${bizName} which products to count first in their stocktake and why: ${ctx}. Be specific with product names + counts.`, systemPrompt);
      return NextResponse.json({ insight, priority: 'info', link: '/dashboard/stocktake' } satisfies PageInsightResult);
    }

    if (page === 'suppliers') {
      const { data: pos } = await allRows(supabase.from('pos_purchase_orders')
        .select('id, supplier_id, created_at, expected_at:expected_date, received_at, pos_suppliers(name)')
        .eq('business_id', business_id).gte('created_at', sixtyDaysAgo).order('id'));
      type Row = { supplier_id: string | null; created_at: string; expected_at: string | null; received_at: string | null; pos_suppliers: { name: string | null } | null };
      const per: Record<string, { name: string; orders: number; late: number; total_cents: number }> = {};
      for (const r of ((pos ?? []) as unknown as Row[])) {
        const k = r.supplier_id ?? 'unknown';
        const name = r.pos_suppliers?.name ?? 'Unknown supplier';
        if (!per[k]) per[k] = { name, orders: 0, late: 0, total_cents: 0 };
        per[k].orders++;
        if (r.expected_at && r.received_at && new Date(r.received_at) > new Date(r.expected_at)) per[k].late++;
      }
      const ranked = Object.values(per).filter(s => s.orders >= 3).sort((a, b) => (b.late / b.orders) - (a.late / a.orders))[0];
      const ctx = ranked ? `Worst on-time supplier (${W(60).toLowerCase()}): ${ranked.name} — ${ranked.late} late of ${ranked.orders} orders.` : `Not enough supplier data yet.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important supplier insight: ${ctx}. Be specific with numbers + the supplier name.`, systemPrompt);
      const priority: Priority = ranked && (ranked.late / ranked.orders) > 0.5 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/suppliers' } satisfies PageInsightResult);
    }

    // FIX-ROUND-3A P6 (audit N11 + row 48) — /dashboard/delivery (food-delivery platforms) and
    // /dashboard/parcel-tracking (carriers) both sent page="delivery" and both got this PARCEL insight,
    // with "Take action →" to parcel tracking. Parcel tracking now has its own key; 'delivery' reads
    // the food-delivery orders it is actually about (below).
    if (page === 'parcel-tracking') {
      const { data: parcels } = await supabase.from('pos_parcel_tracking')
        .select('carrier, carrier_name, status, created_at, delivered_at')
        .eq('business_id', business_id).gte('created_at', sixtyDaysAgo).limit(500);
      type P = { carrier: string | null; carrier_name: string | null; status: string | null; created_at: string; delivered_at: string | null };
      const per: Record<string, { name: string; total: number; days: number[]; late: number }> = {};
      for (const p of (parcels ?? []) as P[]) {
        const k = p.carrier ?? 'other';
        if (!per[k]) per[k] = { name: p.carrier_name ?? k, total: 0, days: [], late: 0 };
        per[k].total++;
        if (p.delivered_at) {
          const d = (new Date(p.delivered_at).getTime() - new Date(p.created_at).getTime()) / 86400000;
          if (d > 0 && d < 60) per[k].days.push(d);
          if (d > 5) per[k].late++;
        }
      }
      if ((parcels ?? []).length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/parcel-tracking' } satisfies PageInsightResult);
      const arr = Object.values(per).filter(c => c.total >= 3).map(c => ({ ...c, avg: c.days.length ? c.days.reduce((a, b) => a + b, 0) / c.days.length : null }));
      const ctx = arr.length === 0 ? 'No delivery data yet.' : `${W(60)}: ` + arr.map(c => `${c.name}: avg ${c.avg ? c.avg.toFixed(1) + 'd' : 'unknown'}, ${c.late}/${c.total} late`).join('; ');
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important delivery insight: ${ctx}. If one carrier is clearly slower than another, name them.`, systemPrompt);
      return NextResponse.json({ insight, priority: 'info', link: '/dashboard/parcel-tracking' } satisfies PageInsightResult);
    }

    if (page === 'delivery') {
      const { data: orders, error: ordersErr } = await supabaseAdmin.from('third_party_delivery_orders')
        .select('platform, status, total, created_at')
        .eq('business_id', business_id).gte('created_at', thirtyDaysAgo).limit(1000);
      if (ordersErr) throw new Error('delivery orders read failed: ' + ordersErr.message);
      type O = { platform: string | null; status: string | null; total: number | null };
      const list = (orders ?? []) as O[];
      if (list.length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/delivery' } satisfies PageInsightResult);
      const per: Record<string, { n: number; lost: number; total: number }> = {};
      for (const o of list) {
        const k = o.platform ?? 'other';
        if (!per[k]) per[k] = { n: 0, lost: 0, total: 0 };
        per[k].n++;
        if (o.status === 'cancelled' || o.status === 'rejected') per[k].lost++;
        else per[k].total += Number(o.total ?? 0);
      }
      const ctx = Object.entries(per).map(([k, v]) => `${k}: ${v.n} orders, ${v.lost} cancelled/rejected, A$${v.total.toFixed(2)} kept`).join('; ');
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important food-delivery-platform insight (${W(30).toLowerCase()}): ${ctx}. Be specific with numbers and the platform name.`, systemPrompt);
      const lostShare = list.filter(o => o.status === 'cancelled' || o.status === 'rejected').length / list.length;
      return NextResponse.json({ insight, priority: lostShare > 0.2 ? 'warning' : 'info', link: '/dashboard/delivery' } satisfies PageInsightResult);
    }

    if (page === 'bookings') {
      const { data: bks } = await allRows(supabase.from('bookings')
        .select('booking_date, booking_time, status, cancellation_reason, no_show_score, party_size')
        .eq('business_id', business_id).gte('booking_date', thirtyDaysAgo).order('id'));
      type B = { booking_date: string; booking_time: string | null; status: string | null; cancellation_reason: string | null; no_show_score: number | null; party_size: number | null };
      const list = (bks ?? []) as B[];
      const upcoming = list.filter(b => b.booking_date >= today && b.status !== 'cancelled');
      const noShows = list.filter(b => bookingStatus(b) === 'no_show').length;
      const cancelled = list.filter(b => bookingStatus(b) === 'cancelled').length;
      const highRisk = upcoming.filter(b => (b.no_show_score ?? 0) > 0.5).length;
      const ctx = `${W(30)}: ${list.length} bookings, ${noShows} no-shows, ${cancelled} cancelled. Upcoming: ${upcoming.length}${highRisk > 0 ? `, ${highRisk} at high no-show risk` : ''}.`;
      const insight = await callClaude(`In ONE sentence, give the most important bookings insight for ${bizName}: ${ctx}. If high no-show risk, suggest sending reminders.`, systemPrompt);
      const priority: Priority = highRisk > 2 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/bookings' } satisfies PageInsightResult);
    }

    if (page === 'invoices') {
      const { getInvoiceStats } = await import('@/lib/aria/invoice-intelligence')
      const s = await getInvoiceStats(supabase, business_id)
      const ctx = `Outstanding ${s.pendingCount} ($${s.pendingTotal.toFixed(0)}), overdue ${s.overdueCount} ($${s.overdueTotal.toFixed(0)}${s.overdueCount ? `, oldest ${s.oldestDays}d` : ''}), paid (${W(30).toLowerCase()}) ${s.paidCount} ($${s.paidTotal.toFixed(0)}), ${s.draftCount} drafts unsent.${s.topOverdue ? ` Biggest overdue: $${s.topOverdue.amount.toFixed(0)} from ${s.topOverdue.name}, ${s.topOverdue.days}d late.` : ''}`
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important invoice/cash-flow insight: ${ctx}. If overdue invoices exist, name the biggest customer and amount and say to chase today.`, systemPrompt)
      const priority: Priority = s.overdueCount > 0 ? 'warning' : 'info'
      return NextResponse.json({ insight, priority, link: '/dashboard/invoices' } satisfies PageInsightResult)
    }

    if (page === 'quotes' || page === 'quote-builder') {
      const { data: qs } = await supabase.from('quotes')
        .select('status, quote_amount, win_score, view_count, sent_at, created_at, last_viewed_at')
        .eq('business_id', business_id).gte('created_at', sixtyDaysAgo).limit(500);
      type Q = { status: string | null; quote_amount: number | null; win_score: number | null; view_count: number | null; sent_at: string | null; last_viewed_at: string | null };
      const list = (qs ?? []) as Q[];
      const sent = list.filter(q => q.sent_at).length;
      const accepted = list.filter(q => q.status === 'accepted').length;
      const winRate = sent > 0 ? (accepted / sent) * 100 : 0;
      const viewedNotAccepted = list.filter(q => (q.view_count ?? 0) > 0 && q.status !== 'accepted' && q.status !== 'rejected').length;
      const avgAmount = list.length ? list.reduce((s, q) => s + Number(q.quote_amount ?? 0), 0) / list.length : 0;
      const ctx = `${W(60)}: ${list.length} quotes, ${sent} sent, ${accepted} accepted (${winRate.toFixed(0)}% win rate). Avg amount A$${avgAmount.toFixed(0)}. ${viewedNotAccepted} viewed but not yet decided.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important quotes insight: ${ctx}. If there are quotes viewed but not decided, suggest a follow-up.`, systemPrompt);
      const priority: Priority = viewedNotAccepted >= 3 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/quote-builder' } satisfies PageInsightResult);
    }

    if (page === 'loyalty') {
      const [{ data: custs, error: custErr }, { data: loyCfg, error: cfgErr }] = await Promise.all([
        allRows(supabase.from('pos_customers')
          .select('points_balance, loyalty_points, visit_count, last_visit, total_spent, total_spend')
          .eq('business_id', business_id).order('id')),
        supabaseAdmin.from('pos_loyalty_config').select('public_enrol_enabled').eq('business_id', business_id).maybeSingle(),
      ]);
      if (custErr) throw new Error('loyalty customer read failed: ' + custErr.message);
      // A failed config read is "unknown" in the prompt, never guessed either way.
      if (cfgErr) console.error('[page-insight] pos_loyalty_config read failed:', cfgErr.message);
      const configured: boolean | null = cfgErr ? null : !!loyCfg?.public_enrol_enabled;
      type C = { points_balance: number | null; loyalty_points: number | null; visit_count: number | null; last_visit: string | null; total_spent: number | null; total_spend: number | null };
      const list = (custs ?? []) as C[];
      const enrolled = list.filter(c => (Number(c.points_balance ?? c.loyalty_points ?? 0)) > 0).length;
      const lapsedCutoff = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
      const aboutToLapse = list.filter(c => c.last_visit && c.last_visit < lapsedCutoff && (Number(c.points_balance ?? c.loyalty_points ?? 0)) > 50).length;
      const topPoints = list.map(c => Number(c.points_balance ?? c.loyalty_points ?? 0)).sort((a, b) => b - a).slice(0, 5).reduce((s, n) => s + n, 0);
      // FIX-ROUND-7 P1 (V2) — setup status and enrolment are facts in the prompt; nobody enrolled → deterministic.
      const { ctx, verdict } = loyaltyFacts({ configured, enrolled, aboutToLapse, topPoints, windowNote: observedWindow(60, ageDays).full ? '' : ' (from imported history — the account itself is younger than 60 days)' });
      if (verdict) return NextResponse.json({ insight: verdict, priority: 'info', link: '/dashboard/loyalty' } satisfies PageInsightResult);
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important loyalty insight: ${ctx}. If lapsing customers exist, suggest a winback reward.`, systemPrompt);
      const priority: Priority = aboutToLapse > 5 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/loyalty' } satisfies PageInsightResult);
    }

    if (page === 'customers') {
      const ninetyDaysAgo = new Date(Date.now() - 90 * 86400000).toISOString()
      const { data: custs } = await allRows(supabase.from('pos_customers')
        .select('visit_count, last_visit, total_spent')
        .eq('business_id', business_id).order('id'));
      type C = { visit_count: number | null; last_visit: string | null; total_spent: number | null };
      const list = (custs ?? []) as C[];
      // Champions: high visit_count (≥10) and visited in last 90 days
      const champions = list.filter(c => (c.visit_count ?? 0) >= 10 && c.last_visit && c.last_visit > ninetyDaysAgo).length;
      // At-risk: visited before (visit_count > 0) but last visit > 60 days ago
      const sixtyDaysAgo = new Date(Date.now() - 60 * 86400000).toISOString()
      const atRisk = list.filter(c => (c.visit_count ?? 0) > 0 && c.last_visit && c.last_visit < sixtyDaysAgo).length;
      const valueAtRisk = list
        .filter(c => (c.visit_count ?? 0) > 0 && c.last_visit && c.last_visit < sixtyDaysAgo)
        .reduce((s, c) => s + Number(c.total_spent ?? 0), 0);
      const ctx = `${list.length} customers total. ${champions} loyal regulars (10+ visits, active last 90 days), ${atRisk} at-risk (visited before but not in 60+ days${observedWindow(60, ageDays).full ? '' : ' — only possible from imported history, the account is younger than that'}, representing A$${valueAtRisk.toFixed(0)} lifetime spend at risk).`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important customers insight: ${ctx}. If lifetime value is at risk, suggest one concrete action.`, systemPrompt);
      const priority: Priority = atRisk > 10 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/customers' } satisfies PageInsightResult);
    }

    if (page === 'marketing') {
      const { data: camps } = await supabase.from('campaigns')
        .select('type, channel, status, sent_count, recipients_count, revenue_attributed_cents, created_at')
        .eq('business_id', business_id).gte('created_at', sixtyDaysAgo).limit(200);
      type Camp = { type: string | null; channel: string | null; status: string | null; sent_count: number | null; recipients_count: number | null; revenue_attributed_cents: number | null };
      const list = (camps ?? []) as Camp[];
      const completed = list.filter(c => c.status === 'completed');
      const totalSent = completed.reduce((s, c) => s + Number(c.sent_count ?? 0), 0);
      const totalRev = completed.reduce((s, c) => s + Number(c.revenue_attributed_cents ?? 0), 0) / 100;
      const drafts = list.filter(c => c.status === 'draft').length;
      // FIX-ROUND-4A P1 (audit T1) — the real audience size, and the real window. With no customers
      // on file and no campaign ever created there is nothing to analyse and no one to send to: say
      // that, deterministically, instead of asking the model to find urgency in an empty window.
      const { count: customerCount, error: custErr } = await supabase.from('pos_customers')
        .select('id', { count: 'exact', head: true }).eq('business_id', business_id).is('deleted_at', null);
      if (custErr) throw new Error('marketing customer count failed: ' + custErr.message);
      const verdict = marketingEmptyVerdict({ campaigns: list.length, customers: customerCount ?? 0, ageDays });
      if (verdict) return NextResponse.json({ insight: verdict, priority: 'info', link: '/dashboard/customers' } satisfies PageInsightResult);
      const ctx = `${W(60)}: ${list.length} campaigns, ${completed.length} sent (${totalSent} messages). Attributed revenue A$${totalRev.toFixed(0)}. ${drafts} drafts waiting. Customers on file: ${customerCount ?? 0}.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important marketing insight: ${ctx}. If there are drafts, suggest one specific send time or audience.`, systemPrompt);
      const priority: Priority = drafts > 2 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/marketing' } satisfies PageInsightResult);
    }

    if (page === 'weekly-reports') {
      const { data: reps } = await supabase.from('weekly_report_records')
        .select('week_starting, revenue, transaction_count, avg_ticket, new_customers, goal_attainment_pct')
        .eq('business_id', business_id).order('week_starting', { ascending: false }).limit(4);
      type R = { week_starting: string; revenue: number | null; transaction_count: number | null; avg_ticket: number | null; new_customers: number | null; goal_attainment_pct: number | null };
      const list = (reps ?? []) as R[];
      if (list.length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/weekly-reports' } satisfies PageInsightResult);
      const latest = list[0];
      const prior = list[1];
      const revDelta = prior?.revenue && Number(prior.revenue) > 0 ? ((Number(latest.revenue ?? 0) - Number(prior.revenue)) / Number(prior.revenue)) * 100 : null;
      const ctx = `Latest week (${latest.week_starting}): A$${Number(latest.revenue ?? 0).toFixed(0)} revenue, ${latest.transaction_count ?? 0} transactions${revDelta != null ? `, ${revDelta > 0 ? '+' : ''}${revDelta.toFixed(0)}% vs prior week` : ''}. Goal attainment: ${latest.goal_attainment_pct ?? 'n/a'}%.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important weekly-report narrative: ${ctx}. Plain owner language, what mattered most this week.`, systemPrompt);
      const priority: Priority = revDelta != null && revDelta < -10 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/weekly-reports' } satisfies PageInsightResult);
    }

    if (page === 'shift-reports') {
      const { data: shifts } = await supabase.from('pos_shift_reports')
        .select('shift_start, total_revenue, variance_cents')
        .eq('business_id', business_id).gte('shift_start', thirtyDaysAgo).order('shift_start', { ascending: false }).limit(50);
      type S = { shift_start: string; total_revenue: number | null; variance_cents: number | null };
      const list = (shifts ?? []) as S[];
      if (list.length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/shift-reports' } satisfies PageInsightResult);
      const variances = list.filter(s => Math.abs(Number(s.variance_cents ?? 0)) > 1000).length;
      const ctx = `${W(30)}: ${list.length} shifts. ${variances} had cash variance >A$10. Average takings per shift A$${(list.reduce((s, r) => s + Number(r.total_revenue ?? 0), 0) / list.length).toFixed(0)}. Labour cost is not recorded on shift reports.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important shift-report insight: ${ctx}. If the variances are concerning, name the specific issue.`, systemPrompt);
      const priority: Priority = variances > 5 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/shift-reports' } satisfies PageInsightResult);
    }

    if (page === 'seo') {
      const { data: audits } = await supabase.from('seo_audits')
        .select('health_score, issues_found, issues_fixed, pages_crawled, finished_at')
        .eq('business_id', business_id).order('started_at', { ascending: false }).limit(1);
      const { data: issues } = await supabase.from('seo_issues')
        .select('severity, issue_type, state')
        .eq('business_id', business_id).neq('state', 'fixed').limit(200);
      type I = { severity: string | null; issue_type: string | null; state: string | null };
      const list = (issues ?? []) as I[];
      const critical = list.filter(i => i.severity === 'critical' || i.severity === 'high').length;
      const total = list.length;
      const score = (audits ?? [])[0]?.health_score ?? null;
      if (total === 0 && score == null) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/seo' } satisfies PageInsightResult);
      const ctx = `SEO health score: ${score ?? 'not yet measured'}. ${total} open issues (${critical} high/critical priority).`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important SEO insight: ${ctx}. If critical issues exist, name the highest-impact fix.`, systemPrompt);
      const priority: Priority = critical > 3 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/seo' } satisfies PageInsightResult);
    }

    if (page === 'missed-demand') {
      const { data: items } = await supabase.from('missed_demand')
        .select('product_name, times_requested, estimated_monthly_revenue_cents, status, last_requested_at')
        .eq('business_id', business_id).gte('last_requested_at', thirtyDaysAgo).limit(200);
      type M = { product_name: string; times_requested: number | null; estimated_monthly_revenue_cents: number | null; status: string | null };
      const list = (items ?? []) as M[];
      if (list.length === 0) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/missed-demand' } satisfies PageInsightResult);
      const pending = list.filter(i => i.status === 'pending').length;
      const top = [...list].sort((a, b) => Number(b.times_requested ?? 0) - Number(a.times_requested ?? 0))[0];
      const revOpportunity = list.reduce((s, i) => s + Number(i.estimated_monthly_revenue_cents ?? 0), 0) / 100;
      const ctx = `${W(30)}: ${list.length} missed-demand items (${pending} pending review). Top requested: ${top?.product_name ?? 'unknown'} (${top?.times_requested ?? 0} times). Estimated monthly revenue opportunity: A$${revOpportunity.toFixed(0)}.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important missed-demand insight: ${ctx}. Recommend the one product to stock first.`, systemPrompt);
      const priority: Priority = revOpportunity > 500 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/missed-demand' } satisfies PageInsightResult);
    }

    if (page === 'slow-day') {
      // FIX-ROUND-3A P2 — this was a THIRD copy of the slow-day maths (server-local weekday — UTC on
      // Vercel — neq 'voided', any 3 weekdays with a sale "qualified", ranked by 60-day TOTAL). It now
      // reads the canonical computation, so the strip and the page can never disagree.
      const slowRes = await computeSlowDay(business_id, (biz as { timezone?: string | null }).timezone ?? null);
      if (!slowRes) return NextResponse.json({ insight: null, no_data: true, link: '/dashboard/slow-day' } satisfies PageInsightResult);
      const slowest = slowRes.slowest;
      const best = slowRes.all[slowRes.all.length - 1];
      const gapPct = best.avgRev > 0 ? ((best.avgRev - slowest.avgRev) / best.avgRev) * 100 : 0;
      const ctx = `Slowest day (${W(SLOW_DAY_WINDOW_DAYS).toLowerCase()}, average per trading day): ${slowest.name} (A$${slowest.avgRev.toFixed(0)}). Best day: ${best.name} (A$${best.avgRev.toFixed(0)}). Gap ${gapPct.toFixed(0)}%. No past promotion is recorded for this business, so how much any promotion would lift sales is unknown.`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} one specific promo idea to lift ${slowest.name} sales: ${ctx}. Be concrete about the offer.`, systemPrompt);
      const priority: Priority = gapPct > 50 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/slow-day' } satisfies PageInsightResult);
    }

    if (page === 'audit-checks') {
      // FIX-ROUND-7 P8 (phone audit row 50) — Audit checks had no "Aria says" card. Same route, same card.
      // No audit in the window → a plain statement (no model call). Otherwise the model gets the counts
      // and the most-failed check names, read from pos_shift_audits (RULE 7: a failed read throws).
      const { data: audits, error: audErr } = await supabaseAdmin.from('pos_shift_audits')
        .select('shift_date, total_checks, failed_checks, flagged_items')
        .eq('business_id', business_id).gte('shift_date', thirtyDaysAgo)
        .order('shift_date', { ascending: false }).limit(200);
      if (audErr) throw new Error('shift audit read failed: ' + audErr.message);
      type A = { shift_date: string; total_checks: number | null; failed_checks: number | null; flagged_items: unknown };
      const list = (audits ?? []) as A[];
      if (list.length === 0) {
        return NextResponse.json({ insight: `No shift audits recorded ${observedWindow(30, ageDays).full ? 'in the last 30 days' : 'since the account opened'} — tap "+ Do Audit" at the end of a shift and Aria will track what keeps failing.`, priority: 'info', link: '/dashboard/audit-checks' } satisfies PageInsightResult);
      }
      const failedTotal = list.reduce((n, a) => n + (Number(a.failed_checks) || 0), 0);
      const checksTotal = list.reduce((n, a) => n + (Number(a.total_checks) || 0), 0);
      const counts: Record<string, number> = {};
      for (const a of list) {
        for (const f of (Array.isArray(a.flagged_items) ? a.flagged_items : []) as Array<{ name?: unknown }>) {
          if (typeof f?.name === 'string' && f.name.trim()) counts[f.name.trim()] = (counts[f.name.trim()] ?? 0) + 1;
        }
      }
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n} (${c}×)`).join(', ');
      const ctx = `${W(30)}: ${list.length} shift audits, ${failedTotal} of ${checksTotal} checks failed.${top ? ` Most-failed checks: ${top}.` : ' No check failed.'}`;
      const insight = await callClaude(`In ONE sentence, give ${bizName} the most important shift-audit insight: ${ctx}. If one check keeps failing, name it and suggest one fix.`, systemPrompt);
      const priority: Priority = failedTotal > 0 ? 'warning' : 'info';
      return NextResponse.json({ insight, priority, link: '/dashboard/audit-checks' } satisfies PageInsightResult);
    }

    // Default — no insight for unhandled pages
    return NextResponse.json({ insight: null } satisfies PageInsightResult);
  } catch (err) {
    const e = err as Error;
    console.error('[aria/page-insight] error', {
      message: e?.message,
      stack: e?.stack,
      name: e?.name,
      raw: err,
      anthropicKeySet: !!process.env.ANTHROPIC_API_KEY,
      page,
      business_id,
    });
    return NextResponse.json({ insight: null } satisfies PageInsightResult);
  }
}

// FIX-ROUND-7 P1 (phone audit 5, V10) — one place for every branch: a parenthesised in-app route in the
// insight ("(/pos/products)") is lifted out of the text and becomes the card's link (withInsightLink).
// Same response fields; only `insight` text and, for a self-link, `link` change.
const pageOf = new WeakMap<Request, string>()
async function _POSTLinked(req: Request): Promise<Response> {
  const res = await _POST(req)
  const page = pageOf.get(req) ?? ''
  if (res.status !== 200) return res
  const data = await res.clone().json().catch(() => null) as PageInsightResult | null
  if (!data || typeof data.insight !== 'string') return res
  const next = withInsightLink(data, page ? `/dashboard/${page}` : null)
  if (next === data) return res
  return NextResponse.json(next, { status: res.status, headers: res.headers })
}

export const POST = withErrorCapture('aria/page-insight', req => inSlowLane(() => _POSTLinked(req)))
