import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * COLUMN-TRUTH — the product behind a typed name, for tables whose item id is NOT NULL.
 * Exact name only, ignoring case and outer spaces. Two products with the same name count as missing: a guess
 * would move the wrong product's stock.
 */
export async function productIdsByName(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any, any, any>, businessId: string, names: string[],
): Promise<{ ids: Map<string, string>; missing: string[] } | { error: string }> {
  const ids = new Map<string, string>()
  const missing: string[] = []
  for (const name of [...new Set(names.map(n => n.trim()))]) {
    const { data, error } = await db.from('pos_products').select('id')
      .eq('business_id', businessId).is('deleted_at', null).ilike('name', name.replace(/[\\%_]/g, '\\$&')).limit(2)
    if (error) return { error: error.message }
    if (data?.length === 1) ids.set(name.toLowerCase(), String(data[0].id))
    else missing.push(data?.length ? `${name} (more than one product has this name)` : name)
  }
  return { ids, missing }
}
