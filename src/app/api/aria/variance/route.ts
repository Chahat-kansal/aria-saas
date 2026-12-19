import * as Sentry from '@sentry/nextjs';
import Anthropic from '@anthropic-ai/sdk';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { calculateVariance } from '@/lib/business-data';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { guardOutput } from '@/lib/aria/ground-guard'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — which business to run the variance check for. The handler keeps its own
// 'business_id required'.
const VarianceBody = z.object({
  business_id: z.string().nullish(),
}).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, VarianceBody);
  if ('error' in parsed) return parsed.error;
  const { business_id } = parsed.data;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  try {
  const { data: business } = await supabase.from('businesses')
    .select('id, name, data_source').eq('id', business_id).eq('user_id', user.id).single();
  if (!business) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const dataSource = (business.data_source ?? 'aria_pos') as 'square' | 'aria_pos';
  const variances = await calculateVariance(business_id, dataSource);

  if (variances.length === 0) {
    return NextResponse.json({ items: [], total_loss_cents: 0, ai_insights: [{ type: 'info', message: 'No variance found to report. This is not a confirmation that stock is accurate — Aria needs a stock count to compare sales and deliveries against.' }] });
  }

  const totalLoss = variances.filter(v => v.variance < 0).reduce((s, v) => s + v.variance_value_cents, 0);

  // Claude insights for significant variances
  const significant = variances.filter(v => Math.abs(v.variance) >= 2 || v.variance_value_cents > 5000).slice(0, 8);
  let aiInsights: { item_id: string; insight: string }[] = [];

  if (significant.length > 0) {
    try {
      const _bizCtx = await getBusinessContext(business_id)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const msg =
await trackAICall({ route: 'aria/variance', model: 'claude-sonnet-4-6', businessId: business_id, purpose: 'variance-insights' }, () => anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 800,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      temperature: 0.4,
        system: [{ type: 'text' as const, text: systemPrompt, cache_control: { type: 'ephemeral' as const } }],
        messages: [{
          role: 'user',
          content: `Generate brief AI insights for these stock variance items for ${business.name}. Return JSON array:
[{"item_id":"id","insight":"1-2 sentences explaining variance and recommended action"}]

Items: ${JSON.stringify(significant.map(v => ({
  item_id: v.item_id, name: v.item_name,
  variance: v.variance, value: (v.variance_value_cents / 100).toFixed(2),
})))}`,
        }],
      }));
      const raw = msg.content[0].type === 'text' ? msg.content[0].text : '';
      const { parseLLMJsonOr } = await import('@/lib/ai-json');
      aiInsights = parseLLMJsonOr<typeof aiInsights>(raw, aiInsights, 'aria/variance');
      // BUGFIX-FAB-3 — guard each prose insight against the REAL variance qty + $ value (code-computed).
      const allowed: number[] = [];
      for (const v of significant) allowed.push(v.variance, Math.round(v.variance_value_cents) / 100);
      aiInsights = await Promise.all(aiInsights.map(async ins => ({ ...ins, insight: typeof ins.insight === 'string' ? (await guardOutput(ins.insight, allowed, { mode: 'strip', businessId: business_id, surface: 'variance' })).text : ins.insight })));
    } catch { /* non-critical */ }
  }

  await writeAriaOutcome(business_id, 'variance-analysis', `${variances.length} variance items analysed`).catch(() => null);
  return NextResponse.json({ items: variances, total_loss_cents: totalLoss, ai_insights: aiInsights });
  } catch (err: unknown) {
    Sentry.captureException(err, { tags: { route: 'aria/variance' } });
    return NextResponse.json({ data: null, status: 'error', message: 'Something went wrong.' }, { status: 500 });
  }
}

export const POST = withErrorCapture('aria/variance', _POST)
