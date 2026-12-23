import type { AppliedDiscount } from '@/lib/pos/discount-engine'

// PROMO-EXCLUSIVE-UI-1 — the cashier-side rule for stacks_with_others on the MANUAL path.
//
// WHY THIS IS NOT IN THE ENGINE: on the manual path the cashier is the one choosing, so
// calculateApplicableDiscounts must keep returning EVERY eligible promotion. Resolving it
// engine-side would silently pick a winner and take that choice away. The engine exposes; this
// decides; DiscountBar renders the outcome.
//
// WHY IT IS NOT INLINE IN THE COMPONENT: a rule about money that nobody can test is a rule that
// quietly stops holding. DiscountBar needs a DOM to test and this repo has no React testing stack;
// as a pure function the same logic is covered by the unit suite that already exists.

export type ManualApplyDecision =
  | { action: 'apply' }
  | { action: 'replace'; removeIds: string[]; notice: string }
  | { action: 'refuse'; notice: string }

/**
 * Decide what happens when a cashier taps a manual promotion.
 *
 * stacks_with_others is the owner's safety switch and DEFAULTS TO OFF, so "exclusive" is the common
 * case, not the exotic one. The invariant: an exclusive promotion is never combined with any other,
 * in either direction.
 */
export function decideManualApply(
  applied: AppliedDiscount[],
  incoming: AppliedDiscount,
): ManualApplyDecision {
  const appliedExclusive = applied.find(a => !a.stacks_with_others)

  // Re-tapping the promotion that is already on the sale is a no-op, not a refusal — refusing
  // "because of itself" would read as a broken button.
  if (appliedExclusive && appliedExclusive.promotion_id !== incoming.promotion_id) {
    return {
      action: 'refuse',
      notice: appliedExclusive.promotion_name + '’s discount can’t be combined. Remove it first.',
    }
  }

  if (!incoming.stacks_with_others && applied.length > 0) {
    const others = applied.filter(a => a.promotion_id !== incoming.promotion_id)
    if (others.length === 0) return { action: 'apply' }   // already the only thing applied
    return {
      action: 'replace',
      removeIds: others.map(a => a.promotion_id),
      notice: incoming.promotion_name + ' replaced ' + others.map(a => a.promotion_name).join(', ')
        + ' — it can’t be combined.',
    }
  }

  return { action: 'apply' }
}

/**
 * POS-1 — what is on the bill, plus what this bar has just put there and the screen has not shown yet. Two items
 * rung up quickly gave two answers in one go: the second did not see the first one's promotion, so the first amount stayed.
 */
export const withJustPut = (applied: AppliedDiscount[], justPut: AppliedDiscount[]): AppliedDiscount[] =>
  [...applied, ...justPut.filter(j => !applied.some(a => a.promotion_id === j.promotion_id))]

/**
 * POS-1 — the promotions on the bill, brought up to date with what the cart qualifies for NOW.
 * A promotion used to be put on once and kept as it was: buy two get one free stayed on after items came out,
 * and its amount did not grow when more went in. Loyalty rewards are not promotions and are left alone.
 * `takenOff`: promotions staff took off this bill by hand. They do not come back by themselves.
 * `answer.coupons` missing = the server did not say, so a code the customer gave stays.
 */
export function syncPromotions(applied: AppliedDiscount[], answer: { auto?: AppliedDiscount[]; manual?: AppliedDiscount[]; coupons?: AppliedDiscount[] }, takenOff: ReadonlySet<string> = new Set()): { remove: string[]; put: AppliedDiscount[] } {
  const now = new Map([...(answer.auto ?? []), ...(answer.manual ?? []), ...(answer.coupons ?? [])].map(d => [d.promotion_id, d]))
  const remove: string[] = [], put: AppliedDiscount[] = [], kept: AppliedDiscount[] = []
  for (const a of applied) {
    if (a.promotion_id.startsWith('loyalty-redeem-')) continue
    const fresh = now.get(a.promotion_id)
    if (!fresh) { if (a.requires_code && !answer.coupons) kept.push(a); else remove.push(a.promotion_id); continue }
    if (Math.abs(fresh.amount_off - a.amount_off) > 0.004) { remove.push(a.promotion_id); put.push({ ...fresh, ...(a.code ? { code: a.code } : {}) }) }
    kept.push(fresh)
  }
  for (const d of answer.auto ?? []) {
    if (takenOff.has(d.promotion_id) || kept.some(k => k.promotion_id === d.promotion_id)) continue
    // The owner's "does not combine" switch holds here too: one chosen by staff is not joined by an automatic one.
    if (decideManualApply(kept, d).action !== 'apply') continue
    put.push(d); kept.push(d)
  }
  return { remove, put }
}
