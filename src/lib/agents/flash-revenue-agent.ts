import { meteoUrl } from '@/lib/weather-address'
import { isOvernight, spanAt, type HoursRow } from '@/lib/trading-hours'
import { offerBlocked, wholeShopOfferBlocked } from '@/lib/promotions/promo-check-load'
import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { supabaseAdmin } from '@/lib/supabase-admin';
import { todayAEST, toAESTStart, nowAEST, toAESTWallClock } from '@/lib/date-au';
import { sendSMS } from '@/lib/clicksend';
import { sendEmail } from '@/lib/external-apis';
import { trackAICall } from '@/lib/aria/ai-telemetry';
import { BaseAgent } from './base-agent';
import type { AgentType, AgentRunResult } from './types';
import { CANONICAL_COLS } from '@/lib/aria/schema-registry';
import { payForSheets } from '@/lib/staff/rates-on-file';
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone';
import { resolveCostBatch } from '@/lib/inventory/resolve-cost';
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot';

// INTEL-COMPUTE-4 — every pos_sales query in this file's trigger checks (checkRevenueShortfall,
// checkDeadPeriod, checkBasketSizeDrop, checkLabourOverallocation) used neq('voided'), admitting
// draft/refunded rows into the baseline this auto-executing agent (mode:'auto' can fire real
// interventions — discounts, SMS blasts) decides against. status='completed' matches
// getRevenueSnapshot()'s canonical rule.

/**
 * REPAIR-6 P5 — completed-sale revenue over the 2 hours ending at `now`, via the canonical paged sum.
 * `revenue: null` (with the error) when the read failed — unknown, never $0.
 */
export async function readTwoHourRevenueBaseline(
  businessId: string,
  now: Date = new Date(),
): Promise<{ revenue: number | null; error?: Error }> {
  const from = new Date(now.getTime() - 7200000).toISOString();
  try {
    return { revenue: (await getRevenueForWindow(businessId, from, now.toISOString())).revenue };
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e));
    console.error('[flash-revenue] 2h baseline unavailable — recorded as unknown:', error.message);
    return { revenue: null, error };
  }
}

interface FiredTrigger {
  type: string;
  data: Record<string, unknown>;
  severity: 'critical' | 'high' | 'normal';
}

interface InterventionChoice {
  intervention_type: string;
  channel: string;
  target_segment: string;
  message_text: string;
  discount_pct: number | null;
  product_ids: string[] | null;
  reasoning: string;
  expected_lift_pct: number;
  expires_minutes: number;
}

interface ExpiringProduct {
  id: string;
  name: string;
  price: number;
  stock_quantity: number;
  expiry_date: string;
  /** null = no cost on file. */
  cost?: number | null;
}

/** A discount has to be one somebody chose. It fell back to 10, 12, 15 or 20% when the suggestion had none. */
export const discountOk = (c: { discount_pct: number | null }): boolean => Number(c.discount_pct) > 0 && Number(c.discount_pct) < 100;

export class FlashRevenueAgent extends BaseAgent {
  type: AgentType = 'flash_revenue';

  async run(business_id: string): Promise<AgentRunResult> {
    const t0 = Date.now();
    const errors: Error[] = [];

    const settings = await this.getSettings(business_id);
    if (!settings.enabled) return { decisions: [], errors: [], duration_ms: 0 };

    const config = settings.config as {
      cooldown_minutes?: number;
      min_gap_between_sms_days?: number;
      trading_hours_start?: number;
      trading_hours_end?: number;
      enabled_triggers?: string[];
      revenue_shortfall_threshold_pct?: number;
      dead_period_minutes?: number;
      expiry_stock_minimum?: number;
      labour_pct_threshold?: number;
      basket_drop_threshold_pct?: number;
      mode?: string;
      best_interventions?: string[];
      failed_interventions?: string[];
      intervention_success_rates?: Record<string, number>;
    };

    // STEP 1 — Trading hours check, on the shop's own clock
    const wall = nowAEST(await resolveBusinessTimezone(business_id)), aestHour = wall.getUTCHours();
    const tradingStart = config.trading_hours_start ?? 7;
    const tradingEnd = config.trading_hours_end ?? 22;
    let trading = tradingEnd > tradingStart ? aestHour >= tradingStart && aestHour < tradingEnd : aestHour >= tradingStart || aestHour < tradingEnd;
    if (config.trading_hours_start == null && config.trading_hours_end == null) {
      // A shop that closes after midnight goes by its own hours. Every other shop keeps 7 to 22.
      const { data: hours, error: hoursErr } = await supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', business_id);
      if (hoursErr) console.error('[flash-revenue] opening hours unread, 7 to 22 used:', hoursErr.message);
      const rows = (Array.isArray(hours) ? hours : []) as HoursRow[];
      if (rows.some(isOvernight)) trading = !!spanAt(rows, wall.getUTCDay(), aestHour * 60 + wall.getUTCMinutes());
    }
    if (!trading) {
      return { decisions: [], errors: [], duration_ms: Date.now() - t0 };
    }

    // STEP 2 — Cooldown check
    const cooldownMin = config.cooldown_minutes ?? 90;
    const cooldownCutoff = new Date(Date.now() - cooldownMin * 60000).toISOString();
    const { count: recentCount } = await supabaseAdmin
      .from('flash_interventions')
      .select('*', { count: 'exact', head: true })
      .eq('business_id', business_id)
      .gte('executed_at', cooldownCutoff)
      .is('cancelled_at', null);

    if ((recentCount ?? 0) > 0) {
      return { decisions: [], errors: [], duration_ms: Date.now() - t0 };
    }

    // Also prevent more than 1 intervention per trigger type per hour
    const startOfHour = new Date();
    startOfHour.setMinutes(0, 0, 0);

    // STEP 3 — Fetch business info
    const { data: biz } = await supabaseAdmin
      .from('businesses')
      .select('id,name,industry,lat,lng,suburb,city,subscription_status')
      .eq('id', business_id)
      .maybeSingle();

    if (!biz) return { decisions: [], errors: [new Error('Business not found')], duration_ms: Date.now() - t0 };

    // 'competitor_promotion' is left out of the default list on purpose. It read columns that do not exist, so it has never
    // fired; in auto mode it could start a discount. An owner turns it on by naming it in enabled_triggers.
    const enabledTriggers = config.enabled_triggers ?? [
      'revenue_shortfall', 'dead_period', 'expiry_stock', 'weather_event',
      'quiet_day', 'labour_overallocation', 'basket_size_drop',
    ];

    // STEP 4 — Gather all 8 trigger metrics in parallel
    const [t1, t2, t3, t4, t5, t6, t7, t8] = await Promise.allSettled([
      enabledTriggers.includes('revenue_shortfall') ? this.checkRevenueShortfall(business_id, config.revenue_shortfall_threshold_pct ?? 40) : Promise.resolve(null),
      enabledTriggers.includes('dead_period') ? this.checkDeadPeriod(business_id, config.dead_period_minutes ?? 20) : Promise.resolve(null),
      enabledTriggers.includes('expiry_stock') ? this.checkExpiryStock(business_id, config.expiry_stock_minimum ?? 5) : Promise.resolve(null),
      enabledTriggers.includes('weather_event') ? this.checkWeatherEvent(biz.lat, biz.lng) : Promise.resolve(null),
      enabledTriggers.includes('competitor_promotion') ? this.checkCompetitorPromotion(business_id) : Promise.resolve(null),
      enabledTriggers.includes('quiet_day') ? this.checkQuietDay(business_id, aestHour) : Promise.resolve(null),
      enabledTriggers.includes('labour_overallocation') ? this.checkLabourOverallocation(business_id, config.labour_pct_threshold ?? 45) : Promise.resolve(null),
      enabledTriggers.includes('basket_size_drop') ? this.checkBasketSizeDrop(business_id, config.basket_drop_threshold_pct ?? 20) : Promise.resolve(null),
    ]);

    const firedTriggers: FiredTrigger[] = [];
    for (const result of [t1, t2, t3, t4, t5, t6, t7, t8]) {
      if (result.status === 'fulfilled' && result.value) {
        firedTriggers.push(result.value);
      } else if (result.status === 'rejected') {
        errors.push(result.reason as Error);
      }
    }

    if (firedTriggers.length === 0) {
      await this.logRun(business_id, { decisions: [], errors, duration_ms: Date.now() - t0 }, 'cron_15min');
      return { decisions: [], errors, duration_ms: Date.now() - t0 };
    }

    // Check per-trigger hour dedup
    const primaryTrigger = firedTriggers[0];
    const { count: hourCount } = await supabaseAdmin
      .from('flash_interventions')
      .select('*', { count: 'exact', head: true })
      .eq('business_id', business_id)
      .eq('triggered_by', primaryTrigger.type)
      .gte('executed_at', startOfHour.toISOString())
      .is('cancelled_at', null);

    if ((hourCount ?? 0) > 0) {
      return { decisions: [], errors, duration_ms: Date.now() - t0 };
    }

    // STEP 5 — Haiku intervention selection
    const expiringProducts: ExpiringProduct[] = t3.status === 'fulfilled' && t3.value?.data?.data
      ? (t3.value.data.data as unknown as ExpiringProduct[])
      : [];

    const { count: loyaltyCount } = await supabaseAdmin
      .from('pos_customers')
      .select('*', { count: 'exact', head: true })
      .eq('business_id', business_id)
      .gt('loyalty_points', 0);

    const { data: lastInterventions } = await supabaseAdmin
      .from('flash_interventions')
      .select('intervention_type')
      .eq('business_id', business_id)
      .order('executed_at', { ascending: false })
      .limit(3);

    const bizContext = {
      industry: biz.industry,
      active_loyalty_members: loyaltyCount ?? 0,
      sms_enabled: !!process.env.CLICKSEND_API_KEY,
      expiring_products: expiringProducts.slice(0, 5),
      last_intervention_types: (lastInterventions ?? []).map(i => i.intervention_type),
      best_interventions: config.best_interventions ?? [],
      failed_interventions: config.failed_interventions ?? [],
      intervention_success_rates: config.intervention_success_rates ?? {},
    };

    const systemPrompt = `You are Aria's Flash Revenue Agent for an Australian ${biz.industry ?? 'retail'} business.
A revenue trigger has fired. Choose the SINGLE best intervention to execute RIGHT NOW based on the trigger data and business context.
Consider: customer fatigue (don't over-SMS), urgency, expected lift, and which interventions have historically worked.
Prioritise interventions that work quickly (within 30 minutes).
Return ONLY valid JSON with no markdown.`;

    const userPrompt = JSON.stringify({ fired_triggers: firedTriggers, business_context: bizContext });

    const userPromptFull = userPrompt + '\n\nRespond with JSON only:\n{"intervention_type":"sms_blast|push_notification|online_menu_flash|community_post|loyalty_offer|bundle_activation|counter_offer|markdown_expiry","channel":"sms|push|email|community|pos_display|online_menu","target_segment":"lapsed_2km|loyalty_members|all_opted_in|online_only|vip_only","message_text":"string (max 160 chars)","discount_pct":null,"product_ids":null,"reasoning":"string","expected_lift_pct":15,"expires_minutes":60}';

    const intervention = await trackAICall<InterventionChoice | null>(
      {
        route: 'flash_revenue_agent',
        model: 'claude-haiku-4-5-20251001',
        businessId: business_id,
        purpose: 'intervention_selection',
        inputTokensEstimate: Math.ceil(userPromptFull.length / 4),
      },
      () => this.claudeStructured<InterventionChoice>({
        system: systemPrompt,
        user: userPromptFull,
        maxTokens: 512,
      })
    );

    if (!intervention) {
      errors.push(new Error('Haiku returned no valid intervention'));
      return { decisions: [], errors, duration_ms: Date.now() - t0 };
    }

    // STEP 6 — Capture revenue baseline (last 2h)
    // REPAIR-6 P5 — this called an rpc named sum_revenue, which does not exist in production (pg_proc read
    // 21 Dec 2026: no such function), so every run errored into an UNPAGED fallback read whose error
    // was discarded: a busy venue's baseline was capped at 1,000 sales and a failed read became $0.
    // Now the canonical sum (revenue-snapshot.ts — status='completed', keyset-paged, throws rather than
    // returning a partial sum). getRevenueForWindow is the instant-window form of getRevenueForRange
    // (same sumCompletedSales); a calendar-day range is the wrong window for "the last 2 hours".
    // A failed read is recorded as UNKNOWN (null — the column is nullable; flash-outcomes already
    // treats a missing baseline as "no lift claimed"), never as a $0 baseline.
    const baselineNow = new Date();
    const baseline = await readTwoHourRevenueBaseline(business_id, baselineNow);
    const revenueIn2hBefore: number | null = baseline.revenue;
    if (baseline.error) errors.push(baseline.error);

    // STEP 7 — Execute intervention
    const expiresAt = new Date(Date.now() + (intervention.expires_minutes ?? 60) * 60000);
    const mode = settings.mayAct ? 'auto' : 'suggest'; // the shop-wide setting counts too (switch.ts)
    let targetCount = 0;
    const interventionData: Record<string, unknown> = { reasoning: intervention.reasoning };

    if (mode === 'auto') {
      try {
        targetCount = await this.executeIntervention(
          intervention,
          business_id,
          biz,
          expiresAt,
          interventionData,
          config.min_gap_between_sms_days ?? 7,
          expiringProducts,
        );
      } catch (err) {
        errors.push(err instanceof Error ? err : new Error(String(err)));
      }
    }

    // STEP 8 — Insert flash_interventions row
    const { data: flashRow, error: flashErr } = await supabaseAdmin
      .from('flash_interventions')
      .insert({
        business_id,
        triggered_by: primaryTrigger.type,
        trigger_data: { triggers: firedTriggers },
        intervention_type: intervention.intervention_type,
        intervention_data: interventionData,
        target_segment: intervention.target_segment,
        target_count: targetCount,
        channel: intervention.channel,
        message_text: intervention.message_text,
        discount_pct: intervention.discount_pct,
        product_ids: intervention.product_ids,
        expires_at: expiresAt.toISOString(),
        revenue_in_2h_before: revenueIn2hBefore,
      })
      .select('id')
      .maybeSingle();

    if (flashErr) errors.push(new Error(flashErr.message));

    // Log to aria_autopilot_actions
    try {
      await supabaseAdmin.from('aria_autopilot_actions').insert({
        business_id,
        action_type: 'flash_intervention',
        action_data: { intervention_type: intervention.intervention_type, triggered_by: primaryTrigger.type, target_count: targetCount },
        status: mode === 'auto' ? 'executed' : 'pending',
        executed_at: mode === 'auto' ? new Date().toISOString() : null,
      });
    } catch (e) { console.error('[non-fatal]', e) }

    // Projected impact — deterministic from historical baseline, never from AI
    // For revenue_shortfall: use historical baseline_1h_revenue × remaining hours × recovery rate
    // For other triggers: use max(recent 2h, 2× hourly baseline) × lift pct
    let projectedImpactCents: number;
    const triggerData = primaryTrigger.data as Record<string, unknown>;
    const baselineHourlyRev = Number(triggerData.baseline_1h_revenue ?? 0);
    if (primaryTrigger.type === 'revenue_shortfall') {
      const sigmaBelow = Number(triggerData.sigma_below ?? 1.5);
      const recoveryRate = Math.min(0.65, sigmaBelow * 0.20);
      // Remaining operating hours today (assume 9am–10pm = 13h window)
      const nowHour = nowAEST(await resolveBusinessTimezone(business_id)).getUTCHours();
      const remainingHours = Math.max(1, 22 - nowHour);
      const expectedRemaining = baselineHourlyRev > 0
        ? baselineHourlyRev * remainingHours
        : 0; // nothing measured to work from. It assumed a 30% shortfall on at least $50.
      projectedImpactCents = Math.round(Math.max(0, expectedRemaining * recoveryRate) * 100);
    } else {
      // Use max of recent revenue or 2× hourly historical baseline — prevents $0 on quiet hours
      const baseRev = Math.max(revenueIn2hBefore ?? 0, baselineHourlyRev * 2);
      projectedImpactCents = Math.round(baseRev * (Number(intervention.expected_lift_pct) || 0) / 100 * 100);
    }

    // Confidence = data strength, not lift magnitude
    // Higher sigma deviation = clearer signal = higher confidence (capped 0.55–0.92)
    const sigmaForConf = primaryTrigger.type === 'revenue_shortfall'
      ? Number(triggerData.sigma_below ?? 1.5)
      : 1.5;
    const confidence_score = Math.min(0.92, Math.max(0.55, 0.50 + sigmaForConf * 0.10));

    // STEP 9 — Save agent decision
    const decisions = await this.saveDecisions([{
      business_id,
      agent_type: 'flash_revenue',
      decision_data: {
        intervention,
        trigger_summary: firedTriggers,
        flash_intervention_id: flashRow?.id,
      },
      reasoning: intervention.reasoning,
      confidence_score,
      projected_impact_cents: projectedImpactCents,
      expires_at: expiresAt.toISOString(),
      status: mode === 'auto' ? 'auto_executed' : 'pending',
    }]);

    // Update flash row with decision id
    if (flashRow?.id && decisions[0]?.id) {
      await supabaseAdmin
        .from('flash_interventions')
        .update({ agent_decision_id: decisions[0].id })
        .eq('id', flashRow.id);
    }

    const result: AgentRunResult = { decisions, errors, duration_ms: Date.now() - t0 };
    await this.logRun(business_id, result, 'cron_15min');
    return result;
  }

  // ── Trigger checkers ──────────────────────────────────────────────────────────

  private async checkRevenueShortfall(business_id: string, threshold: number): Promise<FiredTrigger | null> {
    const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
    const nowHour = new Date().getUTCHours();
    const thirtyOneDaysAgo = new Date(Date.now() - 31 * 86400000).toISOString();

    const { data: currentSales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .gte('created_at', oneHourAgo).order('id'));

    const currentRevenue = (currentSales ?? []).reduce((s, r) => s + (Number(r.total_amount) || 0), 0);

    // Baseline: same hour across last 30 days
    const { data: historicSales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount,created_at')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .gte('created_at', thirtyOneDaysAgo)
      .lt('created_at', oneHourAgo).order('id'));

    const samePeriodSales = (historicSales ?? []).filter(s => {
      const h = new Date(s.created_at).getUTCHours();
      return h === nowHour;
    });

    if (samePeriodSales.length < 5) return null; // not enough history

    // Group by date and sum
    const byDate: Record<string, number> = {};
    for (const s of samePeriodSales) {
      const d = s.created_at.slice(0, 10);
      byDate[d] = (byDate[d] ?? 0) + (Number(s.total_amount) || 0);
    }
    const dailyTotals = Object.values(byDate);
    const mean = dailyTotals.reduce((a, b) => a + b, 0) / dailyTotals.length;
    if (mean < 5) return null;

    // Demand-curve-relative trigger: fire when >1.5σ below expected hourly demand
    const variance = dailyTotals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(dailyTotals.length - 1, 1);
    const stdDev = Math.sqrt(variance);
    const sigmaBelow = stdDev > 0 ? (mean - currentRevenue) / stdDev : (mean - currentRevenue) / mean;
    const shortfallPct = ((mean - currentRevenue) / mean) * 100;

    // Also accept legacy threshold as fallback when stdDev insufficient
    const triggered = sigmaBelow > 1.5 || (stdDev === 0 && shortfallPct > threshold);
    if (triggered) {
      return {
        type: 'revenue_shortfall',
        severity: sigmaBelow > 2.5 ? 'critical' : 'high',
        data: {
          shortfall_pct: Math.round(shortfallPct),
          sigma_below: Math.round(sigmaBelow * 10) / 10,
          current_1h_revenue: Math.round(currentRevenue * 100) / 100,
          baseline_1h_revenue: Math.round(mean * 100) / 100,
          baseline_std_dev: Math.round(stdDev * 100) / 100,
        },
      };
    }
    return null;
  }

  private async checkDeadPeriod(business_id: string, deadMinutes: number): Promise<FiredTrigger | null> {
    const { data: lastSale } = await supabaseAdmin
      .from('pos_sales')
      .select('created_at')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!lastSale) return null;
    const minutesSince = (Date.now() - new Date(lastSale.created_at).getTime()) / 60000;

    if (minutesSince > deadMinutes) {
      return {
        type: 'dead_period',
        severity: minutesSince > 45 ? 'critical' : 'high',
        data: { dead_minutes: Math.round(minutesSince), last_sale_at: lastSale.created_at },
      };
    }
    return null;
  }

  private async checkExpiryStock(business_id: string, minimumQty: number): Promise<FiredTrigger | null> {
    const fortyEightHours = new Date(Date.now() + 48 * 3600000).toISOString();

    const { data: products, error } = await allRows(supabaseAdmin
      .from('pos_products')
      .select('id,name,price,stock_quantity,expiry_date')
      .eq('business_id', business_id)
      .eq('is_active', true)
      .not('expiry_date', 'is', null)
      .lt('expiry_date', fortyEightHours)
      .not('track_stock', 'is', false).not('track_inventory', 'is', false)
      .gt('stock_quantity', minimumQty).order('id'));

    if (error) throw new Error('expiring stock could not be read: ' + error.message);
    if (!products?.length) return null;
    const costs = await resolveCostBatch(supabaseAdmin, business_id, null);

    return {
      type: 'expiry_stock',
      severity: 'high',
      data: {
        products: products.map(p => ({ id: p.id, name: p.name, price: p.price, stock_quantity: p.stock_quantity, expiry_date: p.expiry_date })),
        count: products.length,
        data: products.map(p => ({ ...p, cost: costs.get(p.id)?.cost ?? null })),
      },
    };
  }

  private async checkWeatherEvent(lat: number | null, lng: number | null): Promise<FiredTrigger | null> {
    const latitude = lat ?? -33.8688;
    const longitude = lng ?? 151.2093;

    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + latitude + '&longitude=' + longitude + '&hourly=weathercode&timezone=Australia%2FSydney&forecast_days=1';
      const res = await fetch(meteoUrl(url), { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;

      const data = await res.json() as { hourly?: { weathercode?: number[] } };
      const codes = data.hourly?.weathercode;
      if (!codes || codes.length < 2) return null;

      const currentHour = new Date().getHours();
      const currentCode = codes[currentHour] ?? 0;
      const prevCode = codes[Math.max(0, currentHour - 1)] ?? 0;

      // WMO code >= 61 = rain/storm. Fire if rain just started.
      if (currentCode >= 61 && prevCode < 61) {
        return {
          type: 'weather_event',
          severity: currentCode >= 80 ? 'critical' : 'high',
          data: { weather_code: currentCode, description: currentCode >= 80 ? 'heavy rain' : 'rain', lat: latitude, lng: longitude },
        };
      }
    } catch {
      // Weather API is non-critical — fail silently
    }
    return null;
  }

  private async checkCompetitorPromotion(business_id: string): Promise<FiredTrigger | null> {
    const oneDayAgo = new Date(Date.now() - 86400000).toISOString();

    // Product prices are kept on the watch itself (lib/aria/intelligence/competitor.ts): one price per product and no
    // earlier one. So "they dropped their price" cannot be said; "they are more than 5% under yours" can.
    const { data: watches, error: watchErr } = await supabaseAdmin
      .from('aria_competitor_watches')
      .select('competitor_name,last_result')
      .eq('business_id', business_id)
      .eq('is_active', true)
      .gte('last_checked_at', oneDayAgo);

    if (watchErr) console.error('[flash-revenue] competitor prices could not be read:', watchErr.message);
    type Found = { product_name: string; competitor_price: number | null; your_price: number | null };
    const promotions = (watches ?? []).flatMap(w =>
      ((w.last_result as { products_found?: Found[] } | null)?.products_found ?? []).map(p => ({ competitor_name: w.competitor_name, product: p.product_name, theirs: Number(p.competitor_price ?? 0), yours: Number(p.your_price ?? 0) })),
    ).filter(p => p.theirs > 0 && p.yours > 0 && p.theirs < p.yours * 0.95);

    if (!promotions.length) return null;

    return {
      type: 'competitor_promotion',
      severity: 'high',
      data: {
        competitors: promotions.map(p => ({ name: p.competitor_name, product: p.product, below_your_price_pct: Math.round((1 - p.theirs / p.yours) * 100) })),
        count: promotions.length,
      },
    };
  }

  private async checkQuietDay(business_id: string, currentHour: number): Promise<FiredTrigger | null> {
    const eightyFourDaysAgo = new Date(Date.now() - 84 * 86400000).toISOString();

    const { data: sales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount,created_at')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .gte('created_at', eightyFourDaysAgo).order('id'));

    if (!sales?.length) return null;

    // Group by day-of-week
    const tz = await resolveBusinessTimezone(business_id);
    const byDow: Record<number, number[]> = {};
    for (const s of sales) {
      const dow = toAESTWallClock(s.created_at, tz).getUTCDay();
      if (!byDow[dow]) byDow[dow] = [];
      byDow[dow].push(Number(s.total_amount) || 0);
    }

    const dowAvgs = Object.entries(byDow).map(([dow, amounts]) => ({
      dow: parseInt(dow),
      avg: amounts.reduce((a, b) => a + b, 0) / amounts.length,
    }));

    if (dowAvgs.length < 5) return null;

    dowAvgs.sort((a, b) => a.avg - b.avg);
    const todayDow = nowAEST(tz).getUTCDay();
    const bottomTwo = dowAvgs.slice(0, 2).map(d => d.dow);

    if (bottomTwo.includes(todayDow) && currentHour >= 9 && currentHour <= 14) {
      return {
        type: 'quiet_day',
        severity: 'normal',
        data: {
          today_dow: todayDow,
          avg_revenue_today_dow: Math.round(dowAvgs.find(d => d.dow === todayDow)?.avg ?? 0),
          best_day_avg: Math.round(dowAvgs[dowAvgs.length - 1].avg),
        },
      };
    }
    return null;
  }

  private async checkLabourOverallocation(business_id: string, threshold: number): Promise<FiredTrigger | null> {
    const midnight = new Date(toAESTStart(todayAEST())); // TZ-1: true AEST-midnight instant

    const [{ data: activeShifts, error: shiftErr }, { data: todaySales, error: saleErr }] = await Promise.all([
      allRows(supabaseAdmin
        .from('pos_timesheets')
        .select('clock_in,pay_rate_cents,staff_member_id,staff_id')
        .eq('business_id', business_id)
        .is('clock_out', null)
        .eq('status', 'active').order('id')),
      allRows(supabaseAdmin
        .from('pos_sales')
        .select('total_amount')
        .eq('business_id', business_id)
        .eq('status', 'completed')
        .gte('created_at', midnight.toISOString()).order('id')),
    ]);

    if (shiftErr || saleErr) throw new Error('wages against sales could not be read: ' + (shiftErr ?? saleErr)!.message);
    const revenueToday = (todaySales ?? []).reduce((s, r) => s + (Number(r.total_amount) || 0), 0);
    if (revenueToday < 50) return null;

    const now = Date.now();
    // A shift with no rate counted as $0, so the percentage came out low. Now each person's own rate, and no claim when one is unknown.
    const pay = await payForSheets(business_id, (activeShifts ?? []).map(t => ({ staff_member_id: t.staff_member_id, staff_id: t.staff_id, clock_in: t.clock_in, pay_rate_cents: t.pay_rate_cents, hours_worked: (now - new Date(t.clock_in).getTime()) / 3600000 })), await resolveBusinessTimezone(business_id));
    if (pay.unknown > 0) return null;
    const activeStaffCost = pay.total / 100;

    const labourPct = (activeStaffCost / revenueToday) * 100;

    if (labourPct > threshold) {
      return {
        type: 'labour_overallocation',
        severity: labourPct > 60 ? 'critical' : 'high',
        data: {
          labour_pct: Math.round(labourPct),
          active_staff_cost: Math.round(activeStaffCost * 100) / 100,
          revenue_today: Math.round(revenueToday * 100) / 100,
          active_shifts: activeShifts?.length ?? 0,
        },
      };
    }
    return null;
  }

  private async checkBasketSizeDrop(business_id: string, threshold: number): Promise<FiredTrigger | null> {
    const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();
    const nowHour = new Date().getUTCHours();

    const { data: lastHourSales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .gte('created_at', oneHourAgo).order('id'));

    if (!lastHourSales || lastHourSales.length < 3) return null;

    const lastHourAvg = lastHourSales.reduce((s, r) => s + (Number(r.total_amount) || 0), 0) / lastHourSales.length;

    const { data: historicSales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount,created_at')
      .eq('business_id', business_id)
      .eq('status', 'completed')
      .gte('created_at', thirtyDaysAgo)
      .lt('created_at', oneHourAgo).order('id'));

    const samePeriod = (historicSales ?? []).filter(s => new Date(s.created_at).getUTCHours() === nowHour);
    if (samePeriod.length < 10) return null;

    const baselineAvg = samePeriod.reduce((s, r) => s + (Number(r.total_amount) || 0), 0) / samePeriod.length;
    if (baselineAvg < 10) return null;

    const dropPct = ((baselineAvg - lastHourAvg) / baselineAvg) * 100;

    if (dropPct > threshold) {
      return {
        type: 'basket_size_drop',
        severity: dropPct > 35 ? 'critical' : 'normal',
        data: {
          drop_pct: Math.round(dropPct),
          last_hour_avg_basket: Math.round(lastHourAvg * 100) / 100,
          baseline_avg_basket: Math.round(baselineAvg * 100) / 100,
          sample_size: lastHourSales.length,
        },
      };
    }
    return null;
  }

  // ── Intervention executors ────────────────────────────────────────────────────

  private async executeIntervention(
    choice: InterventionChoice,
    business_id: string,
    biz: Record<string, unknown>,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
    smsDayGap: number,
    expiringProducts: ExpiringProduct[],
  ): Promise<number> {
    switch (choice.intervention_type) {
      case 'sms_blast':
        return this.executeSmsBlast(choice, business_id, interventionData, smsDayGap);
      case 'community_post':
        return this.executeCommunityPost(choice, business_id, interventionData);
      case 'loyalty_offer':
        return this.executeLoyaltyOffer(choice, business_id, expiresAt, interventionData);
      case 'bundle_activation':
        return this.executeBundleActivation(choice, business_id, expiresAt, interventionData);
      case 'markdown_expiry':
        return this.executeMarkdownExpiry(choice, business_id, expiresAt, interventionData, expiringProducts);
      case 'online_menu_flash':
        return this.executeOnlineMenuFlash(choice, business_id, expiresAt, interventionData);
      case 'counter_offer':
        return this.executeCounterOffer(choice, business_id, expiresAt, interventionData, smsDayGap);
      case 'push_notification':
        return this.executePushNotification(choice, business_id, biz, interventionData);
      default:
        return 0;
    }
  }

  private async executeSmsBlast(
    choice: InterventionChoice,
    business_id: string,
    interventionData: Record<string, unknown>,
    smsDayGap: number,
  ): Promise<number> {
    const smsGapCutoff = new Date(Date.now() - smsDayGap * 86400000).toISOString();

    // Customers who received SMS recently (from any channel)
    const { data: recentlySmsed } = await supabaseAdmin
      .from('flash_interventions')
      .select('target_segment')
      .eq('business_id', business_id)
      .eq('channel', 'sms')
      .gte('executed_at', smsGapCutoff);

    // Also check review requests
    let reviewSmsed: Array<{ customer_id: string }> | null = null;
    try {
      const { data: _rs } = await supabaseAdmin
        .from('review_requests')
        .select('customer_id')
        .eq('business_id', business_id)
        .gte('sent_at', smsGapCutoff);
      reviewSmsed = _rs as Array<{ customer_id: string }> | null;
    } catch (e) { console.error('[non-fatal]', e) }

    const recentCustomerIds = new Set((reviewSmsed ?? []).map(r => r.customer_id));

    let query = supabaseAdmin
      .from('pos_customers')
      .select('id,name,phone')
      .eq('business_id', business_id)
      .eq('marketing_consent', true)
      .not('phone', 'is', null);

    // Apply segment filter
    if (choice.target_segment === 'lapsed_2km') {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();
      query = query.lt('last_visit_at', thirtyDaysAgo);
    } else if (choice.target_segment === 'vip_only') {
      query = query.gt(CANONICAL_COLS.CUSTOMER_SPEND, 1000);
    }

    const { data: customers } = await query.limit(200);
    const eligible = (customers ?? []).filter(c => !recentCustomerIds.has(c.id));

    let sent = 0;
    for (const customer of eligible.slice(0, 100)) {
      const result = await sendSMS(customer.phone!, choice.message_text, { category: 'marketing', businessId: business_id, customerId: customer.id });
      if (result.ok) sent++;
    }

    interventionData.sms_sent = sent;
    interventionData.eligible_count = eligible.length;
    return sent;
  }

  private async executeCommunityPost(
    choice: InterventionChoice,
    business_id: string,
    interventionData: Record<string, unknown>,
  ): Promise<number> {
    const publish = (await this.getSettings(business_id)).config.publish_community_posts === true;
    const { error } = await supabaseAdmin
      .from('community_posts')
      .insert({
        business_id,
        // The columns are body and status. This has never published, so it is saved as a draft for the owner to post,
        // unless they have switched on config.publish_community_posts.
        body: choice.message_text,
        post_type: 'flash_deal',
        ai_generated: true,
        status: publish ? 'published' : 'draft',
        published_at: publish ? new Date().toISOString() : null,
      });

    if (error) console.error('[flash-revenue] community post not saved:', error.message);
    interventionData.community_post_created = !error;
    interventionData.community_post_status = error ? null : publish ? 'published' : 'draft';
    return error || !publish ? 0 : 1; // a draft has reached nobody
  }

  private async executeLoyaltyOffer(
    choice: InterventionChoice,
    business_id: string,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
  ): Promise<number> {
    if (!discountOk(choice)) { interventionData.promotion_skipped = 'no discount was chosen'; return 0; }
    const wholeShop = await wholeShopOfferBlocked(business_id, { product_ids: null, percent_off: choice.discount_pct });
    if (wholeShop) { interventionData.promotion_skipped = wholeShop; return 0; }
    const { data: promo, error } = await supabaseAdmin
      .from('pos_promotions')
      .insert({
        business_id,
        name: 'Flash Loyalty Offer — ' + new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' }),
        type: 'percentage',
        discount_type: 'percentage',
        discount_percent: choice.discount_pct,
        applies_to: 'all',
        requires_code: false,
        is_active: true,
        valid_from: new Date().toISOString(),
        valid_until: expiresAt.toISOString(),
        min_spend: 20,
      })
      .select('id')
      .maybeSingle();

    interventionData.promotion_id = promo?.id;
    if (error) console.error('[flash-revenue] promotion not saved:', error.message);
    interventionData.promotion_created = !error;
    return error ? 0 : 1;
  }

  private async executeBundleActivation(
    choice: InterventionChoice,
    business_id: string,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
  ): Promise<number> {
    if (!discountOk(choice)) { interventionData.promotion_skipped = 'no discount was chosen'; return 0; }
    if (!choice.product_ids?.length) return 0;
    const blocked = await offerBlocked(business_id, { product_ids: choice.product_ids, percent_off: choice.discount_pct });
    if (blocked) { interventionData.promotion_skipped = blocked; return 0; }

    const primaryProduct = choice.product_ids[0];
    const bundleProduct = choice.product_ids[1] ?? null;

    if (bundleProduct) {
      noted(await supabaseAdmin
        .from('pos_products')
        .update({ agent_bundle_product_id: bundleProduct, agent_bundle_price: choice.discount_pct ? undefined : undefined })
        .eq('id', primaryProduct)
        .eq('business_id', business_id), 'pos_products update');
    }

    const { data: promo, error: promoErr } = await supabaseAdmin
      .from('pos_promotions')
      .insert({
        business_id,
        name: 'Bundle Deal — ' + new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' }),
        type: 'percentage',
        discount_type: 'percentage',
        discount_percent: choice.discount_pct,
        applies_to: 'product',
        product_ids: choice.product_ids,
        requires_code: false,
        is_active: true,
        valid_from: new Date().toISOString(),
        valid_until: expiresAt.toISOString(),
      })
      .select('id')
      .maybeSingle();
    if (promoErr) { console.error('[flash-revenue] promotion not saved:', promoErr.message); interventionData.promotion_created = false; return 0; }

    interventionData.promotion_id = promo?.id;
    interventionData.bundle_products = choice.product_ids;
    return 1;
  }

  private async executeMarkdownExpiry(
    choice: InterventionChoice,
    business_id: string,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
    expiringProducts: ExpiringProduct[],
  ): Promise<number> {
    if (!discountOk(choice)) { interventionData.promotion_skipped = 'no discount was chosen'; return 0; }
    const targetProducts = choice.product_ids?.length ? expiringProducts.filter(p => choice.product_ids!.includes(p.id)) : expiringProducts.slice(0, 5);
    if (!targetProducts.length) return 0;

    const discountMultiplier = 1 - Number(choice.discount_pct) / 100;
    const originalPrices: Record<string, number> = {};
    const noCost: string[] = [], atCost: string[] = [];
    let updated = 0;

    for (const product of targetProducts) {
      // Without a cost on file there is no telling whether the new price loses money, so the price is left alone.
      if (product.cost == null) { noCost.push(product.name); continue; }
      originalPrices[product.id] = product.price;
      const newPrice = Math.max(product.cost, product.price * discountMultiplier);
      if (newPrice > product.price * discountMultiplier) atCost.push(product.name); // said on the record: the discount stopped at cost
      const { error } = await supabaseAdmin
        .from('pos_products')
        .update({ price: Math.round(newPrice * 100) / 100 })
        .eq('id', product.id)
        .eq('business_id', business_id);
      if (error) { console.error('[flash-revenue] price not changed:', error.message); delete originalPrices[product.id]; } else updated++;
    }

    interventionData.marked_down_products = targetProducts.filter(p => p.id in originalPrices).map(p => p.name);
    if (noCost.length) interventionData.no_cost_on_file = noCost;
    if (atCost.length) interventionData.stopped_at_cost = atCost;
    interventionData.original_prices = originalPrices;
    interventionData.revert_at = expiresAt.toISOString();
    interventionData.discount_pct = choice.discount_pct;
    return updated;
  }

  private async executeOnlineMenuFlash(
    choice: InterventionChoice,
    business_id: string,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
  ): Promise<number> {
    if (!discountOk(choice)) { interventionData.promotion_skipped = 'no discount was chosen'; return 0; }
    if (choice.product_ids?.length) {
      noted(await supabaseAdmin
        .from('pos_products')
        .update({ featured: true })
        .in('id', choice.product_ids)
        .eq('business_id', business_id), 'pos_products update');
    }

    const blocked = choice.product_ids?.length ? await offerBlocked(business_id, { product_ids: choice.product_ids, percent_off: choice.discount_pct }) : await wholeShopOfferBlocked(business_id, { product_ids: null, percent_off: choice.discount_pct });
    if (blocked) { interventionData.promotion_skipped = blocked; return 0; }
    const { data: promo, error: promoErr } = await supabaseAdmin
      .from('pos_promotions')
      .insert({
        business_id,
        name: 'Online Flash — ' + new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' }),
        type: 'percentage',
        discount_type: 'percentage',
        discount_percent: choice.discount_pct,
        applies_to: choice.product_ids?.length ? 'product' : 'all',
        product_ids: choice.product_ids ?? [],
        requires_code: false,
        is_active: true,
        valid_from: new Date().toISOString(),
        valid_until: expiresAt.toISOString(),
      })
      .select('id')
      .maybeSingle();
    if (promoErr) { console.error('[flash-revenue] promotion not saved:', promoErr.message); interventionData.promotion_created = false; return 0; }

    interventionData.promotion_id = promo?.id;
    interventionData.featured_product_ids = choice.product_ids;
    return 1;
  }

  private async executeCounterOffer(
    choice: InterventionChoice,
    business_id: string,
    expiresAt: Date,
    interventionData: Record<string, unknown>,
    smsDayGap: number,
  ): Promise<number> {
    if (!discountOk(choice)) { interventionData.promotion_skipped = 'no discount was chosen'; return 0; }
    // Loyalty-member-only promotion
    const wholeShop = await wholeShopOfferBlocked(business_id, { product_ids: null, percent_off: choice.discount_pct });
    if (wholeShop) { interventionData.promotion_skipped = wholeShop; return 0; }
    const { data: promo, error: promoErr } = await supabaseAdmin
      .from('pos_promotions')
      .insert({
        business_id,
        name: 'VIP Counter Offer — ' + new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' }),
        type: 'percentage',
        discount_type: 'percentage',
        discount_percent: choice.discount_pct,
        applies_to: 'all',
        requires_code: false,
        is_active: true,
        valid_from: new Date().toISOString(),
        valid_until: expiresAt.toISOString(),
        min_spend: 30,
      })
      .select('id')
      .maybeSingle();
    // Nobody is told about an offer the till does not have.
    if (promoErr) { console.error('[flash-revenue] promotion not saved:', promoErr.message); interventionData.promotion_created = false; return 0; }

    // Notify loyalty members via SMS (with fatigue prevention)
    const smsCount = await this.executeSmsBlast(
      { ...choice, target_segment: 'loyalty_members' },
      business_id,
      interventionData,
      smsDayGap,
    );

    interventionData.promotion_id = promo?.id;
    interventionData.loyalty_only = true;
    return smsCount;
  }

  private async executePushNotification(
    choice: InterventionChoice,
    business_id: string,
    biz: Record<string, unknown>,
    interventionData: Record<string, unknown>,
  ): Promise<number> {
    // Fall back to email via Resend if push tokens not available
    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
      interventionData.push_skipped = 'no_resend_key';
      return 0;
    }

    // EMAIL-CONSOLIDATE: consent is now enforced per-channel at the sendEmail chokepoint
    // (email_consent), so no ad-hoc marketing_consent pre-filter here.
    const { data: customers } = await supabaseAdmin
      .from('pos_customers')
      .select('id,email,name')
      .eq('business_id', business_id)
      .not('email', 'is', null)
      .limit(50);

    let sent = 0;
    for (const customer of (customers ?? []).slice(0, 20)) {
      try {
        const emailed = await sendEmail(
          { to: customer.email as string, subject: 'Flash Deal from ' + ((biz.name as string) ?? 'us') + '!', html: choice.message_text },
          { category: 'marketing', businessId: business_id, customerId: customer.id as string },
        );
        if (emailed) sent++;
      } catch (e) { console.error('[non-fatal]', e) }
    }

    interventionData.emails_sent = sent;
    return sent;
  }
}
