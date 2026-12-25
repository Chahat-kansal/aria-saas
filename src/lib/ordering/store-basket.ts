/** The online store's basket. A line is a product and the options chosen for it, so a small and a large are two lines. */
import type { MenuModifierGroup } from './modifier-groups'

export interface StoreProduct { id: string; name: string; price: number; options?: MenuModifierGroup[] }
export interface BasketLine { key: string; product_id: string; product_name: string; quantity: number; unit_price: number; modifiers: Array<{ id: string; name: string }> }

export const basketKey = (productId: string, picks: string[] = []) => [productId, ...[...picks].sort()].join('|')

/** A line whose product or option has gone, or that is missing a choice it needs, is left out: a saved basket can be days old. */
export function basketLines(cart: Record<string, number>, products: StoreProduct[]): BasketLine[] {
  return Object.entries(cart).flatMap(([key, quantity]) => {
    const [id, ...picks] = key.split('|'), p = products.find(x => x.id === id), groups = p?.options ?? []
    if (!p || quantity <= 0) return []
    const all = groups.flatMap(g => g.pos_modifiers), chosen = picks.flatMap(x => all.find(m => m.id === x) ?? [])
    if (chosen.length !== picks.length || groups.some(g => g.required && !g.pos_modifiers.some(m => picks.includes(m.id)))) return []
    return [{ key, product_id: id, product_name: p.name, quantity, unit_price: Math.round((Number(p.price) + chosen.reduce((s, m) => s + m.price_adjustment, 0)) * 100) / 100, modifiers: chosen.map(m => ({ id: m.id, name: m.name })) }]
  })
}
