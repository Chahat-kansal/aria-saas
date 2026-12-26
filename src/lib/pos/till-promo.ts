// TILL-EIGHT-1 — the till's "New promotion" steps, turned into what the till's discount engine reads.
// The page used to send a `rule_jsonb` the database has no column for, so only the name was kept and nothing came off.
export interface TillPromoForm {
  name: string; type: string; rate: string; buyQty: string; getQty: string
  conditions: string; categoryId: string; productIds: string[]
  startsAt: string; endsAt: string; days: number[]; customerType: string; active: boolean
  stackPriority: string; maxTotalUses: string; maxUsesPerCustomer: string; maxUsesPerDay: string
  minLifetimeSpend: string; minVisits: string; excludeDiscounted: boolean; customer_group_id: string | null
}

const num = (v: string) => (v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const whole = (v: string) => { const n = num(v); return n == null ? null : Math.floor(n) }

export function tillPromoName(f: Pick<TillPromoForm, 'name' | 'type' | 'rate' | 'buyQty' | 'getQty'>): string {
  if (f.name.trim()) return f.name.trim()
  return f.type === 'Percent off' ? `${f.rate}% off` : f.type === 'Fixed off' ? `A$${f.rate} off` : f.type === 'Bundle price' ? `Bundle for A$${f.rate}`
    : f.type === 'Buy X get Y' ? `Buy ${f.buyQty} get ${f.getQty} free` : `Any ${f.buyQty} for A$${f.rate}`
}

/** `step` is the page's step that holds the missing answer. */
export function tillPromoPayload(f: TillPromoForm): { payload: Record<string, unknown> } | { error: string; step: number } {
  const rate = num(f.rate), buy = whole(f.buyQty), get = whole(f.getQty)
  const type: Record<string, unknown> = {}
  if (f.type === 'Percent off') {
    if (!rate || rate <= 0 || rate > 100) return { error: 'Enter a discount between 1 and 100%.', step: 1 }
    Object.assign(type, { promotion_type: 'percent_off', discount_percent: rate })
  } else if (f.type === 'Buy X get Y') {
    if (!buy || buy < 1 || !get || get < 1) return { error: 'Enter how many to buy and how many are free.', step: 1 }
    Object.assign(type, { promotion_type: 'bogo', buy_quantity: buy, get_quantity: get })
  } else {
    if (!rate || rate <= 0) return { error: f.type === 'Fixed off' ? 'Enter how many dollars come off.' : 'Enter the price for the deal.', step: 1 }
    if (f.type === 'Fixed off') Object.assign(type, { promotion_type: 'amount_off', discount_amount: rate })
    else if (f.type === 'Bundle price') Object.assign(type, { promotion_type: 'bundle', bundle_price: rate })
    else {
      if (!buy || buy < 2) return { error: 'Enter how many items make the deal (two or more).', step: 1 }
      Object.assign(type, { promotion_type: 'mix_match', bundle_price: rate, buy_quantity: buy })
    }
  }

  const scope: Record<string, unknown> = {}
  if (f.type === 'Bundle price') {
    if (f.productIds.length < 2) return { error: 'Choose at least two products for the bundle.', step: 2 }
    Object.assign(scope, { applies_to: 'product', product_ids: f.productIds })
  } else if (f.conditions === 'All products') scope.applies_to = 'all'
  else if (f.conditions === 'Category') {
    if (!f.categoryId) return { error: 'Choose the category.', step: 2 }
    Object.assign(scope, { applies_to: 'category', category_id: f.categoryId })
  } else {
    if (!f.productIds.length) return { error: 'Choose at least one product.', step: 2 }
    Object.assign(scope, { applies_to: 'product', product_ids: f.productIds })
  }

  if (!f.days.length) return { error: 'Choose at least one day.', step: 3 }
  if (f.startsAt && f.endsAt && f.endsAt < f.startsAt) return { error: 'The end date is before the start date.', step: 3 }
  if (f.customerType === 'Segment') return { error: 'The till cannot check segments yet. Choose a customer group, or all customers.', step: 4 }
  if (f.customerType === 'Group' && !f.customer_group_id) return { error: 'Choose the customer group.', step: 4 }

  return { payload: {
    name: tillPromoName(f), ...type, ...scope, active: f.active,
    // Days on the form are 0 = Monday; the engine reads 1 = Monday … 7 = Sunday. Dates are whole days on this shop's clock.
    active_days: [...f.days].sort((a, b) => a - b).map(d => d + 1),
    starts_at: f.startsAt ? new Date(f.startsAt + 'T00:00:00').toISOString() : null,
    ends_at: f.endsAt ? new Date(f.endsAt + 'T23:59:59').toISOString() : null,
    stack_priority: whole(f.stackPriority) ?? 100,
    max_total_uses: whole(f.maxTotalUses), max_uses_per_customer: whole(f.maxUsesPerCustomer), max_uses_per_day: whole(f.maxUsesPerDay),
    min_customer_lifetime_spend: num(f.minLifetimeSpend), min_customer_visits: whole(f.minVisits),
    exclude_discounted: f.excludeDiscounted, customer_group_id: f.customer_group_id,
  } }
}
