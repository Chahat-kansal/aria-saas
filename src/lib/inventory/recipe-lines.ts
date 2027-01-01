/** M123 — a recipe's ingredient lines, written as one set. A line may only point at this shop's own items. Server only; the caller has checked the owner. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor } from '@/lib/pos/read-all'

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

export async function ownItems(businessId: string, lines: unknown[]): Promise<Set<string>> {
  const ids = [...new Set(lines.map(l => (l as { product_id?: unknown } | null)?.product_id).filter(isUuid))]
  if (!ids.length) return new Set()
  const { data, error } = await allRowsFor(ids, some => supabaseAdmin.from('pos_products').select('id').eq('business_id', businessId).in('id', some).order('id'))
  if (error) throw new Error(error.message)
  return new Set(((data ?? []) as Array<{ id: string }>).map(p => p.id))
}

/** The new lines go in first, then the old ones go: a failure leaves the recipe with the ingredients it had. */
export async function replaceIngredients(recipeId: string, businessId: string, lines: unknown[]): Promise<string | null> {
  const mine = await ownItems(businessId, lines)
  const rows = lines.flatMap(raw => {
    const l = (raw ?? {}) as Record<string, unknown>, name = String(l.ingredient_name ?? '').trim()
    if (!name) return []
    return [{
      recipe_id: recipeId, business_id: businessId, ingredient_name: name, quantity: num(l.quantity) ?? 1, ...(l.unit ? { unit: String(l.unit) } : {}), product_id: isUuid(l.product_id) && mine.has(l.product_id) ? l.product_id : null,
      cost_cents: num(l.cost_cents), cost_per_unit: num(l.cost_per_unit), wastage_pct: num(l.wastage_pct) ?? 0, supplier_id: isUuid(l.supplier_id) ? l.supplier_id : null, allergens: Array.isArray(l.allergens) ? l.allergens.map(String) : [], notes: l.notes ? String(l.notes) : null,
    }]
  })
  const was = await supabaseAdmin.from('recipe_ingredients').select('id').eq('recipe_id', recipeId)
  if (was.error) return 'The ingredients were not changed. Please try again.'
  if (rows.length) { const { error } = await supabaseAdmin.from('recipe_ingredients').insert(rows); if (error) { console.error('[recipe-lines] not written:', error.message); return 'The ingredients were not changed. Please try again.' } }
  const old = (was.data ?? []).map(r => r.id as string)
  if (old.length) { const { error } = await supabaseAdmin.from('recipe_ingredients').delete().in('id', old); if (error) { console.error('[recipe-lines] old lines still there:', error.message); return 'The new ingredients were saved, but the old ones are still there too. Open the recipe and check it.' } }
  return null
}
