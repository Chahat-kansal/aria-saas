import { nextCutoff } from '@/lib/suppliers/cutoff'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { BaseAgent } from './base-agent';
import { UNASSIGNED_SUPPLIER, supplierIdForDb } from './reorder-draft'
import type { AgentType, AgentDecisionInput, AgentRunResult } from './types';
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'

// Lead times by known AU supplier shorthand (days)
const KNOWN_LEAD_TIMES: Record<string, number> = {
  ALM: 2, ILG: 3, LMG: 3,
};
const DEFAULT_LEAD_DAYS = 5;
const TARGET_COVER_DAYS = 14;
const MIN_AVG_DAILY = 0.1; // skip very slow movers

function zFromServiceLevel(sl: number): number {
  if (sl >= 0.99) return 2.33;
  if (sl >= 0.98) return 2.05;
  if (sl >= 0.95) return 1.65;
  if (sl >= 0.90) return 1.28;
  if (sl >= 0.85) return 1.04;
  return 0.84;
}

function sampleStdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

interface ProductRow {
  id: string; name: string; sku: string | null; case_quantity: number | null;
  stock_quantity: number; supplier_id: string | null;
}
interface SupplierRow {
  id: string; name: string; email: string | null; lead_time_days: number | null;
  delivery_days: number[] | null; order_cutoff_days: number[] | null; short_code: string | null;
}
interface POLine {
  /** null = no cost on file. It used to be $0, or a catalogue figure that is only 40% of the sell price. */
  product: ProductRow; qty: number; unit_cost: number | null; total: number | null; urgency: number; avg_daily: number;
  trend: 'up' | 'down' | 'same'; price_change_pct: number; stock_days: number;
}

function calcNextDeliveryDate(deliveryDays: number[], leadTimeDays: number): Date {
  if (!deliveryDays.length) return new Date(Date.now() + (leadTimeDays || DEFAULT_LEAD_DAYS) * 86400000)
  const todayDow = (new Date().getDay() + 6) % 7
  for (let offset = 1; offset <= 14; offset++) {
    const dow = (todayDow + offset) % 7
    if (deliveryDays.includes(dow)) return new Date(Date.now() + offset * 86400000)
  }
  return new Date(Date.now() + (leadTimeDays || DEFAULT_LEAD_DAYS) * 86400000)
}

export class ReorderAgent extends BaseAgent {
  type: AgentType = 'reorder';

  async run(business_id: string): Promise<AgentRunResult> {
    const started = Date.now();
    const errors: Error[] = [];
    const settings = await this.getSettings(business_id);
    if (!settings.enabled) return { decisions: [], errors: [], duration_ms: Date.now() - started };

    try {
      // Fetch active products with stock tracking
      const { data: products, error: prodErr } = await allRows(this.supabase.from('pos_products')
        .select('id,name,sku,case_quantity,stock_quantity,supplier_id')
        .eq('business_id', business_id).eq('is_active', true).not('track_stock', 'is', false).not('track_inventory', 'is', false).order('id'));

      if (prodErr) throw new Error('product read failed: ' + prodErr.message);
      if (!products?.length) return { decisions: [], errors: [], duration_ms: Date.now() - started };

      // Fetch 30-day sales per product — two-step to exclude voided sales
      // Include created_at to build per-day unit maps for σ_D statistical safety stock
      const serviceLevel = Number((settings.config as Record<string, unknown>).service_level ?? 0.95);
      const Z = zFromServiceLevel(serviceLevel);

      const cutoff = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data: recentSales, error: salesErr } = await allRows(this.supabase.from('pos_sales')
        .select('id,created_at')
        .eq('business_id', business_id)
        .eq('status', 'completed')
        .gte('created_at', cutoff).order('id'));
      if (salesErr) throw new Error('sales read failed: ' + salesErr.message);
      const recentSaleIds = (recentSales ?? []).map(s => s.id);
      const saleDateMap = new Map<string, string>(
        (recentSales ?? []).map(s => [s.id, String(s.created_at).slice(0, 10)])
      );

      const sold30d = new Map<string, number>();
      // dailyUnitsByProduct[product_id][dateStr] = units sold that day
      const dailyUnitsByProduct = new Map<string, Map<string, number>>();

      if (recentSaleIds.length > 0) {
        const { data: saleItems, error: itemErr } = await allRowsFor(recentSaleIds, some => this.supabase.from('pos_sale_items')
          .select('product_id,quantity,sale_id')
          .in('sale_id', some)
          .in('product_id', products.map(p => p.id)).order('id'));
        if (itemErr) throw new Error('sale items read failed: ' + itemErr.message);
        for (const si of (saleItems ?? [])) {
          sold30d.set(si.product_id, (sold30d.get(si.product_id) ?? 0) + (si.quantity ?? 0));
          const dateStr = saleDateMap.get(String(si.sale_id)) ?? '';
          if (dateStr) {
            if (!dailyUnitsByProduct.has(si.product_id)) dailyUnitsByProduct.set(si.product_id, new Map());
            const dayMap = dailyUnitsByProduct.get(si.product_id)!;
            dayMap.set(dateStr, (dayMap.get(dateStr) ?? 0) + Number(si.quantity ?? 0));
          }
        }
      }

      // Fetch 90-day sales for trend calculation
      const cutoff90 = new Date(Date.now() - 90 * 86400000).toISOString();
      const { data: sales90, error: s90Err } = await allRows(this.supabase.from('pos_sales')
        .select('id').eq('business_id', business_id).eq('status', 'completed')
        .gte('created_at', cutoff90).order('id'));
      if (s90Err) throw new Error('90-day sales read failed: ' + s90Err.message);
      const sold90d = new Map<string, number>();
      if ((sales90 ?? []).length > 0) {
        const { data: items90, error: i90Err } = await allRowsFor((sales90 ?? []).map(s => s.id), some => this.supabase.from('pos_sale_items')
          .select('product_id,quantity')
          .in('sale_id', some)
          .in('product_id', products.map(p => p.id)).order('id'));
        if (i90Err) throw new Error('90-day sale items read failed: ' + i90Err.message);
        for (const si of (items90 ?? [])) {
          sold90d.set(si.product_id, (sold90d.get(si.product_id) ?? 0) + (si.quantity ?? 0));
        }
      }

      // Fetch suppliers (extended with delivery schedule fields)
      const supplierIds = [...new Set(products.map(p => p.supplier_id).filter(Boolean))] as string[];
      // BROKEN-WRITES-1 (B2) — pos_suppliers has no lead_time_days column, so asking for it failed the whole
      // read and every supplier came back "Unassigned" with no email. Lead time falls back below.
      const { data: suppliers, error: supErr } = await this.supabase.from('pos_suppliers')
        .select('id,name,email,delivery_days,order_cutoff_days,short_code').in('id', supplierIds);
      if (supErr) throw new Error('supplier read failed: ' + supErr.message);
      const supplierMap = new Map<string, SupplierRow>((suppliers ?? []).map(s => [s.id, { ...s, lead_time_days: null } as SupplierRow]));

      // Fetch price history for price-change detection (last 60 days)
      const cutoff60 = new Date(Date.now() - 60 * 86400000).toISOString();
      const { data: recentPrices, error: priceErr } = await allRows(this.supabase.from('supplier_product_prices')
        .select('product_id,cost_price,recorded_at')
        .in('supplier_id', supplierIds)
        .gte('recorded_at', cutoff60)
        .order('recorded_at', { ascending: true }).order('id'));
      if (priceErr) { console.error('[reorder-agent] price history read failed:', priceErr.message); errors.push(new Error('price history read failed: ' + priceErr.message)); }
      const priceChangeMap = new Map<string, number>();
      const priceByProduct = new Map<string, { old: number; current: number }>();
      for (const p of (recentPrices ?? [])) {
        if (!p.product_id) continue;
        const ex = priceByProduct.get(p.product_id);
        if (!ex) priceByProduct.set(p.product_id, { old: Number(p.cost_price), current: Number(p.cost_price) });
        else ex.current = Number(p.cost_price);
      }
      for (const [pid, pd] of priceByProduct) {
        if (pd.old > 0) priceChangeMap.set(pid, ((pd.current - pd.old) / pd.old) * 100);
      }

      // Group proposed lines by supplier
      const poBySupplier = new Map<string, { supplier: SupplierRow; lines: POLine[] }>();
      const UNASSIGNED = UNASSIGNED_SUPPLIER;

      const costs = await resolveCostBatch(this.supabase, business_id, null);
      const aiSuggestionRows: Record<string, unknown>[] = [];

      for (const p of (products as ProductRow[])) {
        const avgDaily30 = (sold30d.get(p.id) ?? 0) / 30;
        const avgDaily90 = (sold90d.get(p.id) ?? 0) / 90;
        if (avgDaily30 < MIN_AVG_DAILY && avgDaily90 < MIN_AVG_DAILY) continue;
        const avgDaily = avgDaily30 || avgDaily90;

        // Trend: compare 30d velocity vs 90d velocity
        let trend: 'up' | 'down' | 'same' = 'same';
        let trendMultiplier = 1;
        if (avgDaily90 > 0) {
          if (avgDaily30 > avgDaily90 * 1.1) { trend = 'up'; trendMultiplier = 1.2; }
          else if (avgDaily30 < avgDaily90 * 0.9) { trend = 'down'; trendMultiplier = 0.85; }
        }

        const supplier = p.supplier_id ? supplierMap.get(p.supplier_id) : null;
        const leadDays = supplier?.lead_time_days ?? KNOWN_LEAD_TIMES[supplier?.name ?? ''] ?? DEFAULT_LEAD_DAYS;

        // Delivery-aware next delivery date
        const nextDelivery = calcNextDeliveryDate(supplier?.delivery_days ?? [], leadDays);
        const daysToDelivery = Math.round((nextDelivery.getTime() - Date.now()) / 86400000);

        // Statistical safety stock: SS = Z × σ_D × √LT
        // Build 30-day array including zero-sales days for proper σ_D
        const dayUnits = dailyUnitsByProduct.get(p.id);
        const dailyValues: number[] = [];
        for (let i = 0; i < 30; i++) {
          const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
          dailyValues.push(dayUnits?.get(d) ?? 0);
        }
        const sigmaD = sampleStdDev(dailyValues);
        const safetyStock = sigmaD > 0
          ? Z * sigmaD * Math.sqrt(leadDays)
          : avgDaily * leadDays * 1.5; // fallback when insufficient variance data

        const targetCover = daysToDelivery + TARGET_COVER_DAYS;
        const current = p.stock_quantity ?? 0;
        let rawQty = Math.max(0, Math.ceil(avgDaily * targetCover + safetyStock - current));
        rawQty = Math.ceil(rawQty * trendMultiplier);

        // ROP = D_avg × LT + SS
        const reorderPoint = avgDaily * leadDays + safetyStock;
        if (current >= reorderPoint && rawQty <= 0) continue;

        const caseQty = p.case_quantity ?? 1;
        const orderQty = rawQty <= 0 ? caseQty : (rawQty < caseQty ? caseQty : Math.ceil(rawQty / caseQty) * caseQty);
        const unitCost = costs.get(p.id)?.cost ?? null;
        const stockDays = avgDaily > 0 ? current / avgDaily : 999;
        const urgency = stockDays <= leadDays ? 1 : stockDays <= leadDays * 2 ? 0.7 : 0.3;
        const priceChangePct = Math.round((priceChangeMap.get(p.id) ?? 0) * 10) / 10;

        // Collect for supplier_ai_suggestions write
        if (p.supplier_id) {
          aiSuggestionRows.push({
            business_id, supplier_id: p.supplier_id, product_id: p.id, product_name: p.name,
            suggested_qty: orderQty, current_qty: current, trend,
            velocity_per_week: Math.round(avgDaily * 7 * 10) / 10,
            stock_days_remaining: Math.round(stockDays * 10) / 10,
            price_change_pct: priceChangePct, accepted: null,
            reason: trend === 'up' ? 'Sales trending up vs 90-day average.' : trend === 'down' ? 'Sales trending down — reduced order.' : priceChangePct > 3 ? 'Price increase detected — review before ordering.' : null,
          });
        }

        const line: POLine = { product: p, qty: orderQty, unit_cost: unitCost, total: unitCost === null ? null : orderQty * unitCost, urgency, avg_daily: avgDaily, trend, price_change_pct: priceChangePct, stock_days: Math.round(stockDays * 10) / 10 };
        const key = p.supplier_id ?? UNASSIGNED;

        if (!poBySupplier.has(key)) {
          poBySupplier.set(key, {
            supplier: supplier ?? { id: UNASSIGNED, name: 'Unassigned Supplier', email: null, lead_time_days: DEFAULT_LEAD_DAYS, delivery_days: null, order_cutoff_days: null, short_code: null },
            lines: [],
          });
        }
        poBySupplier.get(key)!.lines.push(line);
      }

      if (aiSuggestionRows.length > 0) {
        const { error: sugErr } = await this.supabase.from('supplier_ai_suggestions').insert(aiSuggestionRows)
        if (sugErr) console.error('[reorder-agent] supplier_ai_suggestions insert failed:', sugErr.message)
      }

      const decisions: AgentDecisionInput[] = [];
      const shopTz = await resolveBusinessTimezone(business_id);

      for (const [, po] of poBySupplier) {
        if (!po.lines.length) continue;
        po.lines.sort((a, b) => b.urgency - a.urgency);
        const totalCost = po.lines.reduce((s, l) => s + (l.total ?? 0), 0);
        const noCost = po.lines.filter(l => l.unit_cost === null).map(l => l.product.name);
        const left = noCost.length ? ` It leaves out ${noCost.slice(0, 5).join(', ')}${noCost.length > 5 ? ` and ${noCost.length - 5} more` : ''}: no cost on file.` : '';
        const topLines = po.lines.slice(0, 5).map(l => `${l.product.name}: ${l.qty} units ${l.unit_cost === null ? '(no cost on file)' : `@ A$${l.unit_cost.toFixed(2)} = A$${l.total!.toFixed(2)}`} (${l.avg_daily.toFixed(2)}/day avg)`).join('\n');

        const said = await this.claudeReason({
          system: 'You are Aria, generating purchase order reasoning for an Australian bottle shop owner. Be specific with numbers. Max 2 sentences. Australian English.',
          user: `Purchase order for ${po.supplier.name}:\n${topLines}\n${noCost.length === po.lines.length ? 'The total is not known: no cost on file for any line.' : `Total: A$${totalCost.toFixed(2)}.${left}`} Lines ordered by urgency. Explain why these items need reordering now.`,
          maxTokens: 128,
          agent_key: 'reorder',
          role: 'reorder',
          business_id,
        });

        const reasoning = noCost.length === po.lines.length ? said + ' The total is not known: no cost on file for any line.' : left ? said + ' The total is part of the order.' + left : said;

        // Save draft PO
        const { data: draft, error: draftErr } = await this.supabase.from('purchase_order_drafts').insert({
          business_id,
          draft_type: 'ai_generated',
          status: 'pending_approval',
          items: po.lines.map(l => ({ product_id: l.product.id, product_name: l.product.name, current_stock: l.product.stock_quantity, suggested_qty: l.qty, unit_cost_cents: l.unit_cost === null ? null : Math.round(l.unit_cost * 100), total_cost_cents: l.total === null ? null : Math.round(l.total * 100), reason: `avg ${l.avg_daily.toFixed(2)}/day` })),
          total_cost_cents: Math.round(totalCost * 100),
          aria_reasoning: reasoning,
          week_starting: new Date().toISOString().split('T')[0],
          supplier_id: supplierIdForDb(po.supplier.id),
          supplier_name: po.supplier.name,
          supplier_email: po.supplier.email,
        }).select('id').single();
        if (draftErr) {
          console.error('[reorder-agent] draft order was not saved:', draftErr.message);
          errors.push(new Error('Draft order for ' + po.supplier.name + ' was not saved: ' + draftErr.message));
          continue;
        }

        const cutoff = nextCutoff(po.supplier.order_cutoff_days, shopTz);
        decisions.push({
          business_id,
          agent_type: 'reorder',
          decision_data: {
            draft_id: draft.id,
            supplier_id: po.supplier.id,
            supplier_name: po.supplier.name,
            supplier_email: po.supplier.email,
            // The till screen (and a copy of it already open somewhere) formats unit_cost as a number, so unknown is a 0 with a flag beside it.
            lines: po.lines.map(l => ({ product_id: l.product.id, product_name: l.product.name, qty: l.qty, unit_cost: l.unit_cost ?? 0, total: l.total ?? 0, cost_unknown: l.unit_cost === null, urgency: l.urgency, trend: l.trend, price_change_pct: l.price_change_pct })),
            total_cost: totalCost,
            no_cost_on_file: noCost,
            ...(cutoff ? { order_by: cutoff.date } : {}),
          },
          reasoning: cutoff ? reasoning + ' ' + cutoff.says : reasoning,
          confidence_score: Math.min(0.95, po.lines.reduce((s, l) => s + l.urgency, 0) / po.lines.length),
          projected_impact_cents: Math.round(totalCost * 100),
          // C-D7 — it closes when this supplier's order day does.
          expires_at: [new Date(Date.now() + 7 * 86400000).toISOString(), cutoff?.at].filter((x): x is string => !!x).sort()[0],
        });
      }

      const saved = await this.saveDecisions(decisions);
      const result: AgentRunResult = { decisions: saved, errors, duration_ms: Date.now() - started };
      await this.logRun(business_id, result);
      return result;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      errors.push(err);
      console.error('[reorder-agent]', err.message);
      return { decisions: [], errors, duration_ms: Date.now() - started };
    }
  }
}
