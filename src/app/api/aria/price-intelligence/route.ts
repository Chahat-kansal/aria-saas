import { allRowsFor } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { finishInsight } from '@/lib/aria/insight-text'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { userCanUseBusiness } from '@/lib/auth/get-bid'

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { business_id, cart_items } = await req.json();
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'Business not found' }, { status: 404 });
  // FIX-AUTHZ-SWEEP-1 (20 Dec 2026) — a caller-supplied business_id must be one this user can use.
  // It reached getBusinessContext() below, which reads on the ADMIN client and puts that business's
  // figures into the model prompt whose answer comes back to the caller. Same 404 as "not found".
  if (business_id && !(await userCanUseBusiness(user.id, String(business_id)))) {
    return NextResponse.json({ error: 'Business not found' }, { status: 404 });
  }
  const resolvedBid = (business_id as string | undefined) ?? bid;

  // MS10 phase 2 — one batch resolution for every product in the cart; the map is consulted per
  // line. resolveCostBatch is 3 queries per business, not N+1.
  const costMap = await resolveCostBatch(supabase, resolvedBid, null);
  const alerts: string[] = [];
  const suggestions: string[] = [];
  const promotions_applied: string[] = [];
  let loyalty_points_earned = 0;

  if (!Array.isArray(cart_items) || cart_items.length === 0) {
    return NextResponse.json({ alerts, suggestions, promotions_applied, loyalty_points_earned });
  }

  const productIds = cart_items.map((i: any) => i.product?.id ?? i.product_id).filter(Boolean);

  // Load products, active promotions, and settings in parallel
  const [productsRes, settingsRes] = await Promise.all([
    allRowsFor(productIds, some => supabase.from('pos_products').select('id, name, price, stock_quantity, track_stock, track_inventory').in('id', some).eq('business_id', resolvedBid).order('id')),
    supabase.from('pos_settings').select('loyalty_points_per_dollar').eq('business_id', resolvedBid).maybeSingle(),
  ]);
  let promosData: any[] = [];
  try {
    const { data } = await supabase.from('pos_promotions').select('*').eq('business_id', resolvedBid).eq('active', true);
    promosData = data ?? [];
  } catch { /* table may not exist */ }

  const productMap: Record<string, any> = {};
  for (const p of productsRes.data ?? []) productMap[p.id] = p;
  const promotions = promosData;
  const pointsPerDollar = (settingsRes.data as any)?.loyalty_points_per_dollar ?? 1;

  let cartTotal = 0;

  for (const item of cart_items) {
    const pid = item.product?.id ?? item.product_id;
    const p = productMap[pid];
    if (!p) continue;

    const qty = item.qty ?? item.quantity ?? 1;
    const unitPrice = item.unitPrice ?? item.unit_price ?? p.price;
    const lineTotal = unitPrice * qty;
    cartTotal += lineTotal;

    // Below-cost check
    // MS10 phase 2 — resolved cost, not the raw column. The old check read the fabricated
    // price*0.4 figure, so "margin below 10%" could mathematically never fire (it was always 60%).
    const rc = costMap.get(p.id as string)
    const resolvedUnitCost = rc?.cost ?? null
    if (resolvedUnitCost != null && resolvedUnitCost > 0) {
      const marginPct = ((unitPrice - resolvedUnitCost) / unitPrice) * 100;
      if (unitPrice < resolvedUnitCost) {
        alerts.push(`⚠ ${p.name} is priced below cost — selling at a loss.`);
      } else if (marginPct < 10) {
        alerts.push(`${p.name} margin is only ${marginPct.toFixed(0)}%.`);
      }
    }

    // Low stock after sale
    if (isStockTracked(p) && p.stock_quantity != null) {
      const remaining = p.stock_quantity - qty;
      if (remaining < 0) {
        alerts.push(`⚠ Insufficient stock for ${p.name} (${p.stock_quantity} available, ${qty} in cart).`);
      } else if (remaining <= 3) {
        alerts.push(`Only ${remaining} of ${p.name} left after this sale.`);
      }
    }
  }

  // Loyalty points calculation
  loyalty_points_earned = Math.floor(cartTotal * pointsPerDollar);

  // Promotion matching
  for (const promo of promotions) {
    // Simple percentage discount that applies to any item
    if (promo.promotion_type === 'percentage_discount' && promo.discount_percent > 0) {
      // Only surface active promos as suggestions — don't auto-apply
      suggestions.push(`Active offer: ${promo.discount_percent}% off — "${promo.name || 'Promotion'}"`);
    }
  }

  // Bundle suggestion from promotions
  for (const promo of promotions) {
    if (promo.promotion_type === 'bogo' || promo.promotion_type === 'bundle') {
      suggestions.push(`Bundle offer available: ${promo.name ?? 'See promotions'}`);
    }
  }

  // AI high-margin alternative suggestion (only if API key present, non-blocking)
  let aiSuggestion: string | null = null;
  if (process.env.ANTHROPIC_API_KEY && suggestions.length === 0 && alerts.length === 0) {
    try {
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const itemNames = cart_items.map((i: any) => i.product?.name ?? i.product_name ?? 'item').join(', ');
      // FIX-SECURITY-LEFTOVERS-1 — the RESOLVED id (ownership-checked above), never the raw body value,
      // which is undefined whenever the client omits business_id.
      const _bizCtx = await getBusinessContext(resolvedBid)
  const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
  const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
  const resp = 
await trackAICall({ route: 'aria/price-intelligence', model: 'claude-sonnet-4-6', businessId: resolvedBid, purpose: 'price-intelligence' }, () => anthropic.messages.create({
        model: 'claude-sonnet-4-6',
        // FIX-ROUND-6 P3 — 60 cut the tip mid-sentence (web search answers run long); 200 fits one full
        // sentence, and finishInsight below ships complete sentences only, or nothing.
        max_tokens: 200,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
        messages: [{ role: 'user', content: `Cart: ${itemNames}. Total: A$${cartTotal.toFixed(2)}. One 1-sentence upsell tip for staff. Be specific, short, Australian.` }],
      }));
      // Text read by block type: with web_search on, content[0] is usually the tool call, not text.
      const raw = resp.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('');
      const txt = finishInsight(raw);
      if (txt) aiSuggestion = txt;
    } catch { /* silent */ }
  }
  if (aiSuggestion) suggestions.push(aiSuggestion);

  return NextResponse.json({ alerts, suggestions, promotions_applied, loyalty_points_earned });
}

export const POST = withErrorCapture('aria/price-intelligence', _POST)
