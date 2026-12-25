/**
 * CX-APP-2 — a card made of what you actually had. Each visit fills one place with its own photo; the last place is
 * a scratch panel over a reward from the shop's own list. PURE.
 *
 * There is no luck in it, on purpose: the reward for the 1st, 2nd, 3rd full card is the owner's list in order, the
 * same for every customer, and it is already earned when the panel appears. Scratching only shows it.
 */
import { pointReward, type PointReward, type RewardRuleRow } from '@/lib/loyalty/point-rewards'

export interface VisitSale { id: string; day: string }
/** One visit a day: a bill split four ways is one visit. Sales must come oldest first. */
export function visitsOf(sales: readonly VisitSale[]): VisitSale[] {
  const seen = new Set<string>()
  return sales.filter(s => (seen.has(s.day) ? false : (seen.add(s.day), true)))
}
export interface CardNow {
  every: number
  /** The visits on the card in front of the customer. */
  on: VisitSale[]
  /** Full cards whose reward is not shown yet. */
  waiting: number
  /** Which card this is, 1 for the first. */
  number: number
}
export function cardNow(visits: readonly VisitSale[], every: number, claimed: number): CardNow {
  const from = claimed * every
  return { every, on: visits.slice(from, from + every), waiting: Math.max(0, Math.floor(visits.length / every) - claimed), number: claimed + 1 }
}
/** The visit that filled card `number`: its sale is what makes a claim possible only once. */
export const fillingSale = (visits: readonly VisitSale[], every: number, number: number): string | null => visits[number * every - 1]?.id ?? null

/** The owner's list, in the owner's order, leaving out rewards that were since removed or switched off. */
export function cardRewards(order: readonly string[], rules: readonly RewardRuleRow[]): PointReward[] {
  return order.map(id => rules.find(r => r.id === id)).map(r => (r ? pointReward(r) : null)).filter((r): r is PointReward => !!r)
}
export const rewardFor = (rewards: readonly PointReward[], number: number): PointReward | null => (rewards.length ? rewards[(number - 1) % rewards.length]! : null)
