export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { validateBody, zId, zNumeric } from '@/lib/api/validate';

// M21 — one ingredient line on a recipe. No screen in this repo sends it today, so the types are
// kept wide. The handler keeps its own 'recipe_id and ingredient_name required'.
const IngredientCreateBody = z.object({
  recipe_id: zId.nullish(),
  business_id: z.string().nullish(),
  ingredient_name: z.string().nullish(),
  quantity: zNumeric.nullish(),
  unit: z.string().nullish(),
  cost_per_unit: zNumeric.nullish(),
  cost_cents: zNumeric.nullish(),
  supplier_id: zId.nullish(),
  allergens: z.array(z.unknown()).nullish(),
}).passthrough();

// M21 — an edit to one ingredient line. Only the seven listed keys are ever written.
const IngredientPatchBody = z.object({
  ingredient_name: z.string().nullish(),
  quantity: zNumeric.nullish(),
  unit: z.string().nullish(),
  cost_per_unit: zNumeric.nullish(),
  cost_cents: zNumeric.nullish(),
  supplier_id: zId.nullish(),
  allergens: z.array(z.unknown()).nullish(),
}).passthrough();

async function verifyRecipeOwner(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, recipeId: string) {
  const { data: recipe } = await supabase.from('recipes').select('id, business_id').eq('id', recipeId).maybeSingle();
  if (!recipe) return null;
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', recipe.business_id).eq('user_id', userId).maybeSingle();
  return biz ? recipe : null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const recipe_id = new URL(req.url).searchParams.get('recipe_id');
  if (!recipe_id) return NextResponse.json({ error: 'recipe_id required' }, { status: 400 });
  const recipe = await verifyRecipeOwner(supabase, user.id, recipe_id);
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data } = await supabase.from('recipe_ingredients').select('*').eq('recipe_id', recipe_id);
  return NextResponse.json({ ingredients: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = await validateBody(req, IngredientCreateBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { recipe_id, business_id, ingredient_name, quantity, unit, cost_per_unit, cost_cents, supplier_id, allergens } = body;
  if (!recipe_id || !ingredient_name) return NextResponse.json({ error: 'recipe_id and ingredient_name required' }, { status: 400 });
  const recipe = await verifyRecipeOwner(supabase, user.id, recipe_id as string);
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await supabase.from('recipe_ingredients').insert({
    recipe_id, business_id: business_id ?? recipe.business_id, ingredient_name,
    quantity: quantity ?? 1, unit: unit ?? 'g',
    cost_per_unit: cost_per_unit ?? null,
    cost_cents: cost_cents ?? null,
    supplier_id: supplier_id ?? null,
    allergens: allergens ?? [],
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ingredient: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  // Ownership: fetch ingredient → recipe → business
  const { data: ing } = await supabase.from('recipe_ingredients').select('id, recipe_id').eq('id', id).maybeSingle();
  if (!ing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const recipe = await verifyRecipeOwner(supabase, user.id, ing.recipe_id);
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = await validateBody(req, IngredientPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const patch: Record<string, unknown> = {};
  for (const k of ['ingredient_name','quantity','unit','cost_per_unit','cost_cents','supplier_id','allergens']) {
    if (body[k] !== undefined) patch[k] = body[k];
  }
  const { error } = await supabase.from('recipe_ingredients').update(patch).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  // Ownership: fetch ingredient → recipe → business
  const { data: ing } = await supabase.from('recipe_ingredients').select('id, recipe_id').eq('id', id).maybeSingle();
  if (!ing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const recipe = await verifyRecipeOwner(supabase, user.id, ing.recipe_id);
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { error } = await supabase.from('recipe_ingredients').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('recipes/ingredients', _GET);
export const POST = withErrorCapture('recipes/ingredients', _POST);
export const PATCH = withErrorCapture('recipes/ingredients', _PATCH);
export const DELETE = withErrorCapture('recipes/ingredients', _DELETE);
