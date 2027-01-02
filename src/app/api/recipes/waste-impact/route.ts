export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { pricesFor } from '@/lib/inventory/recipe-cost-store'
import { recipeWeek, type SoldLine, type WasteLine } from '@/lib/inventory/recipe-waste'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const COLS = 'id, name, product_id, linked_product_id, serves, yield_qty, yield_unit, total_cost, cost_cents, menu_price, sell_price_cents, recipe_ingredients(ingredient_name, quantity, cost_per_unit, cost_cents, wastage_pct)';
  const [wasteRes, recipesRes] = await Promise.all([
    allRows(supabaseAdmin.from('recipe_waste_log').select('recipe_id, waste_cost').eq('business_id', business_id).gte('logged_at', sevenDaysAgo).order('id')),
    allRows(supabaseAdmin.from('recipes').select(COLS).eq('business_id', business_id).eq('is_active', true).is('deleted_at', null).order('id')),
  ]);
  const recipes = (recipesRes.data ?? []) as unknown as Parameters<typeof recipeWeek>[0];
  const products = [...new Set(recipes.map(r => r.linked_product_id).filter((x): x is string => !!x))];
  const soldRes = products.length ? await allRowsFor(products, some => supabaseAdmin.from('pos_sale_items')
    .select('product_id, quantity, returned_quantity, line_total, pos_sales!inner(business_id, status, created_at)')
    .eq('pos_sales.business_id', business_id).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', sevenDaysAgo)
    .in('product_id', some).order('id')) : { data: [], error: null };
  // Unread is not "none": it used to show as no waste and no sales.
  const failed = wasteRes.error ?? recipesRes.error ?? soldRes.error;
  if (failed) { console.error('[recipes/waste-impact] unread:', failed.message); return NextResponse.json({ error: 'The figures could not be read just now.' }, { status: 500 }); }

  const week = recipeWeek(recipes, (soldRes.data ?? []) as unknown as SoldLine[], (wasteRes.data ?? []) as WasteLine[], await pricesFor(business_id, recipes));
  return NextResponse.json({
    period_days: 7,
    waste_cost_total: week.waste_cost_total,
    waste_uncosted: week.waste_uncosted,
    revenue_total: week.revenue_total,
    top_waste: week.recipes.filter(r => r.waste_cost > 0).sort((a, b) => b.waste_cost - a.waste_cost).slice(0, 3).map(r => ({ id: r.id, name: r.name, waste_cost: r.waste_cost })),
    effective_margins: week.recipes.filter(r => r.revenue > 0).sort((a, b) => (a.eff_margin_pct ?? 999) - (b.eff_margin_pct ?? 999)),
  });
}

export const GET = withErrorCapture('recipes/waste-impact', _GET);
