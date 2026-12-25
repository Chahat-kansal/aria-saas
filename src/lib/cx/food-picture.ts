/**
 * CX-APP-2 — the picture of a build-your-own item, made of the shop's own options and its own description. PURE.
 * The picture is the order: what is switched off is not drawn, and what has no cut-out is listed without a picture,
 * never drawn as something else. null = not an item we can draw honestly, and the photo is shown.
 */
import { FOOD_LIBRARIES, INGREDIENT_PATHS, nameToFoodKey, type IngredientKey } from '@/components/order/ingredients'
import bounds from './cutout-bounds.json'

const BOUNDS = bounds as unknown as Record<string, [number, number, number, number]>
export type FoodKind = 'burger' | 'toastie' | 'wrap' | 'bowl' | 'salad' | 'breakfast'
export interface FoodLayer {
  key: string; label: string; src: string; bounds: [number, number, number, number]
  /** The option it stands for; null when it comes with the item. */
  optionId: string | null
  /** Photographed from above, so it is laid flat in a stack. */
  flat: boolean
  /** How much it lifts what is on top, as a share of the item's width. */
  thick: number
}
export interface FoodPicture { kind: FoodKind; layout: 'stack' | 'plate'; layers: FoodLayer[] }
export interface PictureOption { id: string; name: string }

const THICK: Record<string, number> = {
  'bun-bottom': 0.13, patty: 0.14, cheese: 0.035, bacon: 0.07, tomato: 0.075, lettuce: 0.08, onion: 0.05, pickle: 0.05, sauce: 0.04, 'bun-top': 0,
  'tst-toast': 0.1, 'tst-ham': 0.07, 'tst-cheese': 0.045, 'tst-tomato': 0.07, 'tst-egg': 0.07, 'tst-avocado': 0.08, 'tst-baby-spinach': 0.07, 'tst-spinach': 0.07, 'tst-mushrooms': 0.08,
}
const BURGER_TALL = new Set(['bun-bottom', 'patty', 'cheese', 'bacon', 'tomato', 'lettuce', 'onion', 'pickle', 'sauce', 'bun-top'])
const BURGER_ORDER = ['bun-bottom', 'sauce', 'lettuce', 'patty', 'cheese', 'bacon', 'tst-egg', 'tst-avocado', 'tomato', 'onion', 'pickle', 'tst-mushrooms', 'bun-top']
const BURGER_WORDS: Array<[RegExp, IngredientKey]> = [
  [/bacon/i, 'bacon'], [/cheese|cheddar/i, 'cheese'], [/tomato(?! (sauce|relish))/i, 'tomato'], [/lettuce|cos\b|rocket/i, 'lettuce'], [/\bonions?\b/i, 'onion'], [/pickle|gherkin/i, 'pickle'],
  [/sauce|aioli|mayo|relish/i, 'sauce'], [/\bavo(cado)?\b/i, 'tst-avocado'], [/\begg\b/i, 'tst-egg'], [/mushroom/i, 'tst-mushrooms'],
]
const NICE: Partial<Record<IngredientKey, string>> = {
  'bun-top': 'Bun', 'bun-bottom': 'Bun', patty: 'Beef patty', cheese: 'Cheese', bacon: 'Bacon', tomato: 'Tomato', lettuce: 'Lettuce', onion: 'Onion', pickle: 'Pickles', sauce: 'Sauce',
  'tst-toast': 'Toast', 'tst-avocado': 'Avocado', 'tst-egg': 'Egg', 'tst-mushrooms': 'Mushrooms', 'wrap-wrap': 'Wrap', 'salad-lettuce': 'Lettuce', 'brekky-yoghurt': 'Yoghurt', 'brekky-acai': 'Acai', 'brekky-bircher': 'Bircher muesli', 'ckd-toast': 'Toast',
}
const niceName = (k: IngredientKey) => NICE[k] ?? k.replace(/^(tst|ckd|brekky|salad|wrap)-/, '').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())

export function foodKind(itemName: string, groupNames: readonly string[]): FoodKind | null {
  for (const s of [itemName, ...groupNames]) {
    if (/burger/i.test(s)) return /chicken|veg|vege|fish|plant|lamb|pork|falafel|mushroom|halloumi/i.test(itemName) ? null : 'burger' // no cut-out for those patties
    if (/salad/i.test(s)) return 'salad'
    if (/wrap/i.test(s)) return 'wrap'
    if (/toastie|toasted sandwich|sandwich|toast\b/i.test(s)) return 'toastie'
    if (/smoothie|shake/i.test(s)) return null
    if (/\bbowl\b|muesli|granola/i.test(s)) return /poke|rice|ramen|noodle|soup|burrito|nourish/i.test(itemName) ? null : 'bowl'
    if (/breakfast|brekky|benedict/i.test(s)) return 'breakfast'
  }
  return null
}

const layer = (k: IngredientKey, label: string, optionId: string | null, n: number): FoodLayer | null => {
  const b = BOUNDS[k], src = INGREDIENT_PATHS[k]
  return b && src ? { key: (optionId ?? 'with') + ':' + k + ':' + n, label, src, bounds: b, optionId, flat: !BURGER_TALL.has(k), thick: THICK[k] ?? 0.07 } : null
}
/** The cut-out for one option, for its row in the list; null when there is none. */
export function optionPicture(kind: FoodKind | null, name: string): { src: string; bounds: [number, number, number, number] } | null {
  const k = kind ? keyFor(kind, name) : null, b = k ? BOUNDS[k] : undefined
  return k && b ? { src: INGREDIENT_PATHS[k], bounds: b } : null
}
function keyFor(kind: FoodKind, name: string): IngredientKey | null {
  if (kind === 'burger') return BURGER_WORDS.find(w => w[0].test(name))?.[1] ?? null
  const lib = FOOD_LIBRARIES[kind]!
  return nameToFoodKey(' ' + name, lib.items.concat(lib.base))
}

export function foodPicture(item: { name: string; description?: string | null }, groupNames: readonly string[], chosen: readonly PictureOption[], allOptions: readonly PictureOption[]): FoodPicture | null {
  const kind = foodKind(item.name, groupNames)
  if (!kind) return null
  // Nothing to build with these cut-outs: a drawing of only a base would claim less than the item is.
  if (!allOptions.some(o => keyFor(kind, o.name))) return null
  const described = (item.description ?? '').split(/[,;+&.]|\band\b|\bwith\b/i).map(s => s.trim()).filter(Boolean)
  const comesWith = new Set<IngredientKey>()
  for (const w of described) {
    if (kind === 'burger' && /\bsalad\b/i.test(w)) { comesWith.add('lettuce'); comesWith.add('tomato'); continue }
    const k = keyFor(kind, w)
    // An option the customer can switch off is drawn from the switch, not from the words.
    if (k && !allOptions.some(o => keyFor(kind, o.name) === k && !/extra/i.test(o.name) && kind !== 'burger' && kind !== 'toastie')) comesWith.add(k)
  }
  const extras = chosen.map(o => ({ o, k: keyFor(kind, o.name) })).filter((x): x is { o: PictureOption; k: IngredientKey } => !!x.k)
  const out: FoodLayer[] = []
  const add = (k: IngredientKey, label: string, id: string | null) => { const l = layer(k, label, id, out.length); if (l) out.push(l) }

  if (kind === 'burger') {
    add('bun-bottom', 'Bun', null)
    for (const k of BURGER_ORDER.slice(1, -1) as IngredientKey[]) {
      if (k === 'patty' || comesWith.has(k)) add(k, niceName(k), null)
      for (const e of extras) if (e.k === k) add(k, e.o.name, e.o.id)
    }
    add('bun-top', 'Bun', null)
    return { kind, layout: 'stack', layers: out.map((l, i) => ({ ...l, key: l.optionId ?? l.label + (i === out.length - 1 ? '-top' : '') })) }
  }
  const lib = FOOD_LIBRARIES[kind]!
  const base: IngredientKey = kind === 'bowl' && /acai/i.test(item.name) ? 'brekky-acai' : kind === 'bowl' && /bircher|muesli/i.test(item.name) ? 'brekky-bircher' : lib.base
  add(base, niceName(base), null)
  for (const k of comesWith) if (k !== base && !extras.some(e => e.k === k)) add(k, niceName(k), null)
  for (const e of extras) if (e.k !== base) add(e.k, e.o.name, e.o.id)
  if (kind === 'toastie' && !/toast$/i.test(item.name)) add(base, niceName(base), null)
  return { kind, layout: kind === 'toastie' ? 'stack' : 'plate', layers: out.map((l, i) => ({ ...l, key: l.optionId ?? l.label + (i > 0 && l.label === out[0]!.label ? '-top' : '') })) }
}
