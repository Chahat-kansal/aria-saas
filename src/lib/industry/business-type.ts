/**
 * POS-1 — ONE list of the kinds of business the POS serves: what each is called, how its till starts, and
 * what is switched on for it by default.
 *
 * Before this the type was read from ten separate lists that disagreed: a bottle shop saved as 'liquor' got
 * the general retail product form (one list wanted retail + a subtype), the till started as a bottle shop
 * for a business with no type while everything else called it retail, options were refused to every venue
 * that was not a café, and two sign-up screens offered choices the database refuses.
 *
 * THE TYPE SETS DEFAULTS. IT NEVER LOCKS: featureOn() lets the owner's own choice win, either way.
 * A business with no type is general retail everywhere, and is asked once (components/pos/BusinessTypeAsk).
 *
 * Pure data and pure functions: safe to import from a client component, a route or a test.
 */

/** What businesses.industry accepts: businesses_industry_check, read from the live database on 23 Dec 2026. */
export const STORED_INDUSTRIES = [
  'retail', 'cafe', 'restaurant', 'tradie', 'realestate', 'salon', 'visa', 'gym', 'professional', 'warehouse',
  'bakery', 'liquor', 'convenience', 'grocery', 'clothing', 'gift', 'pharmacy', 'electronics', 'beauty', 'other',
] as const
export type StoredIndustry = (typeof STORED_INDUSTRIES)[number]

/** The kinds the POS knows. 'retail' is general retail: it is also what 'other', a missing type and a service business get. */
export const BUSINESS_TYPES = ['cafe', 'restaurant', 'bakery', 'liquor', 'convenience', 'grocery', 'clothing', 'gift', 'pharmacy', 'electronics', 'beauty', 'retail'] as const
export type BusinessType = (typeof BUSINESS_TYPES)[number]
export const GENERAL_RETAIL: BusinessType = 'retail'

/** Everything a type can switch on. The label is what the owner reads on the Business Type page. */
export const POS_FEATURES = {
  tables:         { label: 'Table service', about: 'Dine in or takeaway, table numbers and the floor plan on the till.' },
  kitchen:        { label: 'Kitchen screen', about: 'Orders go to the kitchen screen and its stations.' },
  modifiers:      { label: 'Options and extras', about: 'Sizes, milks and add-ons asked for when an item is rung up.' },
  recipes:        { label: 'Recipes and costing', about: 'What each item is made of and what it costs to make.' },
  production:     { label: 'Production plan', about: 'What to make today.' },
  split_groups:   { label: 'Split groups', about: 'Groups that share a bill.' },
  sale_keys:      { label: 'Sale keys', about: 'Your own buttons on the till.' },
  surcharging:    { label: 'Surcharges', about: 'Weekend, public holiday and card surcharges.' },
  waste:          { label: 'Waste log', about: 'Record what was thrown out and why.' },
  expiry:         { label: 'Expiry tracking', about: 'Use-by dates, and what is about to go out of date.' },
  eod_markdown:   { label: 'End-of-day markdown', about: 'Take a set amount off late in the day.' },
  laybys:         { label: 'Laybys', about: 'Hold goods for a customer who pays in parts.' },
  shelf_tickets:  { label: 'Shelf tickets', about: 'Print price tickets for the shelf.' },
  future_prices:  { label: 'Future prices', about: 'Set a price now that starts on a later date.' },
  mobile_scanner: { label: 'Phone scanner', about: 'Scan and sell from a phone.' },
  fitting_room:   { label: 'Fitting rooms', about: 'Track what is in each fitting room.' },
  age_check:      { label: '18+ on new items', about: 'A new item starts as 18+, so the till asks for ID. You can untick it on any item.' },
} as const
export type PosFeature = keyof typeof POS_FEATURES
export const POS_FEATURE_KEYS = Object.keys(POS_FEATURES) as PosFeature[]
/** The owner's own choices, by feature. Kept in businesses.enterprise_policies.pos_features. */
export type FeatureChoices = Partial<Record<PosFeature, boolean>>

type Layout = 'grid' | 'shelf' | 'carousel' | 'masonry' | 'search-first'
export interface BusinessTypeInfo {
  key: BusinessType
  /** Short name, on the business switcher. */
  label: string
  /** On a list to choose from. */
  pick: string
  /** In a sentence: "a bottle shop". */
  phrase: string
  about: string
  icon: string; accent: string; tint: string; mode: string
  /** A venue that makes food to order. */
  food: boolean
  /** How the till lays out its items until the owner picks another way. */
  layout: Layout
  /** Switched on by default. */
  on: readonly PosFeature[]
}

const FOOD = ['tables', 'kitchen', 'modifiers', 'recipes', 'production', 'split_groups', 'sale_keys', 'surcharging', 'waste', 'expiry'] as const
const SHELF = ['shelf_tickets', 'mobile_scanner'] as const
const FRESH = ['waste', 'expiry', 'future_prices'] as const

export const BUSINESS_TYPE_INFO: Record<BusinessType, BusinessTypeInfo> = {
  cafe:        { key: 'cafe',        label: 'Cafe',        pick: 'Café / Coffee shop',       phrase: 'a café',              about: 'Options, kitchen screen, table service', icon: '\u2615',     accent: '#8B5E34', tint: 'rgba(139,94,52,0.10)',  mode: 'Modifiers, sizes & KDS',      food: true,  layout: 'search-first', on: [...FOOD, 'eod_markdown'] },
  restaurant:  { key: 'restaurant',  label: 'Restaurant',  pick: 'Restaurant',               phrase: 'a restaurant',        about: 'Full-service dining with course tracking', icon: '\u{1F37D}', accent: '#9B3D3D', tint: 'rgba(155,61,61,0.10)',  mode: 'Tables, courses & KDS',       food: true,  layout: 'search-first', on: [...FOOD] },
  bakery:      { key: 'bakery',      label: 'Bakery',      pick: 'Bakery / Patisserie',      phrase: 'a bakery',            about: 'Recipes, daily production, expiry tracking', icon: '\u{1F950}', accent: '#C08552', tint: 'rgba(192,133,82,0.10)', mode: 'Modifiers & fresh batches',   food: true,  layout: 'shelf',        on: [...FOOD, 'eod_markdown'] },
  liquor:      { key: 'liquor',      label: 'Liquor',      pick: 'Liquor / Bottle shop',     phrase: 'a bottle shop',       about: 'Age check, scan and sell',                icon: '\u{1F377}', accent: '#6B2737', tint: 'rgba(107,39,55,0.10)',  mode: 'Age-checked scan & sell',     food: false, layout: 'grid',         on: [...SHELF, 'laybys', 'future_prices', 'age_check'] },
  convenience: { key: 'convenience', label: 'Convenience', pick: 'Convenience store',        phrase: 'a convenience store', about: 'Fast checkout, varied product mix',       icon: '\u{1F3EA}', accent: '#2F6B4F', tint: 'rgba(47,107,79,0.10)',  mode: 'Fast scan & sell',            food: false, layout: 'grid',         on: [...SHELF, ...FRESH, 'eod_markdown'] },
  grocery:     { key: 'grocery',     label: 'Grocery',     pick: 'Grocery / Supermarket',    phrase: 'a grocery shop',      about: 'Weight-based items, fresh produce',       icon: '\u{1F6D2}', accent: '#3B7A57', tint: 'rgba(59,122,87,0.10)',  mode: 'Weigh, scan & sell',          food: false, layout: 'grid',         on: [...SHELF, ...FRESH, 'eod_markdown'] },
  clothing:    { key: 'clothing',    label: 'Clothing',    pick: 'Clothing / Footwear',      phrase: 'a clothing shop',     about: 'Size & colour variants, fitting rooms',   icon: '\u{1F455}', accent: '#3D5A80', tint: 'rgba(61,90,128,0.10)',  mode: 'Size, colour & fitting room', food: false, layout: 'grid',         on: [...SHELF, 'laybys', 'fitting_room'] },
  gift:        { key: 'gift',        label: 'Gift',        pick: 'Gift / Homewares',         phrase: 'a gift shop',         about: 'Gift cards, seasonal inventory',          icon: '\u{1F381}', accent: '#A14A76', tint: 'rgba(161,74,118,0.10)', mode: 'Scan, gift-wrap & sell',      food: false, layout: 'grid',         on: [...SHELF, 'laybys'] },
  pharmacy:    { key: 'pharmacy',    label: 'Pharmacy',    pick: 'Pharmacy / Chemist',       phrase: 'a pharmacy',          about: 'Expiry tracking, waste log',              icon: '\u{1F48A}', accent: '#2C6E8F', tint: 'rgba(44,110,143,0.10)', mode: 'Script-checked scan & sell',  food: false, layout: 'grid',         on: [...SHELF, ...FRESH] },
  electronics: { key: 'electronics', label: 'Electronics', pick: 'Electronics / Phone shop', phrase: 'an electronics shop', about: 'Serial number tracking, high-value items', icon: '\u{1F4F1}', accent: '#41506B', tint: 'rgba(65,80,107,0.10)',  mode: 'Serial-tracked scan & sell',  food: false, layout: 'grid',         on: [...SHELF, 'laybys'] },
  beauty:      { key: 'beauty',      label: 'Beauty',      pick: 'Beauty / Salon',           phrase: 'a salon',             about: 'Appointments, services, products',        icon: '\u{1F484}', accent: '#B5547F', tint: 'rgba(181,84,127,0.10)', mode: 'Services & retail',           food: false, layout: 'grid',         on: ['fitting_room'] },
  retail:      { key: 'retail',      label: 'Retail',      pick: 'Other retail',             phrase: 'a retail shop',       about: 'General retail. Every feature can be switched on.', icon: '\u{1F3EA}', accent: '#2D5240', tint: 'rgba(45,82,64,0.10)', mode: 'Scan & sell',              food: false, layout: 'grid',         on: [...SHELF, 'laybys'] },
}

/** For a list to choose from, the types Aria is built for first. */
export const TYPE_CHOICES: BusinessTypeInfo[] = BUSINESS_TYPES.map(t => BUSINESS_TYPE_INFO[t])

const isType = (s: string): s is BusinessType => (BUSINESS_TYPES as readonly string[]).includes(s)
const SUBTYPE: Record<string, BusinessType> = { liquor: 'liquor', grocery: 'grocery', convenience: 'convenience', fashion: 'clothing', clothing: 'clothing' }
/** Words older screens saved before the database had a list. Order matters: first match wins. */
const WORDS: Array<[RegExp, BusinessType]> = [
  [/caf[eé]|coffee/, 'cafe'], [/restaurant|dining/, 'restaurant'], [/bakery|pastry|patisserie/, 'bakery'],
  [/liquor|bottle|alcohol/, 'liquor'], [/convenience|mini/, 'convenience'], [/grocery|supermarket/, 'grocery'],
  [/clothing|apparel|fashion|footwear/, 'clothing'], [/gift|homeware|florist/, 'gift'], [/pharmacy|chemist/, 'pharmacy'],
  [/electronic|phone|computer/, 'electronics'], [/beauty|salon|hair/, 'beauty'],
]

export const isTypeMissing = (industry: string | null | undefined): boolean => !String(industry ?? '').trim()

/** The one reading of what kind of business this is. Never fails: no type, or one the POS has no defaults for, is general retail. */
export function businessType(industry?: string | null, subtype?: string | null): BusinessType {
  const s = String(industry ?? '').toLowerCase().trim()
  if (!s || s === 'retail' || s === 'other') return SUBTYPE[String(subtype ?? '').toLowerCase().trim()] ?? GENERAL_RETAIL
  if (isType(s)) return s
  if ((STORED_INDUSTRIES as readonly string[]).includes(s)) return s === 'salon' ? 'beauty' : GENERAL_RETAIL
  return WORDS.find(([w]) => w.test(s))?.[1] ?? GENERAL_RETAIL
}
export const typeInfo = (industry?: string | null, subtype?: string | null): BusinessTypeInfo => BUSINESS_TYPE_INFO[businessType(industry, subtype)]
export const servesFoodByDefault = (industry?: string | null, subtype?: string | null): boolean => typeInfo(industry, subtype).food

/** Reads the owner's choices from whatever was stored. Anything that is not a plain yes or no for a known feature is ignored. */
export function readFeatureChoices(policies: unknown): FeatureChoices {
  const raw = (policies && typeof policies === 'object' ? (policies as { pos_features?: unknown }).pos_features : null)
  const out: FeatureChoices = {}
  if (raw && typeof raw === 'object') for (const k of POS_FEATURE_KEYS) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'boolean') out[k] = v }
  return out
}

/** Is it on for this business? The owner's choice wins; with none, the type's default. */
export function featureOn(type: BusinessType, feature: PosFeature, choices?: FeatureChoices | null): boolean {
  const own = choices?.[feature]
  return typeof own === 'boolean' ? own : BUSINESS_TYPE_INFO[type].on.includes(feature)
}
/** The till shows its food-venue parts (order type, tables, options, kitchen tracker) when any of the three is on. */
export const tillServesFood = (type: BusinessType, choices?: FeatureChoices | null): boolean =>
  featureOn(type, 'tables', choices) || featureOn(type, 'kitchen', choices) || featureOn(type, 'modifiers', choices)

/** Choices sign-up offers a service business. None is a value the database accepts, so each is saved as one that is. */
const SERVICE_CHOICES: Record<string, StoredIndustry> = {
  'swim school': 'professional', 'childcare / kindergarten': 'professional', 'clinic / allied health': 'professional',
  tutoring: 'professional', 'fitness / studio': 'gym', 'services other': 'professional',
}

/**
 * What to save for a choice made on any screen: always a value the database accepts, or null when nothing
 * was chosen. `changed` says the owner's own words differ from what is saved, so the caller can keep them.
 */
export function storedIndustryFor(choice: unknown): { industry: StoredIndustry | null; changed: boolean } {
  const said = typeof choice === 'string' ? choice.trim() : ''
  if (!said) return { industry: null, changed: false }
  const s = said.toLowerCase()
  if ((STORED_INDUSTRIES as readonly string[]).includes(s)) return { industry: s as StoredIndustry, changed: false }
  return { industry: SERVICE_CHOICES[s] ?? businessType(s), changed: true }
}
