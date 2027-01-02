export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { replaceIngredients } from '@/lib/inventory/recipe-lines'
import { lineUnitCost, withCost } from '@/lib/inventory/recipe-cost'
import { pricesFor, refreshRecipeCost } from '@/lib/inventory/recipe-cost-store'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'

// M21 — a recipe edit from the recipes dashboard. Fields absent from the body are left alone.
const RecipePatchBody = z.object({
  name: z.string().nullish(),
  yield_qty: z.number().nullish(),
  yield_unit: z.string().nullish(),
  notes: z.string().nullish(),
  linked_product_id: z.string().nullish(),
  total_cost: z.number().nullish(),
  category: z.string().nullish(),
  allergens: z.array(z.unknown()).nullish(),
  menu_price: zNumeric.nullish(),
  serves: zNumeric.nullish(),
  ingredients: z.array(z.unknown()).nullish(),
}).passthrough()

async function ownerRecipe(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, id: string) {
  const { data: recipe } = await supabase.from('recipes').select('id, business_id').eq('id', id).maybeSingle()
  if (!recipe) return null
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', recipe.business_id).eq('user_id', userId).maybeSingle()
  return biz ? recipe : null
}

async function _GET(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const recipe = await ownerRecipe(supabase, user.id, params.id)
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: full } = await supabaseAdmin
    .from('recipes')
    .select('*, recipe_ingredients(*, pos_products(id, name, price))')
    .eq('id', params.id)
    .maybeSingle()

  if (!full) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const price = (await pricesFor(recipe.business_id as string, [full]))(full)
  return NextResponse.json({ recipe: withCost(full, price) })
}

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const owned = await ownerRecipe(supabase, user.id, params.id)
  if (!owned) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, RecipePatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const {
    name, yield_qty, yield_unit, notes, linked_product_id, total_cost,
    category, allergens, menu_price, serves,
  } = body

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (name !== undefined) updates.name = name?.trim() || undefined
  if (yield_qty !== undefined) updates.yield_qty = yield_qty
  if (yield_unit !== undefined) updates.yield_unit = yield_unit
  if (notes !== undefined) updates.notes = notes
  if (category !== undefined) updates.category = category
  if (allergens !== undefined) updates.allergens = allergens
  if (serves !== undefined) updates.serves = serves
  if (menu_price !== undefined) updates.menu_price = menu_price

  // When total_cost changes, recalculate suggested_price + last_cost_updated_at
  if (total_cost !== undefined && total_cost != null) {
    updates.total_cost = total_cost
    updates.suggested_price = total_cost > 0 ? total_cost / 0.35 : null
    updates.last_cost_updated_at = new Date().toISOString()

    // Recalculate cost_per_serve
    const yqVal = yield_qty !== undefined ? yield_qty : null
    if (yqVal && yqVal > 0) {
      updates.cost_per_serve = Number(total_cost) / Number(yqVal)
    }
  }

  // The margin follows from the product: refreshRecipeCost below.
  if (linked_product_id !== undefined) {
    // Store in both product_id (legacy) and linked_product_id
    updates.product_id = linked_product_id
    updates.linked_product_id = linked_product_id

  }

  // M123 — the edit page always sent its ingredients and they were dropped: a changed recipe kept the old ones and said "saved".
  // A page loaded before this change does not know a line's stock item, supplier or allergens: its lines are left out, as they always were.
  if (Array.isArray(body.ingredients) && body.ingredients.every(l => !!l && typeof l === 'object' && 'product_id' in l)) {
    // A total that was added up from the old ingredients goes with them. One that was typed or imported (no ingredient had a cost) stays.
    const old = await supabaseAdmin.from('recipe_ingredients').select('cost_per_unit, cost_cents').eq('recipe_id', params.id)
    if (old.error) return NextResponse.json({ error: 'The ingredients were not changed. Please try again.' }, { status: 500 })
    if (total_cost == null && (old.data ?? []).some(l => lineUnitCost(l) !== null)) updates.total_cost = null
    const bad = await replaceIngredients(params.id, owned.business_id as string, body.ingredients)
    if (bad) return NextResponse.json({ error: bad }, { status: 500 })
  }

  const { data: updated, error } = await supabaseAdmin
    .from('recipes')
    .update(updates)
    .eq('id', params.id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // RECIPE-COST — new ingredients, serves or product mean new figures. They used to keep the old total until somebody pressed recalculate.
  const c = await refreshRecipeCost(params.id, owned.business_id as string).catch((e: Error) => { console.error('[recipes] not costed:', e.message); return null })
  const shown = c ?? { total_cost: null, cost_per_serving: null, margin: null, suggested_price: null, missing_costs: [] }
  return NextResponse.json({ recipe: { ...updated, ...shown, cost_per_serve: shown.cost_per_serving, margin_percent: shown.margin, ingredients: undefined } })
}

async function _DELETE(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const owned = await ownerRecipe(supabase, user.id, params.id)
  if (!owned) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  must(await supabaseAdmin.from('recipes').update({
    is_active: false,
    deleted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', params.id), 'recipes update')
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/recipes/[id]', _GET)
export const PATCH = withErrorCapture('pos/recipes/[id]', _PATCH)
export const DELETE = withErrorCapture('pos/recipes/[id]', _DELETE)
