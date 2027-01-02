export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { lineUnitCost, portionsOf, recipeCost } from '@/lib/inventory/recipe-cost'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — how many servings to scale a recipe to. The handler keeps its own 'servings must be > 0'.
const RecipeScaleBody = z.object({
  servings: z.number().nullish(),
}).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: recipe, error: recipeErr } = await supabase.from('recipes').select('id, business_id, serves, yield_qty, yield_unit').eq('id', params.id).maybeSingle()
  if (recipeErr) return NextResponse.json({ error: 'The recipe could not be read. Please try again.' }, { status: 500 })
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', recipe.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = await validateOptionalBody(req, RecipeScaleBody)
  if ('error' in parsed) return parsed.error
  const { servings } = parsed.data
  if (!servings || servings <= 0) return NextResponse.json({ error: 'servings must be > 0' }, { status: 400 })

  const originalYield = portionsOf(recipe) // a recipe that serves 4 was scaled as if it served 1
  const factor = servings / originalYield

  const { data: ingredients, error: ingErr } = await supabaseAdmin
    .from('recipe_ingredients')
    .select('id, ingredient_name, quantity, unit, cost_per_unit, cost_cents, wastage_pct')
    .eq('recipe_id', params.id)

  if (ingErr) return NextResponse.json({ error: 'The ingredients could not be read. Please try again.' }, { status: 500 })
  if (!ingredients || ingredients.length === 0) {
    return NextResponse.json({ error: 'No ingredients to scale' }, { status: 400 })
  }

  const scaled = ingredients.map(ing => {
    const newQty = Number(ing.quantity) * factor
    const cpu = lineUnitCost(ing)
    const wastage = ing.wastage_pct != null ? Number(ing.wastage_pct) : 0
    const effectiveCpu = cpu != null ? cpu * (1 + wastage / 100) : null
    return {
      id: ing.id,
      ingredient_name: ing.ingredient_name,
      quantity: Math.round(newQty * 1000) / 1000,
      unit: ing.unit,
      cost_per_unit: cpu,
      wastage_pct: wastage,
      effective_cost_per_unit: effectiveCpu,
      line_cost: effectiveCpu != null ? effectiveCpu * newQty : null,
    }
  })

  const { total_cost: totalCost, cost_per_serving: costPerServing, missing_costs } = recipeCost({ lines: scaled, portions: servings })

  return NextResponse.json({
    original_yield: originalYield,
    scaled_servings: servings,
    scale_factor: factor,
    ingredients: scaled,
    total_cost: totalCost != null ? Math.round(totalCost * 10000) / 10000 : null,
    missing_costs,
    cost_per_serving: costPerServing != null ? Math.round(costPerServing * 10000) / 10000 : null,
  })
}

export const POST = withErrorCapture('pos/recipes/[id]/scale', _POST)
