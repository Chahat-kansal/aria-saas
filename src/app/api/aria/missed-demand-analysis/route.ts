export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import * as Sentry from '@sentry/nextjs';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { parseLLMJsonOr } from '@/lib/ai-json';
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { ARIA_VOICE } from '@/lib/aria-voice-guide';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { guardOutput } from '@/lib/aria/ground-guard'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — which missed-demand item to analyse, for which business. The handler keeps its own messages.
const MissedDemandAnalysisBody = z.object({
  business_id: z.string().nullish(),
  missed_demand_id: z.string().nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bodyParsed = await validateOptionalBody(req, MissedDemandAnalysisBody);
  if ('error' in bodyParsed) return bodyParsed.error;
  const { business_id, missed_demand_id } = bodyParsed.data;
  if (!business_id || !missed_demand_id) {
    return NextResponse.json({ error: 'business_id and missed_demand_id required' }, { status: 400 });
  }

  try {
  const { data: biz } = await supabase
    .from('businesses')
    .select('id, name, industry, city')
    .eq('id', business_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: item } = await supabaseAdmin
    .from('missed_demand')
    .select('*')
    .eq('id', missed_demand_id)
    .eq('business_id', business_id)
    .maybeSingle();
  if (!item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });

  // Look up global product for context
  const { data: globalProduct } = item.product_barcode
    ? await supabaseAdmin.from('global_products').select('name, brand, category, suggested_price_cents').eq('barcode', item.product_barcode as string).maybeSingle()
    : { data: null };

  const bizData = biz as { id: string; name: string; industry: string | null; city: string | null };
  const context = {
    business_name: bizData.name,
    industry: bizData.industry,
    city: bizData.city,
    product_name: item.product_name,
    product_category: item.product_category ?? globalProduct?.category,
    times_requested: item.times_requested,
    estimated_quantity_wanted: item.estimated_quantity_wanted,
    approximate_price_point_cents: item.approximate_price_point_cents,
    suggested_price_cents: globalProduct?.suggested_price_cents,
    customer_note: item.customer_note,
    first_requested: item.first_requested_at,
    last_requested: item.last_requested_at,
  };

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({
      analysis: `Customers asked for ${item.product_name} ${item.times_requested} time(s). Consider adding to your catalogue.`,
      confidence: 'low',
      estimated_monthly_revenue_cents: null,
    });
  }

  const _bizCtx = await getBusinessContext(business_id)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const msg = 
await trackAICall({ route: 'aria/missed-demand-analysis', model: 'claude-sonnet-4-6', businessId: business_id, purpose: 'missed-demand-analysis' }, () => anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 300,
      temperature: 0.4,
    system: [{ type: 'text' as const, text: systemPrompt, cache_control: { type: 'ephemeral' as const } }],
    messages: [{
      role: 'user',
      content: `Analyse this missed demand item for an Australian ${bizData.industry ?? 'retail'} business:
${JSON.stringify(context)}

Return JSON:
{
  "analysis": "2-3 sentences: is this worth stocking? Expected demand, margin opportunity, risk. Cite specific numbers.",
  "confidence": "high|medium|low",
  "estimated_monthly_revenue_cents": number or null,
  "recommendation": "stock|monitor|reject",
  "reasoning": "one sentence"
}`,
    }],
  }));

  const raw = msg.content[0].type === 'text' ? msg.content[0].text : '';
  const parsed = parseLLMJsonOr<{ analysis?: string; confidence?: string; estimated_monthly_revenue_cents?: number | null; recommendation?: string; reasoning?: string }>(
    raw,
    { analysis: `Product requested ${item.times_requested} times — consider adding to catalogue.`, confidence: 'low', estimated_monthly_revenue_cents: null },
    'missed-demand-analysis'
  );

  // BUGFIX-FAB-3 — guard the prose `analysis` against the REAL request/price figures (the structured
  // estimated_monthly_revenue_cents is an explicit estimate field and left as-is).
  if (typeof parsed.analysis === 'string') {
    const allowed: number[] = [Number(item.times_requested) || 0, Number(item.estimated_quantity_wanted) || 0];
    if (item.approximate_price_point_cents != null) allowed.push(Math.round(Number(item.approximate_price_point_cents)) / 100);
    if (globalProduct?.suggested_price_cents != null) allowed.push(Math.round(Number(globalProduct.suggested_price_cents)) / 100);
    parsed.analysis = (await guardOutput(parsed.analysis, allowed, { mode: 'strip', businessId: business_id, surface: 'missed-demand-analysis' })).text;
  }

  // Update missed_demand record with Aria's analysis
  await supabase
    .from('missed_demand')
    .update({
      aria_analysis: parsed.analysis,
      aria_confidence: parsed.confidence,
      estimated_monthly_revenue_cents: parsed.estimated_monthly_revenue_cents,
      status: 'analysed',
      updated_at: new Date().toISOString(),
    })
    .eq('id', missed_demand_id);

  await writeAriaOutcome(business_id, 'missed-demand', `${parsed.recommendation}: ${(parsed.reasoning ?? '').slice(0, 100)}`).catch(() => null);
  return NextResponse.json(parsed);
  } catch (err: unknown) {
    Sentry.captureException(err, { tags: { route: 'aria/missed-demand-analysis' } });
    return NextResponse.json({ data: null, status: 'error', message: 'Something went wrong.' }, { status: 500 });
  }
}

export const POST = withErrorCapture('aria/missed-demand-analysis', _POST)
