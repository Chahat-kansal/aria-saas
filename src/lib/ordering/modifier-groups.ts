/** EXTERNAL-1 — the option groups (size, milk, extras) of a set of products, in the shape the kiosk reads. */
import { optionCents } from '@/lib/pos/option-price'
import type { SupabaseClient } from '@supabase/supabase-js'

export type MenuModifierGroup = {
  id: string; name: string; required: boolean; max_select: number
  pos_modifiers: Array<{ id: string; name: string; price_adjustment: number }>
}

export async function loadModifierGroups(sb: SupabaseClient, productIds: string[], outToday: ReadonlySet<string> = new Set()): Promise<Map<string, MenuModifierGroup[]>> {
  const out = new Map<string, MenuModifierGroup[]>()
  if (productIds.length === 0) return out
  const { data: links, error } = await sb.from('pos_product_modifier_groups')
    .select('product_id, group_id, display_order, override_required, override_min, override_max').in('product_id', productIds)
  if (error) { console.error('[modifier-groups] links read failed:', error.message); return out }
  const ids = Array.from(new Set((links ?? []).map(l => l.group_id as string)))
  if (ids.length === 0) return out
  const [g, m] = await Promise.all([
    sb.from('pos_modifier_groups').select('id, name, is_required, min_selections, max_selections').in('id', ids),
    sb.from('pos_modifiers').select('id, name, price_cents, price_adjustment, group_id, display_order').in('group_id', ids).eq('is_active', true).order('display_order', { ascending: true, nullsFirst: false }),
  ])
  if (g.error || m.error) { console.error('[modifier-groups] options read failed:', (g.error ?? m.error)?.message); return out }
  const groups = new Map((g.data ?? []).map(x => [x.id as string, x]))
  for (const l of [...(links ?? [])].sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0))) {
    const grp = groups.get(l.group_id as string)
    const options = (m.data ?? []).filter(x => x.group_id === l.group_id && !outToday.has(x.id as string)).map(x => ({ id: x.id as string, name: x.name as string, price_adjustment: optionCents(x) / 100 }))
    if (!grp || options.length === 0) continue
    const list = out.get(l.product_id as string) ?? []
    list.push({ id: grp.id as string, name: grp.name as string, required: (l.override_required ?? grp.is_required) === true || Number(l.override_min ?? grp.min_selections ?? 0) > 0, max_select: Number(l.override_max ?? grp.max_selections ?? 1), pos_modifiers: options })
    out.set(l.product_id as string, list)
  }
  return out
}
