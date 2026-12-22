export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 45

import { isSoldOut, isStockTracked } from '@/lib/products/availability'
import { NextResponse } from 'next/server'
import { hasValidKioskSession } from '@/lib/kiosk/cookie'
import { supabaseAdmin } from '@/lib/supabase-admin'
import Anthropic from '@anthropic-ai/sdk'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { parseLLMJsonOr } from '@/lib/ai-json'
import { isDietarySafetyQuestion, containsDietaryClaim } from '@/lib/aria/public-chat-guard'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 B6 — the in-store kiosk recipe search.
const InstoreRecipeBody = z.object({ business_id: zId.nullish(), query: z.string().nullish() }).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

interface RecipeCard {
  recipe_name: string
  ingredients: string[]
  one_liner: string
  matched_products: Array<{ id: string; name: string; price: number | null }>
}

export async function POST(req: Request) {
  try {
    const bodyParse = await validateBody(req, InstoreRecipeBody)
    if ('error' in bodyParse) return bodyParse.error
    const { business_id, query } = bodyParse.data as { business_id: string; query: string }
    if (!business_id || !query) {
      return NextResponse.json({ error: 'business_id and query required' }, { status: 400 })
    }
    // SECURITY-P1 (H-04) — this route used to go straight from parsing business_id/query to
    // querying instore_kiosk_configs/pos_products and triggering a paid Claude call with zero
    // auth: any unauthenticated caller supplying any business_id could pull catalogue data and
    // burn AI spend. Same ariakiosk_${bid} cookie check as the sibling instore/loyalty route —
    // proves the caller actually went through this business's kiosk session flow.
    if (!hasValidKioskSession(business_id)) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 })
    }

    // FIX-SAFETY-1 P7 — RULE 6 hard rule: a dietary/allergen recipe request ("gluten-free dinner
    // idea", "nut-free snack") is never answered by the model. The kiosk chat already answered the
    // customer from structured fields + "please ask staff"; no recipe card is generated for it.
    // `recipe: null` is the shape KioskClient already handles (it only renders `r.recipe` if set).
    if (isDietarySafetyQuestion(query)) {
      return NextResponse.json({ recipe: null, reason: 'dietary_question_ask_staff' })
    }

    const { data: config } = await supabaseAdmin
      .from('instore_kiosk_configs')
      .select('recipe_suggestions, enabled')
      .eq('business_id', business_id)
      .maybeSingle()

    if (config && (config.enabled === false || config.recipe_suggestions === false)) {
      return NextResponse.json({ error: 'Recipe suggestions disabled' }, { status: 403 })
    }

    const { data: products } = await supabaseAdmin.from('pos_products')
      .select('id, name, price, stock_quantity, track_stock, track_inventory, status')
      .eq('business_id', business_id)
      .eq('is_active', true)
      .limit(200)

    type Prod = { id: string; name: string; price: number | null; stock_quantity: number | null; track_stock: boolean | null; track_inventory?: boolean | null; status?: string | null }
    const inStock = (products ?? [] as Prod[]).filter((p: Prod) => !isSoldOut(p) && (!isStockTracked(p) || Number(p.stock_quantity ?? 0) > 0))

    const catalogue = inStock.map((p: Prod) => p.name).slice(0, 60).join(', ')

    const prompt = `A customer in an Australian shop asked: "${query}".
Suggest ONE simple recipe idea (real, common, Australian-friendly) with 3-5 key ingredients.
Then look at this shop's in-stock items: ${catalogue}.
Return ONLY valid JSON, no markdown:
{
  "recipe_name": "string",
  "ingredients": ["string", "string", "string"],
  "matched_ingredient_names": ["names from the shop catalogue above that match recipe ingredients"]
}`

    const response = await trackAICall(
      { route: 'public/instore/recipe', model: 'claude-haiku-4-5-20251001', businessId: business_id, purpose: 'instore-recipe' },
      () => anthropic.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 400,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
        messages: [{ role: 'user', content: prompt }],
      })
    )

    const text = response.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('').trim()
    const parsed = parseLLMJsonOr<{ recipe_name?: string; ingredients?: string[]; matched_ingredient_names?: string[] }>(text, {}, 'public/instore/recipe')

    if (!parsed.recipe_name) {
      return NextResponse.json({ error: 'Could not generate recipe' }, { status: 502 })
    }

    // FIX-SAFETY-1 P7 — a generated recipe that asserts a dietary claim ("Vegan…", "Gluten-Free…",
    // "nut-free") is not shown: that is model output making a dietary-safety statement to a customer.
    // Naming ingredients ("soy sauce", "almonds") is fine and is not caught.
    if (containsDietaryClaim([parsed.recipe_name, ...(parsed.ingredients ?? [])].join(' \n '))) {
      console.warn('[instore/recipe] generated recipe made a dietary claim — not shown (RULE 6)')
      return NextResponse.json({ recipe: null, reason: 'dietary_claim_withheld' })
    }

    const matchedProducts = (parsed.matched_ingredient_names ?? [])
      .map((n: string) => inStock.find((p: Prod) => p.name.toLowerCase().includes(n.toLowerCase()) || n.toLowerCase().includes(p.name.toLowerCase())))
      .filter((p: Prod | undefined): p is Prod => Boolean(p))
      .slice(0, 4)
      .map((p: Prod) => ({ id: p.id, name: p.name, price: p.price != null ? Number(p.price) : null }))

    const matchedNames = matchedProducts.map(m => m.name)
    const oneLiner = matchedNames.length > 0
      ? `And you can grab the ${matchedNames.slice(0, 2).join(' and the ')} here.`
      : `We don't have all the ingredients in stock today — but the recipe still works at home!`

    const card: RecipeCard = {
      recipe_name: parsed.recipe_name ?? 'Recipe idea',
      ingredients: parsed.ingredients ?? [],
      one_liner: oneLiner,
      matched_products: matchedProducts,
    }

    await supabaseAdmin.from('instore_demand_signals').insert({
      business_id,
      query_text: query.slice(0, 500),
      product_asked: parsed.recipe_name ?? null,
      in_stock: matchedProducts.length > 0,
      matched_product_id: matchedProducts[0]?.id ?? null,
      signal_type: 'recipe',
    })

    return NextResponse.json({ recipe: card })
  } catch (err) {
    console.error('[instore/recipe] error', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
