export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { parseLLMJsonOr } from '@/lib/ai-json';
import { NextResponse } from 'next/server';
import { lookupBarcode } from '@/lib/external-apis';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ barcode: z.string().optional() }).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const barcode = searchParams.get('barcode')?.trim();
  if (!barcode) return NextResponse.json({ error: 'barcode required' }, { status: 400 });

  // GS1_AU_API_KEY: add env var when available for official GS1 Australia registry lookup
  // Cascade: 1) local global_products → 2) Open Food Facts (free, no key) → not_found

  // 1. Check local global_products table first
  const { data: existing } = await supabase
    .from('global_products')
    .select('id, barcode, name, brand, category, size, unit, suggested_price_cents, image_url, is_age_restricted')
    .eq('barcode', barcode)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ found: true, source: 'global_products', product: existing });
  }

  // 2. Try Open Food Facts
  const offResult = await lookupBarcode(barcode);
  if (!offResult.found) {
    return NextResponse.json({ found: false, source: 'not_found' });
  }

  // 3. Haiku cleanup to normalise the result
  let cleanName = offResult.name ?? '';
  let cleanCategory = offResult.category ?? '';
  if (cleanName && process.env.ANTHROPIC_API_KEY) {
    try {
      const msg = await anthropic.messages.create({
        model: 'claude-haiku-4-5-20251001',
        // FIX-ROUND-6 P3 — 100 could cut the JSON mid-name; 200 fits it. A reply cut at the cap is not
        // used at all (the raw Open Food Facts values stand) — never a half product name.
        max_tokens: 200,
        messages: [{
          role: 'user',
          content: `Clean up this product name and category for an Australian retail POS system.
Product name: "${offResult.name}"
Brand: "${offResult.brand}"
Raw category: "${offResult.category}"
Return JSON only: {"name":"cleaned full product name","category":"single category word e.g. Beer & Cider, Wine, Spirits, Soft Drinks, Snacks, Confectionery, Dairy, Bakery, Frozen"}`,
        }],
      });
      const raw = msg.stop_reason === 'max_tokens' ? '' : msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('');
      const parsed = parseLLMJsonOr<{ name?: string; category?: string }>(raw, {}, 'barcode-lookup');
      cleanName = parsed.name || cleanName;
      cleanCategory = parsed.category || cleanCategory;
    } catch { /* use raw values */ }
  }

  // 4. Upsert into global_products for future lookups
  const productData = {
    barcode,
    name: cleanName || offResult.name || 'Unknown Product',
    brand: offResult.brand ?? null,
    category: cleanCategory || null,
    size: offResult.size ?? null,
    image_url: offResult.image_url ?? null,
    ingredients_text: offResult.ingredients ?? null,
    is_age_restricted: offResult.is_age_restricted ?? false,
    source: 'open_food_facts',
    last_verified_at: new Date().toISOString(),
  };

  const { data: upserted } = await supabase
    .from('global_products')
    .upsert(productData, { onConflict: 'barcode' })
    .select('id, barcode, name, brand, category, size, unit, suggested_price_cents, image_url, is_age_restricted')
    .maybeSingle();

  return NextResponse.json({
    found: true,
    source: 'open_food_facts',
    product: upserted ?? productData,
  });
}

export const GET = withErrorCapture('products/barcode-lookup', _GET)
