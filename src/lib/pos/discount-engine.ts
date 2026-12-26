/**
 * Discount Engine — pure functions, no DB calls.
 * Called from DiscountBar terminal UI and /api/pos/promotions/applicable.
 *
 * Sprint D: full stacking resolution, customer tiers, usage limits, date windows.
 */

import { inWindow, venueClock } from '@/lib/pos/venue-clock'

export interface CartItem {
  product_id: string
  product_name: string
  category_id: string | null
  quantity: number
  unit_price: number
  line_total: number
  discount_percent?: number  // existing line-level discount (e.g. manual markdown)
}

export interface Customer {
  id: string
  customer_group_id: string | null
  total_spent: number
  visit_count: number
}

export interface Promotion {
  id: string
  name: string
  promotion_type: string         // 'percent_off'|'amount_off'|'bogo'|'bogo_half'|'combo'|'free_item'|'happy_hour'
  applies_to: string | null      // 'all'|'category'|'product'
  category_id: string | null
  product_id: string | null
  product_ids: string[] | null
  bundle_price: number | null
  discount_percent: number | null
  discount_amount: number | null
  active_days: number[] | null
  active_hour_start: number | null
  active_hour_end: number | null
  starts_at: string | null
  ends_at: string | null
  requires_code: string | null
  stacks_with_others: boolean
  stack_priority: number
  active: boolean
  min_spend: number | null
  buy_quantity: number | null
  get_quantity: number | null
  customer_group_id: string | null
  min_customer_lifetime_spend: number | null
  min_customer_visits: number | null
  max_total_uses: number | null
  current_uses: number
  max_uses_per_customer: number | null
  // S-PROMO-RULE-1 — NULL trigger_type means unconditional (every pre-existing promotion).
  trigger_type?: string | null
  trigger_config?: Record<string, unknown> | null
  max_uses_per_day: number | null
  exclude_discounted: boolean
}

export interface AppliedDiscount {
  promotion_id: string
  promotion_name: string
  type: string
  amount_off: number
  description: string
  requires_code: boolean
  stacks_with_others: boolean
  stack_priority: number
  code?: string
}

export interface DiscountResult {
  auto:    AppliedDiscount[]
  manual:  AppliedDiscount[]
  coupons: AppliedDiscount[]
}

export interface UsageStats {
  customer_redemptions?: Record<string, number>  // promo_id → count for this customer
  daily_redemptions?: Record<string, number>     // promo_id → count today
}

function isActiveNow(promo: Promotion, now: Date, timezone?: string | null): boolean {
  if (!promo.active) return false

  // Date window
  if (promo.starts_at && new Date(promo.starts_at) > now) return false
  if (promo.ends_at && new Date(promo.ends_at) < now) return false

  // Active days (ISO 1=Mon, 7=Sun) and hours, on the venue's clock. 0 to 23 is what the form offers for
  // "all day" (it cannot say 24), so it is all day: it used to stop at 11pm.
  const allDay = (promo.active_hour_start ?? 0) === 0 && (promo.active_hour_end == null || promo.active_hour_end >= 23)
  const days = promo.active_days?.map(d => d % 7)
  const at = (h: number) => `${h}:00`
  if (!inWindow(venueClock(timezone, now), days, allDay ? null : at(promo.active_hour_start ?? 0), allDay ? null : at(promo.active_hour_end ?? 24))) return false

  return true
}

/**
 * S-PROMO-RULE-1 — conditional trigger. Runs AFTER the active/date/day/hour checks and BEFORE any
 * discount is computed, so it is a filter on an already-valid promotion, never a new discount path.
 *
 * FAILS CLOSED. `weather` is the CACHED signal only (aria_signal_cache, refreshed on the daily
 * cron); the cart path never fetches. A missing or expired signal returns false, so a weather
 * promotion silently stops rather than discounting on an unverified condition. Discounting because
 * an API was down is real money out of the till; not discounting is just the promotion not firing.
 */
function meetsTriggerConditions(promo: Promotion, weather: { max_temp_c: number } | null): boolean {
  if (!promo.trigger_type) return true          // unconditional — the default for all 43-column rows

  if (promo.trigger_type === 'weather_max_temp_below' || promo.trigger_type === 'weather_max_temp_above') {
    if (!weather) return false                  // no signal = condition unproven = do not apply
    const threshold = Number((promo.trigger_config ?? {}).celsius)
    if (!Number.isFinite(threshold)) return false   // misconfigured rule must not fire
    return promo.trigger_type === 'weather_max_temp_below'
      ? weather.max_temp_c <= threshold
      : weather.max_temp_c >= threshold
  }

  // Unknown trigger type (a value added to the CHECK before this code ships) — fail closed.
  return false
}

function meetsCustomerConditions(promo: Promotion, customer: Customer | null): boolean {
  if (!promo.customer_group_id && promo.min_customer_lifetime_spend == null && promo.min_customer_visits == null) {
    return true
  }
  if (!customer) return false
  if (promo.customer_group_id && customer.customer_group_id !== promo.customer_group_id) return false
  if (promo.min_customer_lifetime_spend != null && (Number(customer.total_spent) || 0) < promo.min_customer_lifetime_spend) return false
  if (promo.min_customer_visits != null && (Number(customer.visit_count) || 0) < promo.min_customer_visits) return false
  return true
}

function meetsUsageLimits(promo: Promotion, customer: Customer | null, usage: UsageStats): boolean {
  if (promo.max_total_uses != null && (Number(promo.current_uses) || 0) >= promo.max_total_uses) return false
  if (promo.max_uses_per_customer != null && customer) {
    const customerCount = usage.customer_redemptions?.[promo.id] ?? 0
    if (customerCount >= promo.max_uses_per_customer) return false
  }
  if (promo.max_uses_per_day != null) {
    const dailyCount = usage.daily_redemptions?.[promo.id] ?? 0
    if (dailyCount >= promo.max_uses_per_day) return false
  }
  return true
}

function cartTotal(cart: CartItem[]): number {
  return cart.reduce((s, i) => s + (Number(i.line_total) || 0), 0)
}

function filterTargets(promo: Promotion, cart: CartItem[]): CartItem[] {
  const scope = promo.applies_to
  let targets = cart
  if (scope === 'category' && promo.category_id) {
    targets = cart.filter(i => i.category_id === promo.category_id)
  } else if (scope === 'product' && promo.product_id) {
    targets = cart.filter(i => i.product_id === promo.product_id)
  } else if (scope !== 'category' && promo.product_ids?.length) {
    // TILL-EIGHT-1 — a promotion that names products is for those products, whatever its scope says. The list was not
    // read here, so "10% off iced coffee" (made by Ask Aria, clearance or an agent) took 10% off the whole order.
    targets = cart.filter(i => promo.product_ids!.includes(i.product_id))
  }
  if (promo.exclude_discounted) {
    targets = targets.filter(i => !(Number(i.discount_percent) || 0))
  }
  return targets
}

function evalPromo(promo: Promotion, cart: CartItem[]): AppliedDiscount | null {
  const total = cartTotal(cart)
  if (promo.min_spend && total < (Number(promo.min_spend) || 0)) return null

  const t = promo.promotion_type

  // 'bundle' is an alias for 'combo' — same fixed-bundle-price logic. Ask Aria writes promotion_type='bundle'
  // (consistent with discount_type CHECK), and this branch evaluates it identically to a combo.
  if ((t === 'combo' || t === 'bundle') && promo.product_ids?.length && promo.bundle_price != null) {
    const comboMet = promo.product_ids.every(pid => cart.some(i => i.product_id === pid && i.quantity >= 1))
    if (!comboMet) return null
    const comboItemsTotal = cart.filter(i => promo.product_ids!.includes(i.product_id)).reduce((s, i) => s + (Number(i.unit_price) || 0), 0)
    const amountOff = Math.max(0, comboItemsTotal - (Number(promo.bundle_price) || 0))
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — bundle A$${(Number(promo.bundle_price) || 0).toFixed(2)}`)
  }

  if (t === 'bogo' || t === 'bogo_half') {
    const buyQty = promo.buy_quantity ?? 1
    const getQty = promo.get_quantity ?? 1
    const targets = filterTargets(promo, cart)
    let amountOff = 0
    for (const item of targets) {
      const sets = Math.floor((Number(item.quantity) || 0) / (buyQty + getQty))
      if (sets < 1) continue
      const freeQty = sets * getQty
      const discount = t === 'bogo' ? (Number(item.unit_price) || 0) * freeQty : (Number(item.unit_price) || 0) * freeQty * 0.5
      amountOff += discount
    }
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — buy ${buyQty} get ${getQty} ${t === 'bogo_half' ? 'half' : 'free'}`)
  }

  if (t === 'percent_off' || t === 'happy_hour' || t === 'percentage_discount') {
    const pct = Number(promo.discount_percent) || 0
    if (pct <= 0) return null
    const targets = filterTargets(promo, cart)
    const base = targets.reduce((s, i) => s + (Number(i.line_total) || 0), 0)
    const amountOff = base * (pct / 100)
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — ${pct}% off`)
  }

  if (t === 'amount_off' || t === 'fixed_discount') {
    const amt = Number(promo.discount_amount) || 0
    if (amt <= 0) return null
    const amountOff = Math.min(amt, cartTotal(filterTargets(promo, cart)))
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — A$${amt.toFixed(2)} off`)
  }

  // "Buy 3 @ 10% off": the percentage comes off once enough of the items are in the cart.
  if (t === 'multibuy') {
    const targets = filterTargets(promo, cart), pct = Number(promo.discount_percent) || 0
    const units = targets.reduce((s, i) => s + (Number(i.quantity) || 0), 0)
    if (pct <= 0 || units < (promo.buy_quantity ?? 1)) return null
    const amountOff = cartTotal(targets) * (pct / 100)
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — buy ${promo.buy_quantity ?? 1}, ${pct}% off`)
  }

  // "Any 3 for $20": whole groups only, dearest items first, and never a group that would cost more than its own prices.
  if (t === 'mix_match' && promo.bundle_price != null) {
    const n = promo.buy_quantity ?? 0, price = Number(promo.bundle_price) || 0
    if (n < 2) return null
    const units = filterTargets(promo, cart).flatMap(i => Array<number>(Math.max(0, Math.floor(Number(i.quantity) || 0))).fill((Number(i.line_total) || 0) / (Number(i.quantity) || 1))).sort((a, b) => b - a)
    let amountOff = 0
    for (let g = 0; g + n <= units.length; g += n) amountOff += Math.max(0, units.slice(g, g + n).reduce((s, u) => s + u, 0) - price)
    if (amountOff <= 0) return null
    return baseApplied(promo, amountOff, `${promo.name} — any ${n} for A$${price.toFixed(2)}`)
  }

  if (t === 'free_item' && promo.product_id) {
    const target = cart.find(i => i.product_id === promo.product_id)
    if (!target) return null
    return baseApplied(promo, Number(target.unit_price) || 0, `${promo.name} — 1 × ${target.product_name} free`)
  }

  return null
}

function baseApplied(promo: Promotion, amountOff: number, description: string): AppliedDiscount {
  return {
    promotion_id: promo.id,
    promotion_name: promo.name,
    type: promo.promotion_type,
    amount_off: +amountOff.toFixed(2),
    description,
    requires_code: !!promo.requires_code,
    stacks_with_others: !!promo.stacks_with_others,
    stack_priority: Number(promo.stack_priority) || 100,
  }
}

/**
 * Resolve stacking conflicts.
 * - All stackable promos co-exist with each other AND with at most 1 non-stackable.
 * - When multiple non-stackable applicable, pick the one with highest amount_off
 *   (tiebreak: lower stack_priority number = higher priority).
 */
/**
 * PROMO-STACK-1 — resolve which auto-applied promotions actually land on the cart.
 *
 * THE INVARIANT: a promotion with stacks_with_others=false can never be combined with ANY other
 * promotion, in either direction. That flag is the owner's safety switch and it DEFAULTS TO OFF.
 *
 * The previous line was `return [...stackable, nonStackable[0]]`, which combined the best
 * non-stackable WITH every stackable one — measured, not theorised: a stacks=false promo and a
 * stacks=true promo both applied to the same cart, automatically, in either row order, with no
 * cashier involved. The flag silently did nothing whenever any stackable promotion was also live,
 * and S-PROMO-RULE-1 just made overlapping rules easy for owners to create.
 *
 * Resolution when both kinds are present: take whichever side discounts MORE. That is the same
 * "largest amount_off wins" rule the non-stackable sort below already used, extended to the choice
 * between the two groups — so the customer is never worse off than before, and the owner's
 * exclusivity flag is honoured. Ties go to the stackable group (more promotions marked as
 * combinable is the more conservative reading of the owner's intent).
 */
export function resolveStacking(applicable: AppliedDiscount[]): AppliedDiscount[] {
  const stackable = applicable.filter(d => d.stacks_with_others)
  const nonStackable = applicable.filter(d => !d.stacks_with_others)
  if (nonStackable.length === 0) return stackable

  nonStackable.sort((a, b) => {
    if (b.amount_off !== a.amount_off) return b.amount_off - a.amount_off
    return a.stack_priority - b.stack_priority
  })
  const best = nonStackable[0]

  // Exclusive by definition — it goes alone or not at all.
  if (stackable.length === 0) return [best]

  const stackableTotal = stackable.reduce((sum, d) => sum + d.amount_off, 0)
  return best.amount_off > stackableTotal ? [best] : stackable
}

export function calculateApplicableDiscounts(
  cart: CartItem[],
  promotions: Promotion[],
  options: { now?: Date; /** businesses.timezone */ timezone?: string | null; customer?: Customer | null; usage?: UsageStats; weather?: { max_temp_c: number } | null } = {}
): DiscountResult {
  const result: DiscountResult = { auto: [], manual: [], coupons: [] }
  if (!cart.length || !promotions.length) return result

  const now = options.now ?? new Date()
  const customer = options.customer ?? null
  const usage = options.usage ?? {}

  const eligible = promotions.filter(p =>
    isActiveNow(p, now, options.timezone) &&
    meetsTriggerConditions(p, options.weather ?? null) &&
    meetsCustomerConditions(p, customer) &&
    meetsUsageLimits(p, customer, usage)
  )

  const autoApplicable: AppliedDiscount[] = []
  for (const promo of eligible) {
    const applied = evalPromo(promo, cart)
    if (!applied) continue

    if (promo.requires_code) {
      result.coupons.push(applied)
      continue
    }

    const AUTO_TYPES = ['combo', 'bundle', 'happy_hour', 'bogo', 'bogo_half', 'free_item', 'multibuy', 'mix_match']
    if (AUTO_TYPES.includes(promo.promotion_type)) {
      autoApplicable.push(applied)
    } else {
      result.manual.push(applied)
    }
  }

  result.auto = resolveStacking(autoApplicable)
  result.auto.sort((a, b) => a.stack_priority - b.stack_priority)
  result.manual.sort((a, b) => a.stack_priority - b.stack_priority)

  return result
}

export function applyCode(
  code: string,
  cart: CartItem[],
  promotions: Promotion[],
  options: { now?: Date; /** businesses.timezone */ timezone?: string | null; customer?: Customer | null; usage?: UsageStats; weather?: { max_temp_c: number } | null } = {}
): { ok: true; discount: AppliedDiscount } | { ok: false; error: string } {
  const now = options.now ?? new Date()
  const customer = options.customer ?? null
  const usage = options.usage ?? {}

  const promo = promotions.find(p => p.requires_code?.toUpperCase() === code.toUpperCase())
  if (!promo) return { ok: false, error: 'Invalid code' }
  if (!isActiveNow(promo, now, options.timezone)) return { ok: false, error: 'Code expired or not active now' }
  if (!meetsTriggerConditions(promo, options.weather ?? null)) return { ok: false, error: 'Conditions for this promotion are not met right now' }
  if (!meetsCustomerConditions(promo, customer)) return { ok: false, error: 'Code requires customer tier or history' }
  if (!meetsUsageLimits(promo, customer, usage)) return { ok: false, error: 'Code usage limit reached' }
  const applied = evalPromo(promo, cart)
  if (!applied) return { ok: false, error: 'Code does not apply to this cart' }
  return { ok: true, discount: { ...applied, code } }
}
