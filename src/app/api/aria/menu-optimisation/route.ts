export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

import { withCost } from '@/lib/inventory/recipe-cost';
import { pricesFor } from '@/lib/inventory/recipe-cost-store';
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { waitUntil } from '@vercel/functions';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { validateOptionalBody } from '@/lib/api/validate';

// M21 — this route takes no fields. The two below are listed as `unknown` only so the handler can
// keep refusing them, whatever their type, with its own message.
const MenuOptimisationBody = z.object({
  business_id: z.unknown(),
  businessId: z.unknown(),
}).passthrough();

// MS13 PHASE 2 — TENANT RESOLVED SERVER-SIDE (pre-authorised fix). body.business_id rejected.
async function _POST(req: Request, _ctx: unknown, { supabase, businessId }: BusinessContext) {
  const parsed = await validateOptionalBody(req, MenuOptimisationBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  if (body.business_id !== undefined || body.businessId !== undefined) {
    return NextResponse.json({ error: 'business_id is resolved server-side — do not send it' }, { status: 400 });
  }
  const business_id = businessId;

  const { data: recipes } = await supabase
    .from('recipes')
    .select('id,name,serves,yield_qty,yield_unit,total_cost,cost_cents,menu_price,sell_price_cents,product_id,linked_product_id,recipe_ingredients(ingredient_name,quantity,cost_per_unit,cost_cents,wastage_pct)')
    .eq('business_id', business_id).eq('is_active', true).is('deleted_at', null);

  // RECIPE-COST — a recipe with an unknown cost was sorted as a 0% margin, or by an old saved one. It is left out, and named.
  const priceOf = await pricesFor(business_id, recipes ?? []);
  const costed = (recipes ?? []).map(r => withCost(r, priceOf(r)));
  const list = costed.filter(r => r.margin !== null), uncosted = costed.filter(r => r.margin === null).map(r => r.name as string);

  // Pull sales velocity per product over last 28 days
  const since = new Date(Date.now() - 28 * 86400000).toISOString();
  // MS13 phase 2 — this query had NO business filter at all: RLS was its only tenant barrier.
  // Belt and braces: the joined-sale tenant filter is now explicit.
  const { data: sales } = await allRows(supabase
    .from('pos_sale_items')
    .select('product_id, quantity, pos_sales!inner(business_id, created_at)')
    .eq('pos_sales.business_id', business_id).eq('pos_sales.status', 'completed')
    .gte('pos_sales.created_at', since).order('id'));

  const velocity: Record<string, number> = {};
  for (const row of (sales ?? []) as { product_id: string; quantity: number }[]) {
    if (!row.product_id) continue;
    velocity[row.product_id] = (velocity[row.product_id] ?? 0) + Number(row.quantity ?? 0);
  }

  const analysis = list.map(r => {
    const sold = r.linked_product_id ? velocity[r.linked_product_id] ?? 0 : 0;
    const weekly = sold / 4;
    const margin = r.margin as number;
    let quadrant: 'star' | 'gem' | 'workhorse' | 'review';
    if (margin >= 60 && weekly >= 20) quadrant = 'star';
    else if (margin >= 60 && weekly < 20) quadrant = 'gem';
    else if (margin < 60 && weekly >= 20) quadrant = 'workhorse';
    else quadrant = 'review';
    return { id: r.id, name: r.name, margin, weekly_sales: weekly, menu_price: r.menu_price, cost_per_serve: r.cost_per_serve, quadrant };
  });

  let insight = '';
  let inputTokens = 0, outputTokens = 0, aiSuccess = false;

  if (analysis.length > 0) {
    try {
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
      const res = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 500,
        temperature: 0.3,
        system: 'You are a cafe menu optimisation analyst. Give 3 specific, actionable recommendations in plain language. No preamble.',
        messages: [{ role: 'user', content: `Recipes with margin% and weekly sales:\n${JSON.stringify(analysis.slice(0, 20))}\n\nGive 3 short actionable recommendations to improve menu profitability.` }],
      });
      insight = res.content.filter((b: { type: string; text?: string }) => b.type === 'text').map((b: { type: string; text?: string }) => b.text ?? '').join('');
      inputTokens = res.usage.input_tokens;
      outputTokens = res.usage.output_tokens;
      aiSuccess = true;
    } catch (e) { console.error('[menu-optimisation] AI failed:', (e as Error).message); }
  }

  waitUntil((async () => {
    try {
      await supabaseAdmin.from('aria_ai_calls').insert({
        business_id, agent_key: 'menu_optimisation', provider: 'anthropic',
        model_id: 'claude-haiku-4-5-20251001', role: 'analysis',
        input_tokens: inputTokens, output_tokens: outputTokens, success: aiSuccess,
      });
    } catch (e) { console.error('[non-fatal]', e) }
  })());

  return NextResponse.json({ analysis, insight, uncosted });
}

export const POST = withBusinessContext('aria/menu-optimisation', _POST);
