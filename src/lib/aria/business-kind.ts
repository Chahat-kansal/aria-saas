/**
 * KIND-1 — what Aria is told about the KIND of business it is working for.
 *
 * Before this the main Ask prompt, the council and the till chat were handed one word ("cafe", "liquor"),
 * and a business saved as grocery, clothing, gift, pharmacy, electronics or beauty got "apply general
 * small business knowledge". So Aria could tell a bottle shop to use its kitchen screen, and talk to a
 * café about "SKUs on the shelf".
 *
 * The type itself comes from the one list the POS reads (lib/industry/business-type.ts), so Aria and the
 * till can never disagree about what the business is or what is switched on.
 *
 * RULE 19 — these are FACTS about how the business trades and what is in use, not prohibitions.
 * GROUNDING-TEETH — there is not one dollar or percentage figure in here, on purpose. A margin range
 * written into a prompt comes back out as if it were this owner's number.
 *
 * Pure: safe in a route, a client component or a test.
 */
import {
  BUSINESS_TYPES, BUSINESS_TYPE_INFO, POS_FEATURES, POS_FEATURE_KEYS, businessType, featureOn, isTypeMissing,
  readFeatureChoices, type BusinessType,
} from '@/lib/industry/business-type'

interface HowItRuns { trades: string; lookFirst: string; words: string }

export const HOW_IT_RUNS: Record<BusinessType, HowItRuns> = {
  cafe: {
    trades: 'Makes drinks and food to order. Trade leans on the morning coffee rush and lunch, and moves with the weather and the day of the week.',
    lookFirst: 'the morning rush, food sold with a coffee, milk and baked-goods waste, speed at the counter, and how tables turn when table service is on',
    words: 'menu, items, orders, dockets and covers (not range, lines or SKUs)',
  },
  restaurant: {
    trades: 'Seats guests and cooks to order, mostly in lunch and dinner services.',
    lookFirst: 'covers, how often tables turn, spend per head, kitchen labour against food sales, and which dishes sell against which ones earn',
    words: 'menu, dishes, courses, covers and service (not range, lines or SKUs)',
  },
  bakery: {
    trades: 'Bakes ahead each morning and sells until it runs out. What is left at close is waste or a markdown.',
    lookFirst: 'what was made against what sold, items that sell out before close, end-of-day markdowns, and waste by item',
    words: 'bakes, batches, items and the counter',
  },
  liquor: {
    trades: 'Sells sealed drinks off the shelf and out of the fridge to take away. There is no kitchen and there are no tables. Alcohol can only be sold to someone aged 18 or over.',
    lookFirst: 'late-week and holiday trade, cash sitting in slow lines, single against case pricing, fridge space, and ID checks',
    words: 'range, lines, bottles, cases and shelf (not menu, dishes or covers)',
  },
  convenience: {
    trades: 'Sells a wide mix of everyday goods in small, quick baskets over long hours.',
    lookFirst: 'the fastest sellers never running out, drinks and snacks, use-by dates on chilled and fresh goods, and stock that goes missing',
    words: 'range, lines, shelf and basket',
  },
  grocery: {
    trades: 'Sells food and household goods, some of it by weight, with fresh produce that spoils.',
    lookFirst: 'fresh waste and use-by dates, items sold by weight, gaps on the shelf, and basket size',
    words: 'range, lines, produce, shelf and basket',
  },
  clothing: {
    trades: 'Sells items that come in sizes and colours, in seasons.',
    lookFirst: 'which sizes and colours sell through, what is left when a season ends, returns and exchanges, and laybys',
    words: 'range, styles, sizes, colours and season',
  },
  gift: {
    trades: 'Sells gifts and homewares, with trade that peaks around occasions.',
    lookFirst: 'the run-up to Christmas and other gift occasions, gift cards, and stock left over after each one',
    words: 'range, lines and season',
  },
  pharmacy: {
    trades: 'Sells health and beauty goods off the shelf. Aria looks after the shop front only: prescriptions, dispensing and advice on medicines belong to the pharmacist.',
    lookFirst: 'use-by dates, gaps on the shelf, and which front-of-shop lines sell',
    words: 'range, lines and front of shop',
  },
  electronics: {
    trades: 'Sells higher-priced items, often tracked by serial number, with accessories sold alongside.',
    lookFirst: 'accessories sold with each main item, returns and warranty claims, cash tied up in dear stock, and laybys',
    words: 'range, models, serial numbers and accessories',
  },
  beauty: {
    trades: 'Sells services by appointment and products off the shelf.',
    lookFirst: 'clients rebooking, products sold with a service, and empty appointment slots',
    words: 'services, appointments, clients and retail products',
  },
  retail: {
    trades: 'Sells goods off the shelf.',
    lookFirst: 'best sellers staying in stock, slow stock tying up cash and shelf space, basket size, and seasonal peaks',
    words: 'range, lines, shelf and basket',
  },
}

export interface KindOfBusiness {
  type: BusinessType
  /** "a bottle shop" */
  is: string
  /** True when the owner has not picked a type and Aria is treating it as general retail. */
  type_not_picked: boolean
  how_it_trades: string
  look_at_first: string
  its_words: string
  /** Feature labels in use at the till: the type's defaults with the owner's own switches applied. */
  switched_on: string[]
  /** Feature labels that exist but are not in use here. */
  not_in_use: string[]
}

export const WHERE_TO_SWITCH = 'POS > Settings > Business type'

type Biz = { industry?: string | null; industry_subtype?: string | null; enterprise_policies?: unknown } | null | undefined

/** The one reading of what Aria should know about this kind of business. Never fails. */
export function kindOfBusiness(biz: Biz): KindOfBusiness {
  const type = businessType(biz?.industry, biz?.industry_subtype)
  const info = BUSINESS_TYPE_INFO[type], how = HOW_IT_RUNS[type], choices = readFeatureChoices(biz?.enterprise_policies)
  const on: string[] = [], off: string[] = []
  for (const f of POS_FEATURE_KEYS) (featureOn(type, f, choices) ? on : off).push(POS_FEATURES[f].label)
  return {
    type, is: info.phrase, type_not_picked: isTypeMissing(biz?.industry),
    how_it_trades: how.trades, look_at_first: how.lookFirst, its_words: how.words, switched_on: on, not_in_use: off,
  }
}

/**
 * The same facts as a block for a system prompt. `tillSwitches: false` leaves out what is in use at the
 * till: a caller that only has the industry word cannot know the owner's own switches, and a default
 * stated as a fact would be wrong for every owner who changed one.
 */
export function kindBrief(biz: Biz, opts: { tillSwitches?: boolean } = {}): string {
  const k = kindOfBusiness(biz)
  const lines = [
    '## What kind of business this is',
    k.type_not_picked
      ? `- The owner has not picked a business type, so Aria and the till treat it as ${k.is}. It can be set under ${WHERE_TO_SWITCH}.`
      : `- It is ${k.is}.`,
    `- How it trades: ${k.how_it_trades}`,
    `- Look at first: ${k.look_at_first}.`,
    `- Its words: ${k.its_words}.`,
  ]
  if (opts.tillSwitches === false) return lines.join('\n')
  lines.push(`- In use at the till: ${k.switched_on.length ? k.switched_on.join(', ') : 'none of the optional features'}.`)
  if (k.not_in_use.length) lines.push(`- Not in use here: ${k.not_in_use.join(', ')}. The owner can switch any of these on under ${WHERE_TO_SWITCH}, so when one would help, say it can be switched on there.`)
  return lines.join('\n')
}

/** The block for a prompt that is only handed the industry word (the 26 single-purpose routes). */
export function kindBriefForWord(industry: string | null | undefined): string {
  return kindBrief({ industry }, { tillSwitches: false })
}

/** Whether the word is a type the POS knows, or older wording that resolves to one ("Bottle shop", "Coffee shop"). */
export function isKnownKind(industry: string | null | undefined): boolean {
  const s = String(industry ?? '').toLowerCase().trim()
  if (!s) return false
  return (BUSINESS_TYPES as readonly string[]).includes(s) || businessType(s) !== 'retail'
}

/**
 * For lists written before the type list existed, which only know "cafe" and "retail": a food venue reads
 * as cafe, a shop as retail. Anything that is not a POS type (a gym, a tradie) is returned unchanged.
 */
export function kindClass(industry: string | null | undefined): string {
  const s = String(industry ?? '').toLowerCase().trim()
  if (!(BUSINESS_TYPES as readonly string[]).includes(s)) return s
  return BUSINESS_TYPE_INFO[s as BusinessType].food ? 'cafe' : 'retail'
}
