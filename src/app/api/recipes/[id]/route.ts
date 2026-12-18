import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'

export const dynamic = 'force-dynamic';

// M21 — an edit to one recipe. Only `ingredients` is read here; every other key is passed
// through to the update untouched, exactly as before. Ingredient rows are not typed one by one.
const RecipePatchBody = z.object({
  ingredients: z.array(z.unknown()).nullish(),
  allergens: z.array(z.string()).nullish(),
  category: z.string().nullish(),
  cost_cents: zNumeric.nullish(),
  cost_per_serve: zNumeric.nullish(),
  deleted_at: z.string().nullish(),
  description: z.string().nullish(),
  is_active: zFlag.nullish(),
  last_cost_updated_at: z.string().nullish(),
  linked_product_id: z.string().nullish(),
  margin: zNumeric.nullish(),
  margin_percent: zNumeric.nullish(),
  menu_price: zNumeric.nullish(),
  name: z.string().nullish(),
  notes: z.string().nullish(),
  prep_time_minutes: zNumeric.nullish(),
  product_id: z.string().nullish(),
  sell_price_cents: zNumeric.nullish(),
  serves: zNumeric.nullish(),
  source: z.string().nullish(),
  suggested_price: zNumeric.nullish(),
  total_cost: zNumeric.nullish(),
  yield_qty: zNumeric.nullish(),
  yield_unit: z.string().nullish(),
}).passthrough()

// LIVE-REPAIR-3 B2 — the update used to spread every other key, so a request could rewrite
// business_id / id / created_at and move a recipe into another business. No in-repo caller sends
// a PATCH here (the dashboard edits through /api/pos/recipes/[id]), so this list is the recipes
// columns from src/types/database.types.ts minus id, business_id, created_at and updated_at
// (the handler sets updated_at itself).
const RECIPE_FIELDS = [
  'allergens', 'category', 'cost_cents', 'cost_per_serve', 'deleted_at', 'description', 'is_active',
  'last_cost_updated_at', 'linked_product_id', 'margin', 'margin_percent', 'menu_price', 'name',
  'notes', 'prep_time_minutes', 'product_id', 'sell_price_cents', 'serves', 'source',
  'suggested_price', 'total_cost', 'yield_qty', 'yield_unit',
] as const

async function _PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });

  // Ownership check: fetch recipe → verify user owns the business
  const { data: existing } = await supabase.from('recipes').select('id, business_id').eq('id', params.id).maybeSingle();
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', existing.business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = await validateBody(req, RecipePatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { ingredients, ...rest } = body;
  const fields: Record<string, unknown> = {};
  for (const k of RECIPE_FIELDS) if (k in rest) fields[k] = (rest as Record<string, unknown>)[k];

  const { data: recipe, error } = await supabase
    .from('recipes')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', params.id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (Array.isArray(ingredients)) {
    // LIVE-REPAIR-3 — these errors used to be discarded, so a failed ingredient write returned 200.
    const { error: delErr } = await supabase.from('recipe_ingredients').delete().eq('recipe_id', params.id);
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
    if (ingredients.length > 0) {
      const rows = ingredients.map((ing: any) => ({
        recipe_id: params.id,
        business_id: recipe.business_id,
        ingredient_name: ing.ingredient_name,
        quantity: ing.quantity,
        unit: ing.unit ?? 'g',
        cost_cents: ing.cost_cents ?? null,
        cost_per_unit: ing.cost_per_unit ?? null,
        supplier_id: ing.supplier_id ?? null,
        allergens: ing.allergens ?? [],
        notes: ing.notes ?? null,
        product_id: ing.product_id ?? null,
      }));
      const { error: insErr } = await supabase.from('recipe_ingredients').insert(rows);
      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
  }

  return NextResponse.json({ recipe });
}

async function _DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });

  // Ownership check
  const { data: existing } = await supabase.from('recipes').select('id, business_id').eq('id', params.id).maybeSingle();
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', existing.business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { error } = await supabase.from('recipes').delete().eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const PATCH = withErrorCapture('recipes/[id]', _PATCH)
export const DELETE = withErrorCapture('recipes/[id]', _DELETE)
