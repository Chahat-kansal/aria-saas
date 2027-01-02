export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withCost } from '@/lib/inventory/recipe-cost';
import { wasteCost } from '@/lib/inventory/recipe-waste';
import { z } from 'zod';
import { validateBody, zNumeric } from '@/lib/api/validate';

// M21 — one waste entry against a recipe: how much, in what unit, why and what it cost.
// The handler keeps its own 'business_id and recipe_id required'.
const RecipeWasteBody = z.object({
  business_id: z.string().nullish(),
  recipe_id: z.string().nullish(),
  wasted_quantity: zNumeric.nullish(),
  unit: z.string().nullish(),
  reason: z.string().nullish(),
  waste_cost: zNumeric.nullish(),
}).passthrough();

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(req.url);
  const business_id = url.searchParams.get('business_id');
  const recipe_id = url.searchParams.get('recipe_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let q = supabase.from('recipe_waste_log').select('*').eq('business_id', business_id).order('logged_at', { ascending: false }).limit(200);
  if (recipe_id) q = q.eq('recipe_id', recipe_id);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: 'The waste could not be read just now.' }, { status: 500 });
  return NextResponse.json({ waste: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = await validateBody(req, RecipeWasteBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, recipe_id, wasted_quantity, unit, reason } = body;
  if (!business_id || !recipe_id) return NextResponse.json({ error: 'business_id and recipe_id required' }, { status: 400 });
  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Worked out here from what the recipe costs now. The page sent its own sum, which took "2 kg" for two serves.
  const { data: recipe, error: recipeErr } = await supabaseAdmin.from('recipes')
    .select('id, serves, yield_qty, yield_unit, total_cost, cost_cents, recipe_ingredients(ingredient_name, quantity, cost_per_unit, cost_cents, wastage_pct)')
    .eq('id', recipe_id).eq('business_id', business_id).maybeSingle();
  if (recipeErr) return NextResponse.json({ error: 'The recipe could not be read just now. Nothing was saved.' }, { status: 500 });
  if (!recipe) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const waste_cost = wasteCost(withCost(recipe as Parameters<typeof withCost>[0], null).cost_per_serving, wasted_quantity ?? 0, unit ?? 'each');
  const { data, error } = await supabase.from('recipe_waste_log').insert({
    business_id, recipe_id,
    wasted_quantity: wasted_quantity ?? 0,
    unit: unit ?? 'each',
    reason: reason ?? null,
    waste_cost,
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ entry: data });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  // Ownership: fetch log entry → verify business
  const { data: entry } = await supabase.from('recipe_waste_log').select('id, business_id').eq('id', id).maybeSingle();
  if (!entry) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', entry.business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { error } = await supabase.from('recipe_waste_log').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('recipes/waste', _GET);
export const POST = withErrorCapture('recipes/waste', _POST);
export const DELETE = withErrorCapture('recipes/waste', _DELETE);
