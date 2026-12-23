/**
 * TILL-FIX-1 P2 — rewards a member buys with points. PURE.
 *
 * loyalty_reward_rules holds two different things. A rule of type 'redemption' is a reward, and its
 * price in points is threshold_value. Every other type GIVES points when something happens, and keeps
 * dollars spent or a visit number in that same column — it is never a price. points_value is what
 * those rules give; on a redemption it is 0, which is why the till once offered rewards for nothing.
 */
export interface RewardRuleRow {
  id: string
  rule_type: string | null
  threshold_value: number | string | null
  config: Record<string, unknown> | null
}
export interface PointReward {
  id: string
  label: string
  /** Price in points. Always above 0. */
  cost: number
  /** The first item it pays for. null = none named (see `items`: it may name a category instead). */
  product_id: string | null
  /** POS-1 — everything it pays for. Empty = the owner has not said, so the till cannot take it off. */
  items: RewardItems
}
/** ONE item off, any of these. "Any pastry" is a category; "any size flat white" is two or three items. */
export interface RewardItems { product_ids: string[]; category_ids: string[] }

export const POINT_REWARD_TYPE = 'redemption'
/** What a full stamp card pays for. One row per business: only its config is used, it gives no points. */
export const STAMP_REWARD_TYPE = 'stamp_reward'

const ids = (v: unknown): string[] => Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))) : []
/** Older rewards hold one item under `product_id`; both are read. */
export function rewardItems(config: Record<string, unknown> | null | undefined): RewardItems {
  const c = config ?? {}
  const list = ids(c.product_ids)
  if (typeof c.product_id === 'string' && c.product_id && !list.includes(c.product_id)) list.unshift(c.product_id)
  return { product_ids: list, category_ids: ids(c.category_ids) }
}
export const paysFor = (i: RewardItems | null | undefined): i is RewardItems => !!i && (i.product_ids.length > 0 || i.category_ids.length > 0)

export function pointReward(r: RewardRuleRow): PointReward | null {
  if (r.rule_type !== POINT_REWARD_TYPE) return null
  const cost = Math.ceil(Number(r.threshold_value ?? 0))
  const c = r.config ?? {}
  const label = [c.name, c.label].find((v): v is string => typeof v === 'string' && v.trim() !== '')?.trim()
  if (!(cost > 0) || !label) return null
  const items = rewardItems(c)
  return { id: r.id, label, cost, product_id: items.product_ids[0] ?? null, items }
}

/** Every reward this business sells for points, cheapest first. */
export const pointRewards = (rules: RewardRuleRow[]): PointReward[] =>
  rules.map(pointReward).filter((r): r is PointReward => r !== null).sort((a, b) => a.cost - b.cost)

/** Only the ones this balance pays for. */
export const affordable = (rewards: PointReward[], balance: number): PointReward[] =>
  rewards.filter(r => r.cost <= balance)

export interface BillLine { product_id: string; category_id?: string | null; unit_price: number; quantity: number; discount_percent?: number | null }

/**
 * Dollars off the bill: ONE of the items the reward pays for, at what this bill charges for it (options and line
 * discount included; the dearest when there are several). 0 = none of them is on the bill.
 */
export function rewardValue(reward: RewardItems | string | null, lines: BillLine[]): number {
  const what = typeof reward === 'string' ? rewardItems({ product_id: reward }) : reward
  if (!paysFor(what)) return 0
  let best = 0
  for (const l of lines) {
    const covered = what.product_ids.includes(l.product_id) || (!!l.category_id && what.category_ids.includes(l.category_id))
    if (!covered || !(Number(l.quantity) >= 1)) continue
    const each = (Number(l.unit_price) || 0) * (1 - (Number(l.discount_percent) || 0) / 100)
    if (each > best) best = each
  }
  return Math.round(best * 100) / 100
}
