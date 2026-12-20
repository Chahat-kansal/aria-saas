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

/**
 * FIX-ROUND-4A P5 (phone audit 3, row 61) — THE ONE PLAN LABEL. The sidebar said "Pro trial" while
 * Settings › Businesses, Profile and AI usage printed the raw `businesses.plan` ("Starter") for the
 * same business. getEffectivePlan is what the feature gates enforce, so every surface names that:
 * an active trial → "Pro trial", otherwise the effective plan, capitalised.
 */
export function planLabel(b: PlanInputs | null | undefined): string {
  if (b && !b.plan_override_by && isTrialing(b.subscription_status) && !trialExpired(b.trial_ends_at)) return 'Pro trial'
  const p = getEffectivePlan(b)
  return p.charAt(0).toUpperCase() + p.slice(1)
}

export interface PlanBadge { title: string; sub: string }

export function planBadge(b: PlanInputs | null | undefined): PlanBadge {
  const effective = getEffectivePlan(b)
  if (b && !b.plan_override_by && isTrialing(b.subscription_status) && !trialExpired(b.trial_ends_at)) {
    const ends = b.trial_ends_at
      ? new Date(b.trial_ends_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' })
      : null
    return { title: 'Pro trial', sub: ends ? `All features unlocked until ${ends}` : 'All features unlocked during your trial' }
  }
  // FIX-ROUND-4A P5 — the title is the shared label (effective plan), not the raw column.
  if (effective === 'pro') return { title: `${planLabel(b)} plan`, sub: 'All features unlocked' }
  return { title: `${planLabel(b)} plan`, sub: 'Upgrade to unlock more' }
}
