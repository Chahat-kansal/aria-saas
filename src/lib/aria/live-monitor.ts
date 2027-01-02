import { supabaseAdmin } from '@/lib/supabase-admin';
import { countedOrNone } from '@/lib/inventory/count-baseline'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { allRows } from '@/lib/pos/read-all'
import { isStockTracked, type StockFlags } from '@/lib/products/availability'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { runAriaModel, parseModelJson } from '@/lib/aria/model-router';
import { todayAEST, toAESTStart, toAESTEnd, addDaysYmd } from '@/lib/date-au';

type Row = Record<string, any>;

export type LiveAlert = {
  type: 'stockout_risk' | 'surge' | 'slow' | 'cashflow' | 'staff' | 'product' | 'customer';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
};

export type LiveRecommendation = {
  action: string;
  reason: string;
  category: 'pricing' | 'ordering' | 'staffing' | 'marketing' | 'operations';
  urgency: 'now' | 'today' | 'this_week';
};

export type LiveSummary = {
  today_revenue_cents: number;
  today_transaction_count: number;
  today_vs_yesterday_pct: number | null;
  today_vs_last_week_pct: number | null;
  top_products_today: Array<{ name: string; qty: number; revenue_cents: number }>;
  low_stock_count: number;
  out_of_stock_count: number;
  active_staff_count: number;
};

export type LiveMonitorResult = {
  data_status: {
    has_pos_data: boolean;
    has_inventory: boolean;
    has_staff: boolean;
    last_sale_at: string | null;
    freshness: 'live' | 'stale' | 'empty';
  };
  live_summary: LiveSummary;
  alerts: LiveAlert[];
  recommendations: LiveRecommendation[];
  aria_commentary: string | null;
  generated_at: string;
};

function daysAgo(days: number) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

function todayStart(tz: string) {
  // TZ-1: the shop's midnight, not server/UTC midnight
  return toAESTStart(todayAEST(tz), tz);
}

function yesterdayWindow(tz: string) {
  const yday = addDaysYmd(todayAEST(tz), -1);
  return { start: toAESTStart(yday, tz), end: toAESTEnd(yday, tz) };
}

function lastWeekSameWindow(tz: string) {
  const day = addDaysYmd(todayAEST(tz), -7);
  return { start: toAESTStart(day, tz), end: toAESTEnd(day, tz) };
}

async function safeQuery<T = Row>(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  table: string,
  build: (q: any) => any
): Promise<T[]> {
  try {
    // Every row, not the first 1,000: these are added up.
    const { data, error } = await allRows<T>(build(supabase.from(table).select('*')).order('id'));
    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function centsToDollars(cents: number) {
  return (cents / 100).toFixed(2);
}

export async function runLiveMonitor(businessId: string): Promise<LiveMonitorResult> {
  const supabase = createServerSupabaseClient();
  const tz = await resolveBusinessTimezone(businessId);
  const today = todayStart(tz);
  const yesterday = yesterdayWindow(tz);
  const lastWeek = lastWeekSameWindow(tz);
  const since7 = daysAgo(7);

  const [
    todaySales,
    todaySaleItems,
    products,
    stockMovements,
    staffShifts,
  ] = await Promise.all([
    safeQuery(supabase, 'pos_sales', q =>
      q.eq('business_id', businessId).eq('status', 'completed').gte('created_at', today).order('created_at', { ascending: false })
    ),
    (async (): Promise<Row[]> => {
      try {
        const { data } = await allRows(supabase
          .from('pos_sales')
          .select('pos_sale_items(product_name, quantity, unit_price, line_total)')
          .eq('business_id', businessId).eq('status', 'completed')
          .gte('created_at', today).order('id'));
        return (data ?? []).flatMap((s: Row) => Array.isArray(s.pos_sale_items) ? s.pos_sale_items as Row[] : []);
      } catch { return []; }
    })(),
    safeQuery(supabase, 'pos_products', q =>
      q.eq('business_id', businessId).order('name')
    ),
    safeQuery(supabase, 'stock_movements', q =>
      q.eq('business_id', businessId).gte('created_at', since7).order('created_at', { ascending: false })
    ),
    safeQuery(supabase, 'staff_shifts', q =>
      q.eq('business_id', businessId).gte('start_time', today)
    ),
  ]);

  // --- Revenue, from the one revenue helper (it stops when a page cannot be read) ---
  const [todayRevenue, yesterdayRevenue, lastWeekRevenue] = (await Promise.all([
    getRevenueForWindow(businessId, today, new Date().toISOString()),
    getRevenueForWindow(businessId, yesterday.start, yesterday.end),
    getRevenueForWindow(businessId, lastWeek.start, lastWeek.end),
  ])).map(w => Math.round(w.revenue * 100));

  // --- Top products today ---
  const productRevMap: Record<string, { name: string; qty: number; revenue_cents: number }> = {};
  for (const item of todaySaleItems) {
    const name = item.product_name ?? item.name ?? item.product_id ?? 'Unknown';
    const qty = Number(item.quantity ?? 1);
    const rev = Math.round((Number(item.line_total) || 0) * 100);
    if (!productRevMap[name]) productRevMap[name] = { name, qty: 0, revenue_cents: 0 };
    productRevMap[name].qty += qty;
    productRevMap[name].revenue_cents += rev;
  }
  const topProductsToday = Object.values(productRevMap)
    .sort((a, b) => b.revenue_cents - a.revenue_cents)
    .slice(0, 5);

  // --- Stock status ---
  const counted = products.filter(p => isStockTracked(p as StockFlags)); // TILL-FIX-1 P1
  const lowStockProducts = counted.filter(p => {
    const stock = Number(p.current_stock ?? p.stock_quantity ?? 0);
    const threshold = Number(p.low_stock_threshold ?? p.reorder_point ?? 5);
    return stock > 0 && stock <= threshold;
  });
  const outOfStock = counted.filter(p => {
    const stock = Number(p.current_stock ?? p.stock_quantity ?? null);
    return stock !== null && stock <= 0;
  });

  // --- Active staff ---
  const activeStaff = staffShifts.filter(s => !s.end_time || new Date(s.end_time) > new Date());

  // --- Data freshness ---
  const lastSale = todaySales[0] ?? null;
  const lastSaleAt = lastSale?.created_at ?? null;
  const hasPosData = todaySales.length > 0 || products.length > 0;
  const hasInventory = products.length > 0 || stockMovements.length > 0;

  let freshness: 'live' | 'stale' | 'empty' = 'empty';
  if (todaySales.length > 0) {
    const minutesAgo = lastSaleAt
      ? (Date.now() - new Date(lastSaleAt).getTime()) / 60000
      : Infinity;
    freshness = minutesAgo < 120 ? 'live' : 'stale';
  } else if (hasPosData) {
    freshness = 'stale';
  }

  // --- Build alerts (pure data, no AI) ---
  const alerts: LiveAlert[] = [];

  for (const p of outOfStock.slice(0, 5)) {
    alerts.push({
      type: 'stockout_risk',
      severity: 'critical',
      title: `${p.name} is out of stock`,
      detail: `Current stock: 0. Customers may be turned away.`,
    });
  }

  // INV-STOCK-BASELINE — nobody has ever counted it: say that, not that it is running out.
  const checked = lowStockProducts.length ? await countedOrNone(supabaseAdmin, businessId, null, lowStockProducts.slice(0, 5).map(p => String(p.id))) : new Set<string>();
  for (const p of lowStockProducts.slice(0, 5)) {
    const stock = Number(p.current_stock ?? p.stock_quantity ?? 0);
    if (!checked.has(String(p.id))) {
      alerts.push({ type: 'stockout_risk', severity: 'info', title: `Count ${p.name}`, detail: `The record says ${stock} left, but nobody has ever counted it.` });
      continue;
    }
    alerts.push({
      type: 'stockout_risk',
      severity: 'warning',
      title: `${p.name} is running low`,
      detail: `Only ${stock} units left — below reorder point.`,
    });
  }

  const vsYesterday = pctChange(todayRevenue, yesterdayRevenue);
  if (vsYesterday !== null && vsYesterday <= -30 && todayRevenue > 0) {
    alerts.push({
      type: 'slow',
      severity: 'warning',
      title: `Sales ${Math.abs(vsYesterday)}% below yesterday`,
      detail: `A$${centsToDollars(todayRevenue)} today vs A$${centsToDollars(yesterdayRevenue)} yesterday.`,
    });
  } else if (vsYesterday !== null && vsYesterday >= 30 && todayRevenue > 0) {
    alerts.push({
      type: 'surge',
      severity: 'info',
      title: `Sales up ${vsYesterday}% vs yesterday`,
      detail: `A$${centsToDollars(todayRevenue)} today vs A$${centsToDollars(yesterdayRevenue)} yesterday.`,
    });
  }

  // --- AI commentary (only when there's real data to comment on) ---
  let ariaCommentary: string | null = null;
  let recommendations: LiveRecommendation[] = [];

  if (hasPosData && (todaySales.length > 0 || products.length > 5)) {
    const context = {
      today_revenue_dollars: (todayRevenue / 100).toFixed(2),
      today_transactions: todaySales.length,
      vs_yesterday_pct: vsYesterday,
      vs_last_week_pct: pctChange(todayRevenue, lastWeekRevenue),
      top_products: topProductsToday.map(p => ({
        name: p.name,
        qty: p.qty,
        revenue: (p.revenue_cents / 100).toFixed(2),
      })),
      out_of_stock_count: outOfStock.length,
      low_stock_count: lowStockProducts.length,
      out_of_stock_names: outOfStock.slice(0, 5).map(p => p.name),
      low_stock_names: lowStockProducts.slice(0, 5).map(p => p.name),
      active_staff: activeStaff.length,
    };

    const result = await runAriaModel<{
      commentary: string;
      recommendations: Array<{ action: string; reason: string; category: string; urgency: string }>;
    }>({
      task: 'sales_analysis',
      systemPrompt: `You are Aria, an AI co-owner for an Australian retail/café/bottle shop.
Analyse real-time POS data and give a short, direct observation about what is happening right now.
Only reference data provided — never invent figures.
Be frank. Owners want clear, actionable intelligence, not reassurance.
Australian context: GST inclusive pricing, EFTPOS common, public holiday surcharges apply.`,
      userPrompt: `Live business data right now:\n${JSON.stringify(context, null, 2)}\n\nReturn JSON:\n{
  "commentary": "2-3 sentence direct observation of what is happening in this business right now",
  "recommendations": [
    { "action": "...", "reason": "...", "category": "pricing|ordering|staffing|marketing|operations", "urgency": "now|today|this_week" }
  ]
}`,
      maxTokens: 600,
      temperature: 0.15,
    });

    if (result.ok && result.data) {
      ariaCommentary = result.data.commentary ?? null;
      recommendations = (result.data.recommendations ?? []).slice(0, 4).map(r => ({
        action: String(r.action ?? ''),
        reason: String(r.reason ?? ''),
        category: (r.category as LiveRecommendation['category']) ?? 'operations',
        urgency: (r.urgency as LiveRecommendation['urgency']) ?? 'today',
      }));
    }
  }

  return {
    data_status: {
      has_pos_data: hasPosData,
      has_inventory: hasInventory,
      has_staff: staffShifts.length > 0,
      last_sale_at: lastSaleAt,
      freshness,
    },
    live_summary: {
      today_revenue_cents: todayRevenue,
      today_transaction_count: todaySales.length,
      today_vs_yesterday_pct: vsYesterday,
      today_vs_last_week_pct: pctChange(todayRevenue, lastWeekRevenue),
      top_products_today: topProductsToday,
      low_stock_count: lowStockProducts.length,
      out_of_stock_count: outOfStock.length,
      active_staff_count: activeStaff.length,
    },
    alerts,
    recommendations,
    aria_commentary: ariaCommentary,
    generated_at: new Date().toISOString(),
  };
}
