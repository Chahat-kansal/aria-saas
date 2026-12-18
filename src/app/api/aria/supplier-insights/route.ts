import Anthropic from '@anthropic-ai/sdk';
import { ARIA_VOICE } from '@/lib/aria-voice-guide';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — the supplier rows the page already holds, sent for one insight each.
const SupplierInsightsBody = z.object({
  business_id: z.string().nullish(),
  suppliers: z.array(z.unknown()).nullish(),
}).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, SupplierInsightsBody);
  if ('error' in parsed) return parsed.error;
  const { business_id, suppliers } = parsed.data;
  if (!business_id || !suppliers?.length) return NextResponse.json({ insights: [] });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    const _bizCtx = await getBusinessContext(business_id)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const msg = 
await trackAICall({ route: 'aria/supplier-insights', model: 'claude-sonnet-4-6', businessId: business_id, purpose: 'supplier-insights' }, () => anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 800,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      system: [{ type: 'text' as const, text: systemPrompt, cache_control: { type: 'ephemeral' as const } }],
      messages: [{
        role: 'user',
        content: `Analyse these supplier performance metrics and provide one actionable insight per supplier.
Return JSON: [{"supplier":"name","insight":"one actionable sentence","rating":"good|fair|poor"}]

Suppliers: ${JSON.stringify(suppliers.slice(0, 10))}`,
      }],
    }));

    const raw = msg.content[0].type === 'text' ? msg.content[0].text : '';
    const { parseLLMJsonOr } = await import('@/lib/ai-json');
    const insights = parseLLMJsonOr<unknown[]>(raw, [], 'aria/supplier-insights');
    return NextResponse.json({ insights });
  } catch { return NextResponse.json({ insights: [] }); }
}

export const POST = withErrorCapture('aria/supplier-insights', _POST)
