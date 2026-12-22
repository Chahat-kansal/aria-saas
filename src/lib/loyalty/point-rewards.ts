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
  /** The item that comes off the bill. null = the owner has not said which, so the till cannot take it off. */
  product_id: string | null
}

export const POINT_REWARD_TYPE = 'redemption'

export function pointReward(r: RewardRuleRow): PointReward | null {
  if (r.rule_type !== POINT_REWARD_TYPE) return null
  const cost = Math.ceil(Number(r.threshold_value ?? 0))
  const c = r.config ?? {}
  const label = [c.name, c.label].find((v): v is string => typeof v === 'string' && v.trim() !== '')?.trim()
  if (!(cost > 0) || !label) return null
  return { id: r.id, label, cost, product_id: typeof c.product_id === 'string' && c.product_id ? c.product_id : null }
}

/** Every reward this business sells for points, cheapest first. */
export const pointRewards = (rules: RewardRuleRow[]): PointReward[] =>
  rules.map(pointReward).filter((r): r is PointReward => r !== null).sort((a, b) => a.cost - b.cost)

/** Only the ones this balance pays for. */
export const affordable = (rewards: PointReward[], balance: number): PointReward[] =>
  rewards.filter(r => r.cost <= balance)

export interface BillLine { product_id: string; unit_price: number; quantity: number; discount_percent?: number | null }

/**
 * Dollars off the bill: ONE of the reward's item, at what this bill charges for it (options and line
 * discount included; the dearest when there are several). 0 = the item is not on the bill.
 */
export function rewardValue(productId: string | null, lines: BillLine[]): number {
  if (!productId) return 0
  let best = 0
  for (const l of lines) {
    if (l.product_id !== productId || !(Number(l.quantity) >= 1)) continue
    const each = (Number(l.unit_price) || 0) * (1 - (Number(l.discount_percent) || 0) / 100)
    if (each > best) best = each
  }
  return Math.round(best * 100) / 100
}
