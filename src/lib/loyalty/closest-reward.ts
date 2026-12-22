/**
 * STEAL-1 P4/P5 — what a member is nearest to, and exactly how far off. PURE, from the numbers the
 * loyalty engine already keeps (points_balance / stamps_count, the redemption rules' threshold_value,
 * stamps_to_reward). The till, the receipt and the customer's own card all use this one function.
 */
export interface RedemptionRule { rule_type: string | null; threshold_value: number | string | null; config: Record<string, unknown> | null }
export interface ProgressInput {
  programEnabled: boolean | null | undefined
  programType: string | null | undefined
  points: number | string | null | undefined
  stamps: number | string | null | undefined
  stampsToReward: number | string | null | undefined
  stampRewardText: string | null | undefined
  rules: RedemptionRule[]
}
export interface RewardProgress {
  unit: 'points' | 'stamps'
  have: number
  /** The dearest reward they can already claim, if any. */
  ready: { name: string; need: number } | null
  /** The nearest one they cannot claim yet. `left` is exact. */
  next: { name: string; need: number; left: number } | null
}

const whole = (v: unknown): number => { const n = Math.floor(Number(v ?? 0)); return Number.isFinite(n) && n > 0 ? n : 0 }

export function rewardProgress(i: ProgressInput): RewardProgress | null {
  if (i.programEnabled === false) return null
  // Same test as earnOnSale: only 'stamps' earns stamps, everything else earns points.
  if ((i.programType ?? 'points') === 'stamps') {
    const need = whole(i.stampsToReward), have = whole(i.stamps), name = (i.stampRewardText ?? '').trim()
    if (!need || !name) return null
    return have >= need
      ? { unit: 'stamps', have, ready: { name, need }, next: null }
      : { unit: 'stamps', have, ready: null, next: { name, need, left: need - have } }
  }
  const have = whole(i.points)
  const rewards = i.rules
    // Only rewards you spend points on. Other rule types keep dollars or visit numbers in the same column.
    .filter(r => r.rule_type === 'redemption')
    .map(r => ({ name: typeof r.config?.name === 'string' ? r.config.name.trim() : '', need: Math.ceil(Number(r.threshold_value ?? 0)) }))
    .filter(r => r.name && r.need > 0)
    .sort((a, b) => a.need - b.need)
  if (rewards.length === 0) return null
  const ready = rewards.filter(r => r.need <= have).pop() ?? null
  const next = rewards.find(r => r.need > have)
  return { unit: 'points', have, ready, next: next ? { ...next, left: next.need - have } : null }
}

/** One plain line for the customer display and the receipt. */
export function progressLine(p: RewardProgress): string {
  const unit = (n: number) => n.toLocaleString('en-AU') + ' ' + (n === 1 ? p.unit.slice(0, -1) : p.unit)
  if (p.ready) return 'You have enough ' + p.unit + ' for: ' + p.ready.name
  return p.next ? unit(p.next.left) + ' to go for: ' + p.next.name : ''
}
