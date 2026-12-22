import * as Sentry from '@sentry/nextjs';
import Anthropic from '@anthropic-ai/sdk';
import { parseLLMJsonOr } from '@/lib/ai-json';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getBusinessItems, getBusinessSales } from '@/lib/business-data';
import { NextResponse } from 'next/server';
import { ARIA_VOICE } from '@/lib/aria-voice-guide';
import { getWeatherForecast, getUpcomingHolidays, getHolidayUplift, getWeatherUplift } from '@/lib/external-apis';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { guardOutput } from '@/lib/aria/ground-guard'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// M21 — which business to forecast reorders for, and whether to skip the 4-hour cache. The handler keeps its own messages.
const ReorderForecastBody = z.object({
  business_id: z.string().nullish(),
  force_refresh: zFlag.nullish(),
}).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  try {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ReorderForecastBody);
  if ('error' in parsed) return parsed.error;
  const { business_id, force_refresh } = parsed.data;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: business } = await supabase.from('businesses')
    .select('id, name, industry, city, data_source').eq('id', business_id).eq('user_id', user.id).single();
  if (!business) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const today = new Date().toISOString().split('T')[0];
  const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

  // Cache check
  if (!force_refresh) {
    const { data: cached } = await supabaseAdmin.from('reorder_forecasts')
      .select('forecast, generated_at').eq('business_id', business_id).eq('date', today).maybeSingle();
    if (cached && cached.generated_at > fourHoursAgo) {
      return NextResponse.json({ ...cached.forecast, cached: true });
    }
  }

  const dataSource = (business.data_source ?? 'aria_pos') as 'square' | 'aria_pos';
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const city = (business.city as string | null) ?? 'Melbourne';

  const [allItems, sales90, weatherForecast] = await Promise.all([
    getBusinessItems(business_id, dataSource),
    getBusinessSales(business_id, ninetyDaysAgo, dataSource),
    getWeatherForecast(city).catch(() => []),
  ]);

  const upcomingHolidays = getUpcomingHolidays(60, 'VIC');

  // FIX-HONESTY-1 — with zero products the page said "All items have sufficient stock — No orders
  // needed". There are no items to be sufficient. The existing no_data branch on the page says so.
  if (allItems.length === 0) {
    return NextResponse.json({
      items: [], upcoming_holidays: upcomingHolidays, ai_summary: null,
      generated_at: new Date().toISOString(), cached: false,
      no_data: true,
      no_data_message: 'You have no products in Aria yet, so there is nothing to forecast. Add your products (with stock levels) and Aria will suggest what to reorder and when.',
    });
  }

  const limitedData = sales90.length < 5;

  // Use items with reorder points if available, otherwise all low-stock items
  const itemsWithReorder = allItems.filter(i => i.isTracked !== false && i.reorderPoint > 0);
  const itemsToForecast = itemsWithReorder.length > 0
    ? itemsWithReorder
    : allItems.filter(i => i.isTracked !== false && i.currentStock <= 5).slice(0, 50); // cap at 50 when no reorder points set

  // Sales last 30 days for velocity
  const sales30 = sales90.filter(s => s.soldAt >= thirtyDaysAgo);

  // Build unit-sold map per item (last 30 days)
  const unitsSold: Record<string, number> = {};
  for (const sale of sales30) {
    for (const li of sale.lineItems) {
      const key = li.itemId;
      unitsSold[key] = (unitsSold[key] ?? 0) + li.quantity;
    }
  }

  // 1.0 = no holiday/event uplift applied. Real uplifts (>1) come from holiday/weather scoring later.
  const NO_UPLIFT = 1;

  type ForecastItem = {
    item_id: string; item_name: string; current_stock: number;
    velocity_per_day: number; days_remaining: number; adjusted_days_remaining: number;
    holiday_uplift: number; suggested_order: number; recommended_order_date: string;
    urgency: 'critical' | 'high' | 'medium' | 'low'; unit: string;
  };

  const forecastItems: ForecastItem[] = itemsToForecast
    .map((item): ForecastItem | null => {
      const sold30 = unitsSold[item.id] ?? unitsSold[item.externalId] ?? 0;
      const velocityPerDay = sold30 / 30;

        // Zero velocity: use stock level to determine urgency (no recent sales data)
        if (velocityPerDay === 0) {
          if (item.currentStock > 3) return null; // enough stock, skip
          const urgency: 'critical' | 'high' | 'medium' | 'low' = item.currentStock === 0 ? 'critical' : item.currentStock <= 1 ? 'high' : 'medium';
          return {
            item_id: item.id, item_name: item.name, current_stock: item.currentStock,
            velocity_per_day: 0, days_remaining: 999, adjusted_days_remaining: 999,
            holiday_uplift: NO_UPLIFT, suggested_order: Math.max(1, item.reorderPoint ?? 6),
            recommended_order_date: new Date().toISOString().split('T')[0],
            urgency, unit: item.unit,
          };
        }

      const holidayUplift = getHolidayUplift(14, item.name, 'VIC');
      const weatherUpliftForItem = getWeatherUplift(weatherForecast, item.name);
      const combinedUplift = Math.max(holidayUplift, weatherUpliftForItem);
      const adjustedVelocity = velocityPerDay * combinedUplift;

      const daysRemaining = item.currentStock / velocityPerDay;
      const adjustedDaysRemaining = item.currentStock / adjustedVelocity;

      const suggestedOrder = Math.max(0, Math.ceil(adjustedVelocity * 14 - item.currentStock));

      let urgency: 'critical' | 'high' | 'medium' | 'low';
      if (adjustedDaysRemaining <= 3) urgency = 'critical';
      else if (adjustedDaysRemaining <= 7) urgency = 'high';
      else if (adjustedDaysRemaining <= 14) urgency = 'medium';
      else urgency = 'low';

      const orderOffsetDays = urgency === 'critical' || urgency === 'high' ? 0
        : urgency === 'medium' ? 3 : 7;
      const orderDate = new Date(Date.now() + orderOffsetDays * 86400000).toISOString().split('T')[0];

      return {
        item_id: item.id,
        item_name: item.name,
        current_stock: item.currentStock,
        velocity_per_day: Math.round(velocityPerDay * 100) / 100,
        days_remaining: Math.round(daysRemaining * 10) / 10,
        adjusted_days_remaining: Math.round(adjustedDaysRemaining * 10) / 10,
        holiday_uplift: combinedUplift,
        suggested_order: suggestedOrder,
        recommended_order_date: orderDate,
        urgency,
        unit: item.unit,
      };
    })
    .filter((i): i is ForecastItem => i !== null && i.suggested_order > 0)
    .sort((a, b) => {
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      return order[a.urgency] - order[b.urgency];
    });

  // Claude summary
  let aiSummary = null;
  if (forecastItems.length > 0) {
    try {
      const context = {
        business_name: business.name,
        industry: business.industry,
        items_needing_reorder: forecastItems.slice(0, 15).map(i => ({
          name: i.item_name,
          current_stock: i.current_stock,
          days_left: i.adjusted_days_remaining,
          order_qty: i.suggested_order,
          urgency: i.urgency,
          holiday_uplift: i.holiday_uplift > 1 ? `×${i.holiday_uplift}` : null,
        })),
        upcoming_holidays: upcomingHolidays.map(h => `${h.name} in ${h.days_away} days`),
        data_note: limitedData ? 'Limited sales data available — base recommendations on stock levels and product catalogue only.' : null,
      };

      const _bizCtx = await getBusinessContext(business_id)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const msg = 
await trackAICall({ route: 'aria/reorder-forecast', model: 'claude-sonnet-4-6', businessId: business_id, purpose: 'reorder-summary' }, () => anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 600,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      temperature: 0.4,
        system: [{ type: 'text' as const, text: systemPrompt, cache_control: { type: 'ephemeral' as const } }],
        messages: [{
          role: 'user',
          content: `Reorder data: ${JSON.stringify(context)}
Return: {"summary":"2-3 sentences with specific items/quantities","urgent_items":["item names that are critical/high"],"holiday_note":"string or null","recommended_actions":[{"action":"string","by_when":"string"}]}`,
        }],
      }));
      const raw = msg.content[0].type === 'text' ? msg.content[0].text : '';
      aiSummary = parseLLMJsonOr<{ summary?: string; holiday_note?: string | null; [k: string]: unknown }>(raw, {}, 'reorder-forecast');
      // BUGFIX-FAB-3 — the qty/stock/day figures are all code-computed (forecastItems). Guard the prose summary
      // against them so the LLM can't drift a number; structured fields (urgent_items, actions) are untouched.
      const allowed: number[] = [];
      for (const i of forecastItems.slice(0, 15)) allowed.push(i.current_stock, i.suggested_order, i.adjusted_days_remaining, i.velocity_per_day);
      for (const h of upcomingHolidays) allowed.push(h.days_away);
      if (aiSummary && typeof aiSummary.summary === 'string') {
        aiSummary.summary = (await guardOutput(aiSummary.summary, allowed, { mode: 'strip', businessId: business_id, surface: 'reorder-forecast' })).text;
      }
    } catch { /* non-critical — continue without summary */ }
  }

  const forecast = {
    items: forecastItems,
    upcoming_holidays: upcomingHolidays.map(({ name, date, days_away }) => ({ name, date, days_away })),
    ai_summary: aiSummary,
    generated_at: new Date().toISOString(),
  };

  await supabaseAdmin.from('reorder_forecasts').upsert({
    business_id, date: today, forecast, generated_at: forecast.generated_at,
  }, { onConflict: 'business_id,date' });

  return NextResponse.json({ ...forecast, cached: false });
  } catch (err: unknown) {
    Sentry.captureException(err, { tags: { route: 'aria/reorder-forecast' } });
    return NextResponse.json({ data: [], status: 'error', message: 'temporarily_unavailable' }, { status: 200 });
  }
}

export const POST = withErrorCapture('aria/reorder-forecast', _POST)
