import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase';
import { getBusinessItems, getBusinessSales, type Item } from '@/lib/business-data';
import { buildWebsiteAssistantContext, buildProductContext } from '@/lib/aria/website-assistant-data';
import { loadWidgetOpeningHours } from '@/lib/trading-hours-widget';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { gateFor } from '@/lib/widget/origin'
import { browserVisitorId, capMessages, modelHistory } from '@/lib/inbox/pure'
import type { InboxMessage } from '@/lib/inbox/types'
import {
  type PublicCatalogueItem, policyFromConfig, PUBLIC_CHAT_FIGURES_NOTE,
  isDietarySafetyQuestion, renderDietaryAnswer, guardPublicReply, scrubModelReply,
} from '@/lib/aria/public-chat-guard'
import { proveStock } from '@/lib/public/answers-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-widget-key',
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

function err(msg: string, status = 500) {
  return NextResponse.json({ error: msg }, { status, headers: CORS });
}

// ── Intent classification ────────────────────────────────────────
function classifyIntent(message: string): string {
  const m = message.toLowerCase();
  if (/\b(menu|what.*(eat|drink|food|coffee|serve)|do you do|what.*(have|offer|sell))\b/.test(m)) return 'MENU_QUERY';
  if (/\b(have|got|stock|available|in stock|carry|sell|do you)\b/.test(m)) return 'STOCK_QUERY';
  if (/\b(what|show|list|range|selection|types?|kinds?|varieties|products?|items?)\b/.test(m)) return 'PRODUCT_SEARCH';
  if (/\b(price|cost|how much|charge|expensive|cheap|afford|dollar|\$)\b/.test(m)) return 'PRICE_QUERY';
  if (/\b(recommend|suggest|popular|best|favourite|good|like|enjoy|try|love|what.*should)\b/.test(m)) return 'RECOMMENDATION';
  if (/\b(open|close|hours|time|when|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday|weekend|holiday)\b/.test(m)) return 'HOURS_INFO';
  if (/\b(order|deliver|delivery|pickup|collect|online|click|ship|post)\b/.test(m)) return 'ORDER_HELP';
  return 'GENERAL';
}

function findMatchingItems(query: string, items: Item[]): Item[] {
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  return items.filter(item => {
    const name = item.name.toLowerCase();
    return words.some(w => name.includes(w));
  }).slice(0, 10);
}

function buildTopSellingContext(sales: Awaited<ReturnType<typeof getBusinessSales>>, items: Item[]): string {
  const counts: Record<string, number> = {};
  for (const sale of sales) {
    for (const li of sale.lineItems) {
      counts[li.itemId] = (counts[li.itemId] ?? 0) + li.quantity;
    }
  }
  const top = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => {
      const item = items.find(i => i.id === id || i.externalId === id);
      return item ? item.name : null; // MB13 — how many sold is the shop's own business, not the public's
    })
    .filter(Boolean);
  return top.length > 0 ? `Top sellers this week: ${top.join(', ')}` : '';
}

// FIX-SAFETY-1 — this text goes into a MODEL PROMPT on a public surface: names only, no price and no
// stock figure (RULE 6). Exact values reach the visitor via public-chat-guard.ts renderFacts.
function buildIntentContext(intent: string, message: string, items: Item[], hours: Record<string, string>): string {
  switch (intent) {
    case 'STOCK_QUERY': {
      const matches = findMatchingItems(message, items);
      if (matches.length === 0) return 'No items matching that query found in our catalogue.';
      return 'Matching items (live stock and price are shown below your reply):\n' + matches.map(i =>
        `• ${i.name}`
      ).join('\n');
    }
    case 'PRICE_QUERY': {
      const matches = findMatchingItems(message, items);
      return matches.length > 0
        ? 'Matching items (exact prices are shown below your reply):\n' + matches.map(i =>
            `• ${i.name}`
          ).join('\n')
        : 'Specific item not found. General pricing available in store.';
    }
    case 'PRODUCT_SEARCH': {
      const cats: Record<string, Item[]> = {};
      items.forEach(i => {
        const cat = i.category ?? 'General';
        if (!cats[cat]) cats[cat] = [];
        cats[cat].push(i);
      });
      return `Our product range:\n` +
        Object.entries(cats).slice(0, 6).map(([cat, its]) =>
          `${cat}: ${its.length} items — e.g. ${its.slice(0, 3).map(i => i.name).join(', ')}`
        ).join('\n');
    }
    case 'RECOMMENDATION': {
      const topItems = items
        .filter(i => i.isTracked === false || i.currentStock > 0)
        .sort((a, b) => b.currentStock - a.currentStock)
        .slice(0, 5);
      return topItems.length > 0
        ? 'Popular items:\n' + topItems.map(i =>
            `• ${i.name}`
          ).join('\n')
        : 'Ask our staff for personalised recommendations.';
    }
    case 'HOURS_INFO': {
      if (Object.keys(hours).length === 0) return 'Opening hours information is in the business details below.';
      return 'Opening hours:\n' + Object.entries(hours).map(([d, h]) => `${d}: ${h}`).join('\n');
    }
    default:
      return '';
  }
}

async function _POST(req: Request) {
  if (!supabaseAdmin) {
    console.error('[widget/chat] supabaseAdmin null — SUPABASE_SERVICE_ROLE_KEY not set');
    return err('Service not configured.', 503);
  }
  if (!process.env.ANTHROPIC_API_KEY) return err('AI not configured', 503);

  try {
    const apiKey = req.headers.get('x-widget-key');
    if (!apiKey) return err('Missing widget key', 401);

    // Domain whitelist check
    const origin = req.headers.get('origin') ?? '';

    const { data: config, error: cfgErr } = await supabaseAdmin
      .from('widget_configs')
      .select('*')
      .eq('api_key', apiKey)
      .single();

    if (cfgErr || !config?.enabled) return err('Widget not found or disabled', 403);

    // EXTERNAL-1 — exact site or its sub-sites. "contains" let mysite.com.evil.io through.
    if (origin && !(await gateFor(config, origin, 'POST, OPTIONS')).ok) return err('Domain not allowed', 403);

    const businessId: string = config.business_id;

    const { data: business } = await supabaseAdmin
      .from('businesses')
      .select('name, industry, address, city, phone, email, data_source')
      .eq('id', businessId)
      .single();
    if (!business) return err('Business not found', 404);

    const { message, visitor_id: sentVisitorId } = await req.json();
    const visitor_id = browserVisitorId(sentVisitorId); // MB13 — never a phone, text or email thread's key
    if (!message?.trim()) return err('Message required', 400);

    // Rate limits (Upstash sliding window — shared across all instances, fail-closed in prod)
    const sessionKey = visitor_id ? String(visitor_id) : apiKey
    const [sessionRl, bizRl] = await Promise.all([
      limit('widget:session:' + sessionKey, { requests: 10, window: '1 m', whenDown: 'refuse' }),
      limit('widget:business:' + businessId, { requests: 100, window: '1 d', whenDown: 'refuse' }),
    ])
    if (!sessionRl.ok || !bizRl.ok) {
      const retryAfter = String(Math.max(sessionRl.retryAfter, bizRl.retryAfter))
      return NextResponse.json(
        { error: 'Rate limit exceeded — please slow down.' },
        { status: 429, headers: { ...CORS, 'Retry-After': retryAfter } },
      )
    }

    // Load existing conversation from DB (server-side persistence)
    let serverHistory: { role: string; content: string }[] = [];
    if (visitor_id) {
      const { data: conv, error: convReadErr } = await supabaseAdmin
        .from('widget_conversations')
        .select('messages')
        .eq('business_id', businessId)
        .eq('visitor_id', visitor_id)
        .limit(1)
        .maybeSingle();
      if (convReadErr) console.error('[widget/chat] conversation read failed:', convReadErr.message);
      // MB13 — the whole thread is kept when it is saved back; only the last ten turns go to the model.
      if (conv?.messages && Array.isArray(conv.messages)) serverHistory = conv.messages as any[];
    }

    // ── Intent-based data fetch ──────────────────────────────────
    const dataSource = (business.data_source ?? 'aria_pos') as 'square' | 'aria_pos';
    const intent = classifyIntent(message);

    // Build enriched context (includes recipes/menu for cafes/restaurants)
    // FIX-ROUND-7 P4 (V6) — hours come from Settings → Trading hours (business_hours); the widget's own
    // stored text only when the owner has never set trading hours. Both readers below get the same value.
    const openingHours = await loadWidgetOpeningHours(businessId, config.opening_hours);
    const assistantCtx = await buildWebsiteAssistantContext(businessId, { ...config, opening_hours: openingHours });
    const enrichedIntentContext = buildProductContext(intent, message, assistantCtx);

    // Fall back to legacy item-based context if enriched context is empty
    let items: Item[] = [];
    let salesContext = '';
    let intentContext = enrichedIntentContext;

    if (!enrichedIntentContext && ['STOCK_QUERY', 'PRICE_QUERY', 'PRODUCT_SEARCH', 'RECOMMENDATION'].includes(intent)) {
      items = await getBusinessItems(businessId, dataSource);
    }

    if (intent === 'RECOMMENDATION' && !enrichedIntentContext) {
      try {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const sales = await getBusinessSales(businessId, sevenDaysAgo, dataSource);
        salesContext = buildTopSellingContext(sales, items);
      } catch { /* non-critical */ }
    }

    if (!intentContext) {
      const hours = openingHours;
      intentContext = buildIntentContext(intent, message, items, hours);
    }

    // ── FIX-SAFETY-1 — the structured catalogue the visitor's facts are rendered from ─────
    // Prices/stock/allergens reach the visitor only from here, written by code (RULE 6).
    const catalogue: PublicCatalogueItem[] = [
      ...assistantCtx.recipes.map((r): PublicCatalogueItem => ({
        name: r.name, kind: 'menu', priceCents: r.sell_price_cents ?? null, stock: null, allergens: r.allergens ?? null,
      })),
      ...assistantCtx.products.map((p): PublicCatalogueItem => ({
        id: p.id, name: p.name, kind: 'product', priceCents: p.price_cents ?? null,
        soldOut: p.sold_out === true,
        stock: p.track_stock === false ? null : (p.current_stock ?? null),
        allergens: p.allergens ?? null, isGlutenFree: p.is_gluten_free ?? null, isVegan: p.is_vegan ?? null, isVegetarian: p.is_vegetarian ?? null,
      })),
    ];
    if (catalogue.length === 0) {
      // Legacy item source (e.g. a Square-sourced business with no pos_products rows).
      for (const i of items) catalogue.push({ name: i.name, kind: 'product', priceCents: i.priceCents > 0 ? i.priceCents : null, stock: i.isTracked === false ? null : i.currentStock });
    }
    const policy = policyFromConfig(config);
    const ownerText = [
      config.services, config.escalation_message, config.guardrails, config.delivery_policy, config.returns_policy, config.custom_rules,
      ...(Array.isArray(config.faqs) ? (config.faqs as Array<{ q?: string; a?: string }>).map(f => (f?.q ?? '') + ' ' + (f?.a ?? '')) : []),
    ].filter(Boolean).join('\n');

    // Allergen / dietary-safety questions never reach the model.
    if (isDietarySafetyQuestion(message)) {
      const dietaryReply = renderDietaryAnswer({
        message,
        catalogue,
        faqs: Array.isArray(config.faqs) ? (config.faqs as Array<{ q?: string; a?: string }>) : [],
        contactPhone: (config.escalation_phone as string | null) || business.phone || null,
      });
      if (visitor_id) {
        const { error: convErr } = await supabaseAdmin.from('widget_conversations').upsert({
          business_id: businessId, visitor_id,
          messages: [
            ...capMessages(serverHistory as unknown as InboxMessage[]),
            { role: 'user', content: message, intent: 'DIETARY_SAFETY', timestamp: new Date().toISOString() },
            { role: 'assistant', content: dietaryReply, timestamp: new Date().toISOString() },
          ],
          updated_at: new Date().toISOString(),
        }, { onConflict: 'business_id,visitor_id' });
        if (convErr) console.error('[widget/chat] conversation save failed:', convErr.message);
      }
      return NextResponse.json({
        reply: dietaryReply,
        suggested_questions: ['What are your opening hours?', 'How can I contact you?', 'What else do you have?'],
        intent: 'DIETARY_SAFETY',
      }, { headers: CORS });
    }

    // ── FAQs ────────────────────────────────────────────────────
    const faqContext = Array.isArray(config.faqs) && config.faqs.length > 0
      ? '\n\nFAQs:\n' + (config.faqs as { q: string; a: string }[]).map(f => `Q: ${f.q}\nA: ${f.a}`).join('\n')
      : '';

    // ── System prompt ────────────────────────────────────────────
    const systemPrompt = `You are ${config.bot_name ?? 'Aria'}, the friendly AI assistant for ${business.name}, a ${business.industry} business${business.city ? ` in ${business.city}, Australia` : ' in Australia'}.

INTENT DETECTED: ${intent}
${intentContext ? '\nREAL-TIME DATA FOR THIS QUERY:\n' + intentContext : ''}
${salesContext ? '\n' + salesContext : ''}
${config.services ? '\nSERVICES: ' + config.services : ''}${faqContext}

PERSONALITY: Warm, knowledgeable, concise (1-3 sentences). Australian English. Enthusiastic about products.

RULES:
- Only reference items shown in the REAL-TIME DATA above
- ${PUBLIC_CHAT_FIGURES_NOTE}
- If asked about a specific item, proactively suggest 1-2 complementary items from the data above
- ${config.escalation_message ?? 'If you cannot help, say: "Please call or visit us in store — we\'d love to help!"'}
${config.guardrails ? '- ' + config.guardrails : ''}

After your reply, write on a new line:
FOLLOWUP: "question 1"|"question 2"|"question 3"`;

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const messages = [
      // MB13 — what the visitor actually saw. Staff notes and unsent drafts sit in the same thread and were sent to the model.
      ...modelHistory(serverHistory as unknown as InboxMessage[], 10),
      { role: 'user' as const, content: message },
    ];

    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 600,
      system: systemPrompt,
      messages,
    });

    const rawReply = response.content[0].type === 'text' ? response.content[0].text : '';
    const followupMatch = rawReply.match(/\nFOLLOWUP:\s*(.+)$/m);
    let reply = rawReply;
    let suggestedQuestions: string[] = [];

    if (followupMatch) {
      reply = rawReply.replace(/\nFOLLOWUP:.*$/m, '').trim();
      suggestedQuestions = followupMatch[1].split('|').map(q => q.trim().replace(/^"|"$/g, '')).filter(Boolean).slice(0, 3);
    }

    // FIX-SAFETY-1 — remove any price / stock / dietary sentence the model wrote (it was never given
    // the figures, so one there is invented or injected) and attach the exact values, rendered by code.
    await proveStock(businessId, message, catalogue);
    reply = guardPublicReply({ message, modelReply: reply, catalogue, policy, ownerText }).reply;
    // Suggested follow-ups are model text shown to the visitor too: drop any that state a figure.
    suggestedQuestions = suggestedQuestions.filter(q => scrubModelReply(q, ownerText).removed === 0);

    if (suggestedQuestions.length === 0) {
      suggestedQuestions = intent === 'STOCK_QUERY'
        ? ['Do you have anything similar?', 'What are your opening hours?', 'Can I place an order?']
        : ['What else do you have in stock?', 'What are your opening hours?', 'How can I contact you?'];
    }

    // Persist conversation server-side
    if (visitor_id) {
      const updatedMessages = [
        ...capMessages(serverHistory as unknown as InboxMessage[]),
        { role: 'user', content: message, intent, timestamp: new Date().toISOString() },
        { role: 'assistant', content: reply, timestamp: new Date().toISOString() },
      ];
      supabaseAdmin.from('widget_conversations').upsert({
        business_id: businessId, visitor_id,
        messages: updatedMessages,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'business_id,visitor_id' }).then(() => null, () => null);
    }

    return NextResponse.json({ reply, suggested_questions: suggestedQuestions, intent }, { headers: CORS });

  } catch (e: any) {
    console.error('[widget/chat] Error:', e?.message);
    return err('Chat failed. Please try again in a moment.', 500); // MB13 — the reason is in the log, not on a public page
  }
}

export const POST = withErrorCapture('widget/chat', _POST)
