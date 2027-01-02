/**
 * M123 — what a recipe line takes off the shelf, in the unit that shelf is counted in. The one place recipe units are converted. Pure.
 * Stock is counted in pos_products.unit (uom.ts). A carton is the product's own purchase pack; one "each" has the weight or volume written on
 * the product. Nothing is guessed: a line that cannot be converted says why, in words for the recipe page.
 */
import { packConversion, type ProductUnitInfo } from './uom'

type Kind = 'mass' | 'volume' | 'each' | 'carton'
const UNITS: Record<string, { kind: Kind; size: number }> = {
  g: { kind: 'mass', size: 1 }, kg: { kind: 'mass', size: 1000 }, ml: { kind: 'volume', size: 1 }, l: { kind: 'volume', size: 1000 },
  // Australian metric spoons and cup.
  tsp: { kind: 'volume', size: 5 }, tbsp: { kind: 'volume', size: 20 }, cup: { kind: 'volume', size: 250 },
  each: { kind: 'each', size: 1 }, carton: { kind: 'carton', size: 1 },
}
const ALSO: Record<string, string> = { gram: 'g', grams: 'g', gm: 'g', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', mls: 'ml', millilitre: 'ml', millilitres: 'ml', litre: 'l', litres: 'l', liter: 'l', ltr: 'l', ea: 'each', unit: 'each', units: 'each', item: 'each', piece: 'each', pieces: 'each', pcs: 'each', case: 'carton', box: 'carton', ctn: 'carton', cartons: 'carton', cases: 'carton' }
/** What the recipe editors offer. 'slice' is kept for recipes that have it; it cannot be taken off stock. */
export const RECIPE_UNITS = ['g', 'kg', 'ml', 'L', 'each', 'carton', 'tsp', 'tbsp', 'cup', 'slice']
export const unitKey = (u: string | null | undefined): string | null => { const k = String(u ?? '').trim().toLowerCase(), v = ALSO[k] ?? k; return Object.hasOwn(UNITS, v) ? v : null }

export interface StockItem extends ProductUnitInfo { weight?: number | string | null; weight_unit?: string | null; volume?: number | string | null; volume_unit?: string | null }
export type Taken = { ok: true; amount: number } | { ok: false; why: string }
/** The smallest step the stock columns hold once they take fractions (docs/aria/ddl-pack/20). */
export const STEP = 0.001

/** How big one of this item is, in g or ml. */
function oneIs(p: StockItem, kind: 'mass' | 'volume'): number | null {
  const n = Number(kind === 'mass' ? p.weight : p.volume), u = unitKey(kind === 'mass' ? p.weight_unit : p.volume_unit)
  return Number.isFinite(n) && n > 0 && u && UNITS[u].kind === kind ? n * UNITS[u].size : null
}

export function toStockUnits(quantity: number, unit: string | null | undefined, p: StockItem): Taken {
  const name = p.name || 'This item', from = unitKey(unit), base = unitKey(p.unit), no = (why: string): Taken => ({ ok: false, why })
  if (!Number.isFinite(quantity) || quantity <= 0) return no('The amount is missing.')
  if (!from) return no(`"${unit || 'No unit'}" cannot be measured off stock. Pick g, kg, ml, L, each or carton.`)
  if (!base) return no(`${name} has no stock unit that can be measured. Set what it is counted in on its product page.`)
  const a = UNITS[from], b = UNITS[base]
  let amount: number | null = null
  if (a.kind === b.kind) amount = quantity * a.size / b.size
  else if (a.kind === 'carton') {
    const pack = packConversion(p)
    if (!pack.ok || unitKey(pack.pack_unit) !== 'carton') return no(`How many are in a carton of ${name} is not on its product page.`)
    amount = quantity * pack.factor
  } else if (b.kind === 'carton') {
    return no(`${name} is counted in whole cartons. Count it in each, kg or L to take part of one.`)
  } else if (b.kind === 'each' && a.kind !== 'each') {
    const one = oneIs(p, a.kind)
    if (!one) return no(`${name} is counted one by one, and the ${a.kind === 'mass' ? 'weight' : 'volume'} of one is not on its product page.`)
    amount = quantity * a.size / one
  } else if (a.kind === 'each' && (b.kind === 'mass' || b.kind === 'volume')) {
    const one = oneIs(p, b.kind)
    if (!one) return no(`${name} is counted in ${p.unit}, and the ${b.kind === 'mass' ? 'weight' : 'volume'} of one is not on its product page.`)
    amount = quantity * one / b.size
  }
  if (amount === null) return no(`${name} is counted in ${p.unit}. A weight cannot be turned into a volume without guessing.`)
  const rounded = Math.round(amount / STEP) * STEP
  if (rounded < STEP) return no(`This is too little to count off ${name}. Count it in ${a.kind === 'volume' ? 'ml' : 'g'} instead.`)
  return { ok: true, amount: +rounded.toFixed(3) }
}

export interface RecipeLine { product_id: string | null; ingredient_name?: string | null; quantity: number | string; unit: string | null; wastage_pct?: number | string | null }
export interface RecipeForStock { product_id: string | null; linked_product_id: string | null; serves: number | string | null; recipe_ingredients: RecipeLine[] | null }
/** What a set of sold items takes, per ingredient. Added up before rounding. Problems never stop anything: that line takes nothing and is named. */
export function ingredientsFor(sold: Array<{ product_id: string; quantity: number }>, recipes: RecipeForStock[], items: Map<string, StockItem>): { take: Map<string, number>; problems: string[] } {
  const take = new Map<string, number>(), problems: string[] = [], want = new Map<string, { item: StockItem; unit: string | null; quantity: number }>()
  for (const s of sold) {
    const r = recipes.find(x => x.product_id === s.product_id) ?? recipes.find(x => x.linked_product_id === s.product_id)
    for (const l of r?.recipe_ingredients ?? []) {
      const item = l.product_id ? items.get(l.product_id) : undefined
      if (!item || !l.product_id) continue
      const k = `${l.product_id}|${unitKey(l.unit) ?? l.unit}`, had = want.get(k)
      const quantity = Number(l.quantity) * s.quantity / (Number(r!.serves) || 1) * (1 + (Number(l.wastage_pct) || 0) / 100)
      want.set(k, { item, unit: l.unit, quantity: (had?.quantity ?? 0) + quantity })
    }
  }
  for (const [k, w] of want) {
    const id = k.split('|')[0], t = toStockUnits(w.quantity, w.unit, w.item)
    if (t.ok) take.set(id, +((take.get(id) ?? 0) + t.amount).toFixed(3)); else problems.push(t.why)
  }
  return { take, problems }
}
