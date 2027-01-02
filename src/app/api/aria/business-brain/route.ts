import { NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { brainMissingWithoutModel } from '@/lib/aria/fix-round-4a-data';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { checkRateLimit } from '@/lib/rate-limit';
import { trackUsage } from '@/lib/track-usage';
import { collectBusinessData } from '@/lib/aria/business-data';
import { getWeatherContext } from '@/lib/aria/get-weather-context';
import {
  AriaBrainMode,
  analyseBusinessHealth,
  analyseCustomerWinback,
  analyseInventory,
  analyseProfitLeaks,
  analyseSales,
  analyseStaffing,
  analyseSupplierRisks,
  chatWithBusinessBrain,
  convertInsightToAction,
  explainRecommendation,
  generateDailyDecisions,
  generateReorderPlan,
} from '@/lib/aria/business-brain';
import { readHealth } from '@/lib/aria/health-read';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { ariaInvoke } from '@/lib/aria/invoke';
import { z } from 'zod';
import { validateOptionalBody, zFlag } from '@/lib/api/validate';
import { composeWeatherOpener } from '@/lib/aria/weather-opener';

// M21 — which business and which brain mode. The handler guards each field itself and keeps its
// own messages; `context` is whatever object the caller hands on to explain / chat.
const BusinessBrainBody = z.object({
  business_id: z.string().nullish(),
  mode: z.string().nullish(),
  refresh: zFlag.nullish(),
  force_refresh: zFlag.nullish(),
  context: z.unknown(),
}).passthrough();

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// 60 was less than a cold start (about 15 s) plus the 45 s below: the page got an error instead of the answer.
export const maxDuration = 120;

const MODES = new Set<AriaBrainMode>([
  'daily', 'health', 'sales', 'inventory', 'reorder', 'profit',
  'supplier', 'customer', 'staff', 'explain', 'chat',
]);

// Parallel saves — eliminates sequential for-loop bottleneck
async function saveRecommendations(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  businessId: string,
  mode: AriaBrainMode,
  output: Awaited<ReturnType<typeof generateDailyDecisions>>
) {
  if (output.recommendations.length === 0 || output.missing_data.length > 0) return [];

  const today = new Date().toISOString().slice(0, 10);
  const toProcess = output.recommendations.filter(
    r => r.suggested_action?.requires_owner_approval
  );
  if (!toProcess.length) return [];

  // Check all existence in parallel
  const checks = await Promise.all(
    toProcess.map(async recommendation => {
      const action = convertInsightToAction({ recommendation });
      const title = action.title.trim();
      if (!title) return null;

      const { data: existing } = await supabase
        .from('aria_actions')
        .select('id')
        .eq('business_id', businessId)
        .eq('title', title)
        .eq('source', `business_brain:${mode}`)
        .gte('created_at', `${today}T00:00:00.000Z`)
        .maybeSingle();

      return { title, existing, action, recommendation };
    })
  );

  // Insert new actions in parallel
  const toInsert = checks.filter(Boolean).filter(c => c && !c.existing);
  const insertResults = await Promise.all(
    toInsert.map(async c => {
      if (!c) return null;
      const { data, error } = await supabase
        .from('aria_actions')
        .insert({
          business_id: businessId,
          title: c.title,
          category: c.action.category,
          priority: c.action.priority,
          recommendation: c.action.recommendation,
          reason: c.action.reason,
          expected_impact: c.action.expected_impact,
          confidence: c.action.confidence,
          source: `business_brain:${mode}`,
          payload: c.action.payload,
        })
        .select('id')
        .single();
      if (error) console.error('[aria/business-brain] save action failed', error.message);
      return data ?? null;
    })
  );

  return [
    ...checks.filter(Boolean).filter(c => c?.existing).map(c => c!.existing),
    ...insertResults.filter(Boolean),
  ];
}

async function runMode(
  mode: AriaBrainMode,
  data: Awaited<ReturnType<typeof collectBusinessData>>,
  context?: object,
  bypassCache = false
) {
  if (mode === 'daily')    return generateDailyDecisions(data, bypassCache);
  if (mode === 'health')   return analyseBusinessHealth(data, bypassCache);
  if (mode === 'sales')    return analyseSales(data, bypassCache);
  if (mode === 'inventory') return analyseInventory(data, bypassCache);
  if (mode === 'reorder')  return generateReorderPlan(data, bypassCache);
  if (mode === 'profit')   return analyseProfitLeaks(data, bypassCache);
  if (mode === 'supplier') return analyseSupplierRisks(data, bypassCache);
  if (mode === 'customer') return analyseCustomerWinback(data, bypassCache);
  if (mode === 'staff')    return analyseStaffing(data, bypassCache);
  if (mode === 'explain')  return explainRecommendation(data, context);
  return chatWithBusinessBrain(data, context);
}

export const POST = withErrorCapture('aria/business-brain', async (req: Request) => {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rl = await checkRateLimit('ai', user.id);
  if (!rl.ok) return NextResponse.json({ error: 'Rate limit exceeded. Try again later.' }, { status: 429 });

  const parsed = await validateOptionalBody(req, BusinessBrainBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const businessId = typeof body.business_id === 'string' ? body.business_id : '';
  const mode = (typeof body.mode === 'string' ? body.mode : 'daily') as AriaBrainMode;
  // AI-COST-2 — explicit owner-initiated refresh bypasses the 60-min TTL cache (business-brain.ts).
  // Never blocks an owner-initiated ask, per the sprint's explicit requirement.
  // LIVE-REPAIR-2 — the Morning Command Centre's Force refresh button has always sent
  // `force_refresh`; this line read only `refresh`, so the button never bypassed the cache.
  // Both names are honoured. Still a real boolean `true` only — never a truthy string.
  const bypassCache = body.refresh === true || body.force_refresh === true;

  if (!businessId) return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  if (!MODES.has(mode)) return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });

  try {
    trackUsage({ business_id: businessId, event_type: 'daily_briefing', metadata: { mode } })

    const businessData = await collectBusinessData(businessId, { userId: user.id, supabase });
    if (!businessData.business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // FIX-ROUND-4A P7 (audit T8) — reorder/inventory with 0 products: nothing to plan, answer now
    // (same shape as the timeout branch) instead of a 15–30 s model call that can only say so.
    const missingNow = brainMissingWithoutModel(mode, businessData.raw_counts)
    if (missingNow) {
      return NextResponse.json({
        summary: '', business_health_score: null, data_status: businessData.data_status,
        observations: [], recommendations: [], questions_to_ask_owner: [],
        missing_data: missingNow, cached: false, raw_counts: businessData.raw_counts,
      })
    }

    // M77 — the same score as the menu and Ask Aria, worked out in code. Read beside the model, so it costs no wait.
    const healthP = readHealth(supabase, businessId).catch(() => null)

    // Fetch live weather for daily briefing mode
    const weatherCtx = mode === 'daily'
      ? await getWeatherContext(
          businessData.business.industry ?? 'retail',
          businessData.business.city ?? businessData.business.suburb ?? 'Melbourne'
        ).catch(() => null)
      : null

    // ── 45-second hard timeout for Claude call ────────────────────────
    let output: Awaited<ReturnType<typeof runMode>>;
    try {
      const timeoutSignal = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('claude_timeout')), 45_000)
      );
      const running = runMode(mode, businessData, body.context && typeof body.context === 'object' ? body.context : undefined, bypassCache);
      // If the page is answered first, let this finish: the report is saved, so "refresh in a moment" is true.
      waitUntil(running.catch((e: unknown) => console.error('[aria/business-brain] late run failed:', (e as Error)?.message)));
      output = await Promise.race([running, timeoutSignal]);
    } catch (err: unknown) {
      const isTimeout = err instanceof Error && err.message === 'claude_timeout';
      if (isTimeout) {
        const health = await healthP
        return NextResponse.json({
          summary: 'Your business briefing is loading — refresh in a moment.',
          business_health_score: health?.score ?? null,
          business_health: health ?? undefined,
          data_status: businessData.data_status,
          observations: [],
          recommendations: [],
          questions_to_ask_owner: [],
          missing_data: [],
          cached: false,
          error: 'timeout',
        });
      }
      throw err;
    }

    // ── Sprint Intel v2: route suggestions through judge via ariaInvoke ──
    // saveRecommendations() was removed — it wrote directly to aria_actions
    // bypassing the 3-pass judge. ariaInvoke handles persistence after validation.
    if (['daily', 'health', 'sales'].includes(mode)) {
      // Held open with waitUntil. Left loose, the function was paused once the answer had gone: "timed out after
      // 30000ms" rows whose real latency was up to 920 s, and the suggestion was lost.
      waitUntil(ariaInvoke('ops_narrative', businessId, { includeWeather: mode === 'daily' })
        .catch((e: unknown) => console.error('[aria/business-brain] ops_narrative failed:', (e as Error)?.message)))
    }
    const saved_actions: unknown[] = [];

    // Prepend live weather opener to daily briefing summary
    // MOBILE-CHECK-2 F4 — composeWeatherOpener says the reading once (the mild-day impact line
    // used to restate "Mild conditions today (19°C, cloudy)" right after this opener).
    let weatherPrefix = ''
    if (mode === 'daily' && weatherCtx) {
      weatherPrefix = composeWeatherOpener(weatherCtx)
    }

    const health = await healthP
    const result = {
      ...output,
      business_health_score: health?.score ?? null,
      business_health: health ?? undefined,
      summary: weatherPrefix ? weatherPrefix + (output.summary ?? '') : output.summary,
      weather: weatherCtx ?? undefined,
      saved_actions,
      raw_counts: businessData.raw_counts,
    };

    return NextResponse.json(result);
  } catch (error) {
    console.error('[aria/business-brain] route failed', error);
    return NextResponse.json({
      summary: 'Aria could not analyse the business data right now.',
      business_health_score: null,
      data_status: null,
      observations: [],
      recommendations: [],
      questions_to_ask_owner: [],
      missing_data: [],
      error: 'Unable to generate business intelligence.',
    }, { status: 500 });
  }
})
