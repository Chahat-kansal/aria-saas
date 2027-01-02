/**
 * CX-APP-2 — what a shop decides about its customer app, as one document. PURE (the reads are in app-settings.ts).
 * Everything here is the owner's own choice; anything unreadable falls back to "off", never to "on".
 */
export interface HomeSlide { product_id: string; headline: string; line: string; colour: string }
export interface CxApp {
  home: { on: boolean; season: string; slides: HomeSlide[] }
  /** What a layer or ingredient is, in the owner's words: product id -> option or layer name (lower case) -> note. */
  notes: Record<string, Record<string, string>>
  /** Option id -> the shop's date it ran out on. It comes back by itself the next day. */
  out: Record<string, string>
  /** One card per `every` visits. `rewards` are the shop's own points rewards, used in this order for everyone. */
  card: { on: boolean; every: number; rewards: string[]; since: string | null }
  gifts: { on: boolean; amounts: number[] }
  /** M97f — show this shop in the apps of listed shops near it, and them in this one. */
  nearby: { on: boolean }
  /** M194 — "busier than usual" on the community page. */
  pulse: { on: boolean }
}
export const SLIDE_COLOURS = ['#7a3a1d', '#2d5240', '#b3541e', '#8c2f39', '#c98a1b', '#3d4f7c', '#5b3a6e', '#1f1b16'] as const
export const GIFT_AMOUNTS = [10, 25, 50, 100]
export const EMPTY_APP: CxApp = { home: { on: false, season: '', slides: [] }, notes: {}, out: {}, card: { on: false, every: 5, rewards: [], since: null }, gifts: { on: false, amounts: GIFT_AMOUNTS }, nearby: { on: false }, pulse: { on: false } }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null)
/** Customers read these words: an allergy or dietary claim may only come from the item's own allergen field. */
export const DIETARY = /\b(allerg\w*|gluten|coeliac|celiac|nut[- ]?free|dairy[- ]?free|lactose|vegan|vegetarian|halal|kosher|egg[- ]?free|soy[- ]?free)\b/i
const words = (v: unknown, max: number) => { const t = text(v, max); return DIETARY.test(t) ? '' : t }

export function normaliseApp(raw: unknown): CxApp {
  const r = obj(raw), home = obj(r.home), card = obj(r.card), gifts = obj(r.gifts)
  const slides: HomeSlide[] = []
  for (const s of Array.isArray(home.slides) ? home.slides : []) {
    const o = obj(s), pid = id(o.product_id)
    if (!pid || slides.length >= 6 || slides.some(x => x.product_id === pid)) continue
    slides.push({ product_id: pid, headline: words(o.headline, 40), line: words(o.line, 110), colour: typeof o.colour === 'string' && /^#[0-9a-f]{6}$/i.test(o.colour) ? o.colour : SLIDE_COLOURS[slides.length % SLIDE_COLOURS.length] })
  }
  const notes: CxApp['notes'] = {}
  for (const [pid, m] of Object.entries(obj(r.notes)).slice(0, 300)) {
    if (!id(pid)) continue
    const kept: Record<string, string> = {}
    for (const [k, v] of Object.entries(obj(m)).slice(0, 30)) { const w = words(v, 140); if (w) kept[k.toLowerCase().trim().slice(0, 60)] = w }
    if (Object.keys(kept).length) notes[pid] = kept
  }
  const out: CxApp['out'] = {}
  for (const [k, v] of Object.entries(obj(r.out)).slice(0, 400)) if (id(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = v
  const every = Math.round(Number(card.every)), amounts = (Array.isArray(gifts.amounts) ? gifts.amounts : []).map(Number).filter(n => Number.isFinite(n) && n >= 5 && n <= 500).map(n => Math.round(n))
  const rewards = (Array.isArray(card.rewards) ? card.rewards : []).map(id).filter((x): x is string => !!x).slice(0, 6)
  return {
    home: { on: home.on === true && slides.length > 0, season: words(home.season, 30), slides }, notes, out,
    card: { on: card.on === true && rewards.length > 0, every: every >= 2 && every <= 20 ? every : 5, rewards, since: typeof card.since === 'string' && !Number.isNaN(Date.parse(card.since)) ? card.since : null },
    gifts: { on: gifts.on === true, amounts: amounts.length ? Array.from(new Set(amounts)).sort((a, b) => a - b).slice(0, 6) : GIFT_AMOUNTS },
    nearby: { on: obj(r.nearby).on === true },
    pulse: { on: obj(r.pulse).on === true },
  }
}
