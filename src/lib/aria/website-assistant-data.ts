import { isSoldOut, isStockTracked } from '@/lib/products/availability'
import { supabaseAdmin } from '@/lib/supabase';

export type WebsiteAssistantContext = {
  business: {
    name: string;
    industry: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  // FIX-SAFETY-1 — track_stock + allergen/dietary fields added (additive) so the public chat guard can
  // render them from structured fields; none of them is ever put in a model prompt.
  products: Array<{ id?: string; name: string; category: string | null; price_cents: number | null; current_stock: number | null; is_active: boolean; track_stock?: boolean | null; sold_out?: boolean; allergens?: string[] | null; is_gluten_free?: boolean | null; is_vegan?: boolean | null; is_vegetarian?: boolean | null }>;
  recipes: Array<{ name: string; description: string | null; category: string | null; sell_price_cents: number | null; ingredients_summary: string; allergens?: string[] | null }>;
  top_sellers: Array<{ name: string; sales_count: number }>;
  opening_hours: Record<string, string>;
  faqs: Array<{ q: string; a: string }>;
  services: string;
};

export async function buildWebsiteAssistantContext(
  businessId: string,
  widgetConfig: Record<string, any>
): Promise<WebsiteAssistantContext> {
  if (!supabaseAdmin) {
    return emptyContext(widgetConfig);
  }

  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();

  const [bizRes, productsRes, recipesRes, saleItemsRes] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, industry, city, phone, email').eq('id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_products').select('id, name, category, price_cents, current_stock, is_active, track_stock, track_inventory, status, allergens, is_gluten_free, is_vegan, is_vegetarian').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).limit(200),
    supabaseAdmin.from('recipes').select('name, description, category, sell_price_cents, allergens, recipe_ingredients(ingredient_name, quantity, unit)').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).limit(50),
    supabaseAdmin.from('pos_sales').select('pos_sale_items(product_name, quantity)').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since30).limit(300),
  ]);

  // RULE 7 — a failed read is logged, not silently treated as an empty catalogue.
  if (productsRes.error) console.error('[website-assistant-data] product read failed:', productsRes.error.message);
  if (recipesRes.error) console.error('[website-assistant-data] recipe read failed:', recipesRes.error.message);
  const productRows = (productsRes.data ?? []) as Array<{ id?: string; name: string; category: string | null; price_cents: number | null; current_stock: number | null; is_active: boolean; track_stock: boolean | null; track_inventory?: boolean | null; status?: string | null; allergens: string[] | null; is_gluten_free: boolean | null; is_vegan: boolean | null; is_vegetarian: boolean | null }>;
  const products = productRows.map(p => ({
    id: p.id,
    name: p.name,
    category: p.category ?? null,
    price_cents: p.price_cents ?? null,
    current_stock: p.current_stock ?? null,
    is_active: p.is_active ?? true,
    track_stock: isStockTracked(p),
    sold_out: isSoldOut(p),
    allergens: p.allergens ?? null,
    is_gluten_free: p.is_gluten_free ?? null,
    is_vegan: p.is_vegan ?? null,
    is_vegetarian: p.is_vegetarian ?? null,
  }));

  const recipes = (recipesRes.data ?? []).map((r: any) => {
    const ings = Array.isArray(r.recipe_ingredients)
      ? r.recipe_ingredients.map((i: any) => `${i.ingredient_name} ${i.quantity}${i.unit}`).join(', ')
      : '';
    return {
      name: r.name,
      description: r.description ?? null,
      category: r.category ?? null,
      sell_price_cents: r.sell_price_cents ?? null,
      ingredients_summary: ings,
      allergens: Array.isArray(r.allergens) ? r.allergens : null,
    };
  });

  // Count top sellers — flatten nested pos_sale_items from pos_sales join
  const saleItemRows = (saleItemsRes.data ?? []).flatMap((s: any) =>
    Array.isArray(s.pos_sale_items) ? s.pos_sale_items : []
  );
  const salesCount: Record<string, number> = {};
  for (const item of saleItemRows) {
    const name = item.product_name ?? 'Unknown';
    salesCount[name] = (salesCount[name] ?? 0) + Number(item.quantity ?? 1);
  }
  const topSellers = Object.entries(salesCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, sales_count]) => ({ name, sales_count }));

  return {
    business: bizRes.data ?? null,
    products,
    recipes,
    top_sellers: topSellers,
    opening_hours: (widgetConfig.opening_hours as Record<string, string>) ?? {},
    faqs: Array.isArray(widgetConfig.faqs) ? widgetConfig.faqs : [],
    services: widgetConfig.services ?? '',
  };
}

function emptyContext(widgetConfig: Record<string, any>): WebsiteAssistantContext {
  return {
    business: null,
    products: [],
    recipes: [],
    top_sellers: [],
    opening_hours: (widgetConfig.opening_hours as Record<string, string>) ?? {},
    faqs: Array.isArray(widgetConfig.faqs) ? widgetConfig.faqs : [],
    services: widgetConfig.services ?? '',
  };
}

// FIX-SAFETY-1 — this text goes into a MODEL PROMPT on a public surface, so it carries names and
// descriptions only: no price and no stock figure (RULE 6). The exact values are rendered to the
// visitor by code (public-chat-guard.ts renderFacts) after the model replies. In-stock filtering of
// what is LISTED is kept — that chooses what to mention, it does not state a figure.
export function buildProductContext(intent: string, message: string, ctx: WebsiteAssistantContext): string {
  const m = message.toLowerCase();

  if (intent === 'MENU_QUERY' || intent === 'PRODUCT_SEARCH') {
    const lines: string[] = [];
    if (ctx.recipes.length > 0) {
      lines.push('Menu items:');
      ctx.recipes.forEach(r => {
        lines.push(`• ${r.name}${r.description ? ` (${r.description})` : ''}`);
      });
    }
    if (ctx.products.length > 0) {
      const inStock = ctx.products.filter(p => !p.sold_out && (p.track_stock === false || (p.current_stock ?? 1) > 0));
      const cats: Record<string, string[]> = {};
      inStock.forEach(p => { const c = p.category ?? 'General'; if (!cats[c]) cats[c] = []; cats[c].push(p.name); });
      lines.push(`\nProducts:`);
      Object.entries(cats).slice(0, 6).forEach(([cat, names]) => lines.push(`${cat}: ${names.slice(0, 4).join(', ')}`));
    }
    return lines.join('\n') || 'Product catalogue not available.';
  }

  if (intent === 'STOCK_QUERY') {
    const words = m.split(/\s+/).filter(w => w.length > 2);
    const matchedProducts = ctx.products.filter(p => words.some(w => p.name.toLowerCase().includes(w)));
    const matchedRecipes = ctx.recipes.filter(r => words.some(w => r.name.toLowerCase().includes(w)));
    const lines: string[] = [];
    matchedRecipes.forEach(r => {
      lines.push(`• ${r.name} (menu item — live details shown below your reply)`);
    });
    matchedProducts.forEach(p => {
      lines.push(`• ${p.name} (product — live details shown below your reply)`);
    });
    return lines.length > 0 ? lines.join('\n') : 'No matching items found in our catalogue.';
  }

  if (intent === 'RECOMMENDATION') {
    const lines: string[] = [];
    if (ctx.top_sellers.length > 0) {
      lines.push('Popular items this month:');
      ctx.top_sellers.slice(0, 5).forEach(s => lines.push(`• ${s.name}`));
    }
    if (ctx.recipes.length > 0) {
      lines.push('\nMenu highlights:');
      ctx.recipes.slice(0, 4).forEach(r => {
        lines.push(`• ${r.name}`);
      });
    }
    return lines.join('\n') || 'Ask our staff for recommendations.';
  }

  return '';
}
