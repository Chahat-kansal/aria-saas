export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { ARIA_VOICE } from '@/lib/aria-voice-guide';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — a warehouse question: the business, which kind of analysis, and the data to analyse.
// `data` is only ever serialised into the prompt, so it stays untyped. The handler keeps its
// own 'business_id required', and an unknown `context` still falls back to the general prompt.
const WarehouseIntelligenceBody = z.object({
  business_id: z.string().nullish(),
  context: z.string().nullish(),
  data: z.unknown(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const WAREHOUSE_SYSTEM = `${ARIA_VOICE}

You are the world's smartest warehouse operations advisor for Australian small-to-medium business.

You think like:
- A supply chain consultant with 20 years in Australian FMCG and wholesale
- A warehouse operations manager who has run 3PL operations across VIC, NSW, and QLD
- A CFO who understands the true cost of capital tied up in inventory
- A data scientist who spots patterns in picking, receiving, returns, and expiry

Your recommendations are always:
- Specific to this business's actual data
- Quantified in A$ impact where possible
- Actionable today (not vague suggestions)
- Grounded in Australian business context (GST, super, Fair Work, FMCG norms)

FEFO/FIFO context: For food, beverage, dairy, and pharma, FEFO is mandatory.
For general goods, FIFO is best practice. Always flag when expiry risk is present.`;

type WarehouseContext =
  | 'receiving'
  | 'picking'
  | 'returns'
  | 'landed_cost'
  | 'quarantine'
  | 'general';

interface RequestBody {
  business_id: string;
  context: WarehouseContext;
  data?: Record<string, unknown>;
}

const CONTEXT_PROMPTS: Record<WarehouseContext, string> = {
  receiving: `Analyse this goods receipt. Check for:
1. Over-receipt vs historical averages
2. Supplier short-ship patterns
3. Items below reorder point despite this receipt
4. Quality or condition issues
Return 2–3 specific, quantified observations. Be concise.`,

  picking: `Analyse this pick list. Check for:
1. FEFO compliance (flag any near-expiry lot picks)
2. Wave grouping opportunity (shared items across orders)
3. Bin location sequence optimisation
Return pick path recommendation and any efficiency tips.`,

  returns: `Analyse this return/RMA. Check for:
1. Customer or supplier return frequency patterns
2. Quality failure patterns by supplier
3. Recommended action (restock/dispose/return to supplier)
Return a specific recommendation with A$ credit impact.`,

  landed_cost: `Analyse these landed costs. Check for:
1. Freight as % of invoice value vs historical average
2. Margin erosion from high landed costs
3. Whether current prices cover the true landed cost
Return a specific cost-impact observation.`,

  quarantine: `Analyse this quarantine item. Check for:
1. Supplier quality failure patterns
2. Total value at risk
3. Recommended resolution with A$ impact
Return a specific quality management recommendation.`,

  general: `Provide a general warehouse intelligence observation based on the data provided. Be specific, quantified, and actionable.`,
};

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, WarehouseIntelligenceBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, context, data } = body;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id, name, industry, city').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ insight: 'AI analysis unavailable — add ANTHROPIC_API_KEY to enable warehouse intelligence.', context });
  }

  const contextPrompt = CONTEXT_PROMPTS[context as WarehouseContext] ?? CONTEXT_PROMPTS.general;
  const businessCtx = `Business: ${(biz as any).name} (${(biz as any).industry ?? 'warehouse'}, ${(biz as any).city ?? 'Australia'})`;

  try {
    const _bizCtx = await getBusinessContext(business_id)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const msg = 
await trackAICall({ route: 'aria/warehouse-intelligence', model: 'claude-sonnet-4-6', businessId: business_id, purpose: 'warehouse-intelligence' }, () => anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 400,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      system: WAREHOUSE_SYSTEM,
      messages: [{
        role: 'user',
        content: `${businessCtx}\n\n${contextPrompt}\n\nData: ${JSON.stringify(data ?? {})}`,
      }],
    }));

    const insight = msg.content[0].type === 'text' ? msg.content[0].text.trim() : '';
    return NextResponse.json({ insight, context });
  } catch {
    return NextResponse.json({ insight: 'Analysis temporarily unavailable.', context });
  }
}

export const POST = withErrorCapture('aria/warehouse-intelligence', _POST)
