/**
 * CX-APP-2 — what a drink looks like, from its own name and the options chosen. PURE, no model, no guess about a
 * recipe: it is a picture of "iced latte, oat, two shots", drawn from those words. null = not a drink we can draw,
 * and the item's own photo is shown instead.
 */
export interface CupLayer { key: string; label: string; colour: string; /** Share of the cup, 0 to 1. */ h: number }
export interface DrinkLook { layers: CupLayer[]; ice: boolean; foam: string | null; steam: boolean; straw: boolean; dust: string | null; /** 0.74 to 1 */ scale: number }

const MILKS: Array<[RegExp, string, string]> = [
  [/\boat\b/i, '#ecdcc0', 'Oat milk'], [/\balmond\b/i, '#f1e6d6', 'Almond milk'], [/\bsoy\b/i, '#efe3c4', 'Soy milk'], [/\bcoconut\b/i, '#fbf8f1', 'Coconut milk'],
  [/\bmacadamia\b/i, '#f3e7cf', 'Macadamia milk'], [/\bskim\b/i, '#f6f4ee', 'Skim milk'], [/\blactose/i, '#f7f0e2', 'Lactose-free milk'], [/\b(whole|full cream) milk\b|\bwhole\b/i, '#f7eedd', 'Milk'],
]
const SYRUPS: Array<[RegExp, string, string]> = [
  [/\bvanilla\b/i, '#e3b866', 'Vanilla syrup'], [/\bcaramel\b/i, '#b9651b', 'Caramel'], [/\bhazelnut\b/i, '#9a5b2c', 'Hazelnut syrup'], [/\bchoc|mocha\b/i, '#3b1d10', 'Chocolate'], [/\bhoney\b/i, '#dd9a26', 'Honey'],
]
/** Drinks poured as one colour. */
const SOLID: Array<[RegExp, string, string]> = [
  [/orange juice/i, '#f59a1c', 'Orange'], [/apple juice/i, '#e9b949', 'Apple'], [/juice/i, '#f2a13a', 'Juice'],
  [/acai/i, '#5d1f45', 'Acai'], [/berry/i, '#a92a55', 'Berries'], [/mango/i, '#f6a821', 'Mango'], [/banana/i, '#f1d98b', 'Banana'], [/green/i, '#7fa63a', 'Greens'], [/avocado/i, '#a9bf6a', 'Avocado'],
  [/choc/i, '#6b3f27', 'Chocolate'], [/caramel/i, '#c98a4b', 'Caramel'], [/strawberry/i, '#e88aa0', 'Strawberry'], [/vanilla/i, '#f3e4bf', 'Vanilla'],
]
const TEAS: Array<[RegExp, string]> = [[/sencha|green/i, '#b9b64c'], [/chamomile/i, '#e5bd4e'], [/peppermint|mint/i, '#c9bd63'], [/lemongrass|ginger/i, '#e2c566'], [/chai/i, '#a55a26'], [/.*/, '#b4571f']]
const COFFEE = '#2a130a'
const mix = (a: string, b: string, t: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')
const find = <T extends [RegExp, ...unknown[]]>(list: T[], s: string) => list.find(x => x[0].test(s))

const MILKY = /\b(latte|flat white|cappuccino|mocha|macchiato|piccolo|cortado|dirty chai|matcha|hot choc|iced choc|frapp)/i
const BLACK = /\b(espresso|short black|long black|americano|cold brew|filter|batch brew|ristretto)\b/i
const TEA = /\b(tea|earl grey|english breakfast|chamomile|peppermint|sencha|lemongrass|darjeeling|oolong|rooibos)\b/i
/** Food and packets that carry a drink's name: a photo says it better. */
const NOT_A_DRINK = /\b(cake|cupcake|muffin|cookie|biscuit|croissant|slice|brownie|tart|pie|bread|donut|doughnut|scone|roll|bowl|bar|beans|ground|powder|pods?|capsules?|gift|candle|towel|mug|cup|cheesecake|tiramisu|martini|\d+\s?(g|kg)|bags?|sachets?|syrup)\b/i
const BLENDED = /\b(smoothie|milkshake|thickshake|shake)\b/i

/** `size` is where the chosen size sits among the shop's sizes, 0 to 1. */
export function drinkLook(name: string, options: readonly string[], size = 0.5): DrinkLook | null {
  if (NOT_A_DRINK.test(name)) return null
  const n = name.toLowerCase(), all = options.join(' | ')
  const scale = 0.8 + 0.2 * Math.min(1, Math.max(0, size))
  const iced = /\biced\b|cold brew|frapp/i.test(n) || (/\biced\b/i.test(all) && !/\b(extra )?hot\b/i.test(all))
  const shots = options.filter(o => /\b(extra|double|triple) shot|\bshot\b/i.test(o)).length
  const milk = find(MILKS, all) ?? MILKS[MILKS.length - 1]!
  const syrups = options.map(o => (/syrup|sauce|drizzle|honey/i.test(o) ? find(SYRUPS, o) : undefined)).filter((x): x is [RegExp, string, string] => !!x)
  const sweet: CupLayer[] = syrups.slice(0, 2).map((s, i) => ({ key: 'syrup' + i, label: s[2], colour: s[1], h: 0.05 }))
  const cold = { ice: iced, steam: !iced, straw: iced }

  if (BLENDED.test(n)) {
    const s = find(SOLID, n) ?? [/./, '#e9c9a4', 'Blended'] as [RegExp, string, string]
    const shake = /shake/i.test(n)
    return { layers: [...sweet, { key: 'body', label: s[2], colour: s[1], h: 0.86 }], ice: false, steam: false, straw: true, foam: shake ? '#fff8ea' : null, dust: null, scale }
  }
  if (/juice/i.test(n)) { const s = find(SOLID, n)!; return { layers: [{ key: 'body', label: s[2], colour: s[1], h: 0.86 }], ice: true, steam: false, straw: true, foam: null, dust: null, scale } }
  if (BLACK.test(n)) {
    const small = /espresso|short black|ristretto/i.test(n) && !iced
    return { layers: [...sweet, { key: 'coffee', label: shots ? 'Coffee, ' + (shots + 1) + ' shots' : 'Coffee', colour: COFFEE, h: Math.min(0.9, (small ? 0.34 : 0.78) + shots * 0.07) }], ...cold, straw: iced, foam: iced ? null : '#a8672f', dust: null, scale: small ? 0.7 : scale }
  }
  if (MILKY.test(n) || /affogato/i.test(n)) {
    if (/affogato/i.test(n)) return { layers: [{ key: 'coffee', label: 'Espresso', colour: COFFEE, h: 0.3 + shots * 0.08 }, { key: 'cream', label: 'Ice cream', colour: '#f6e7c6', h: 0.4 }], ice: false, steam: false, straw: false, foam: null, dust: null, scale: 0.78 }
    const flavour: CupLayer | null = /matcha/i.test(n) ? { key: 'base', label: 'Matcha', colour: '#7d9b34', h: 0.26 }
      : /chai/i.test(n) ? { key: 'base', label: 'Spiced chai', colour: '#a4642f', h: 0.26 }
      : /turmeric|golden/i.test(n) ? { key: 'base', label: 'Turmeric', colour: '#dd9a22', h: 0.26 }
      : /choc|mocha/i.test(n) ? { key: 'base', label: 'Chocolate', colour: '#3f2113', h: /mocha/i.test(n) ? 0.12 : 0.24 } : null
    const hasCoffee = !/hot choc|iced choc|chocolate|matcha|turmeric|chai latte/i.test(n) || shots > 0
    const coffee: CupLayer[] = hasCoffee ? [{ key: 'coffee', label: shots ? 'Espresso, ' + (shots + (/hot choc|iced choc|matcha|turmeric|chai latte/i.test(n) ? 0 : 1)) + ' shots' : 'Espresso', colour: COFFEE, h: 0.17 + shots * 0.1 }] : []
    const foam = iced ? null : /cappuccino/i.test(n) ? '#fffaf0' : '#fdf1dd'
    const used = [...sweet, ...(flavour ? [flavour] : []), ...coffee].reduce((t, l) => t + l.h, 0)
    const top = iced ? 0.88 : /cappuccino/i.test(n) ? 0.78 : /macchiato|piccolo|cortado/i.test(n) ? 0.6 : 0.88
    // Milk poured over coffee is not white: it takes the colour of what is under it, more with every shot, and more when hot.
    const under = flavour && !hasCoffee ? flavour.colour : '#9a4f16'
    const body = mix(milk[1], under, Math.min(0.62, (iced ? 0.14 : flavour && !hasCoffee ? 0.5 : 0.36) + shots * 0.1))
    return {
      layers: [...sweet, ...(flavour ? [flavour] : []), ...coffee, { key: 'milk', label: milk[2], colour: body, h: Math.max(0.12, top - used) }],
      ...cold, foam, dust: /cappuccino|choc|mocha/i.test(n) ? '#5a2f1a' : null, scale: /piccolo|cortado|macchiato/i.test(n) && !/long/i.test(n) ? 0.74 : scale,
    }
  }
  if (TEA.test(n)) return { layers: [...sweet, { key: 'tea', label: 'Tea', colour: find(TEAS, n)![1], h: 0.8 }], ...cold, foam: null, dust: null, scale }
  return null
}
/** The colour behind the item: deep, from the drink itself. */
export function sceneColour(look: DrinkLook | null): string {
  const main = look?.layers.reduce((a, b) => (b.h > a.h && b.key !== 'milk' ? b : a.key === 'milk' ? b : a), look.layers[0]!)
  const hex = main?.colour ?? '#7a3a1d', v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const lum = (v[0]! * 0.3 + v[1]! * 0.59 + v[2]! * 0.11) / 255, k = lum > 0.32 ? 0.32 / lum : lum < 0.14 ? 0.2 / Math.max(lum, 0.05) : 1
  return '#' + v.map((c, i) => Math.round(Math.min(150, c * k + (i === 0 ? 14 : 4))).toString(16).padStart(2, '0')).join('')
}
