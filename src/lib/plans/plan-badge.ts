/**
 * FIX-ROUND-3A Phase 6 — the sidebar plan badge (phone audit 2, rows 31 + 61).
 *
 * It printed "{plan} plan · All features unlocked" for every business. On a trial that read
 * "starter plan · All features unlocked" next to "Trial ends 27 Dec": the starter plan does not unlock
 * everything — the TRIAL does (getEffectivePlan: an active trial is Pro). After the trial, or on a
 * paid starter/growth plan, "All features unlocked" was simply false. The badge now states what
 * getEffectivePlan says, which is what the feature gates actually enforce.
 */
import { getEffectivePlan, isTrialing, trialExpired, type PlanInputs } from '@/lib/plans/resolve-plan'

export interface PlanBadge { title: string; sub: string }

export function planBadge(b: PlanInputs | null | undefined): PlanBadge {
  const plan = (b?.plan ?? 'starter').toString().trim() || 'starter'
  const effective = getEffectivePlan(b)
  if (b && !b.plan_override_by && isTrialing(b.subscription_status) && !trialExpired(b.trial_ends_at)) {
    const ends = b.trial_ends_at
      ? new Date(b.trial_ends_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' })
      : null
    return { title: 'Pro trial', sub: ends ? `All features unlocked until ${ends}` : 'All features unlocked during your trial' }
  }
  if (effective === 'pro') return { title: `${plan} plan`, sub: 'All features unlocked' }
  return { title: `${plan} plan`, sub: 'Upgrade to unlock more' }
}
