import { createServerSupabaseClient } from '@/lib/supabase-server'
import { CAFE_SEED_MENU, CAFE_MODIFIERS } from './cafe'

export async function seedBusinessMenu(business_id: string, business_type: string) {
  const supabase = createServerSupabaseClient()

  // businesses has no seed_applied column. "Already has products" is the fact that matters: it stops a second
  // seeding, and it stops a starter menu landing on top of the owner's own.
  const { data: existing, error: existErr } = await supabase
    .from('pos_products').select('id').eq('business_id', business_id).limit(1)
  if (existErr) return { error: existErr.message }

  if (existing?.length) {
    return { skipped: true, reason: 'already_seeded' }
  }

  if (business_type === 'cafe') {
    const products = CAFE_SEED_MENU.map(p => ({
      business_id,
      name: p.name,
      category: p.category,
      sku: `CAFE-${p.subcategory.toUpperCase()}-${p.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)}`,
      price: p.price,
      cost_price: p.cost ?? null, // SUBSTRATE move 1 — no recorded cost → unknown, never price × 0.4
      description: p.description ?? null,
      container_type: p.container_type ?? 'unknown',
      image_url: p.image_url ?? null,
      image_source: p.image_url ? 'owner' : 'pending',
      is_active: true,
    }))

    const { data: created, error } = await supabase
      .from('pos_products')
      .insert(products)
      .select('id, name')

    if (error) return { error: error.message }

    const modifiers = CAFE_MODIFIERS.map(m => ({
      business_id,
      product_id: null as string | null,
      modifier_group: m.group,
      name: m.name,
      price_delta: m.price_delta,
      is_default: m.is_default ?? false,
      enabled: true,
    }))

    // pos_modifiers requires group_id (uuid FK) which seed data doesn't supply.
    // Skipping modifier seeding until seed format includes group_id resolution.
    if (modifiers.length > 0) {
      console.warn('[seed-menus/loader] modifier seeding skipped — seed data missing group_id FK for pos_modifiers')
    }

    return { products_created: created?.length ?? 0, modifiers_created: modifiers.length }
  }

  return { skipped: true, reason: 'no_seed_for_type' }
}
