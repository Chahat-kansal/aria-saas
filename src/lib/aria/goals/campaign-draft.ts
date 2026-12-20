import type { GoalProgress } from './progress'

/**
 * OTHER-AI-45 P5 — GOAL → CAMPAIGN DRAFT (Muse's "goal → plan → approve before anything sends", on the ledger).
 * Only for a goal whose progress was MEASURED and is short of target. The draft is code-written (no model),
 * names no offer (a discount is a money decision the owner makes), carries the Spam Act opt-out, and lands
 * in Decisions as a proposal: approving saves it as the plan — nothing is sent from here. Sending stays in
 * Marketing, which applies consent and the owner's own send rules.
 */
export interface CampaignDraft {
  title: string
  subtitle: string
  reason: string
  draft_text: string
  audience_rule: string
}

const ELIGIBLE = new Set(['revenue', 'avg_ticket', 'new_customers'])

export function buildGoalCampaignDraft(
  goal: { title: string; target_metric: string | null },
  p: GoalProgress, progressText: string, businessName: string, audience: number | null,
): CampaignDraft | { refused: string } {
  if (!goal.target_metric || !ELIGIBLE.has(goal.target_metric)) return { refused: 'A campaign draft needs a sales, average-sale or new-customer goal Aria can measure.' }
  if (p.value == null) return { refused: 'This goal\u2019s progress is unknown (' + (p.unknown_reason ?? 'not measurable') + '), so there is no gap to draft for.' }
  if (p.gap != null && p.gap <= 0) return { refused: 'This goal has already reached its target — nothing to draft.' }
  if (audience === 0) return { refused: 'No customer has agreed to marketing messages yet, so there is nobody to draft for.' }
  const name = businessName.trim() || 'us'
  const friend = goal.target_metric === 'new_customers'
  const draft = friend
    ? `Hi {first_name}, thanks for being part of ${name}. Bring a friend in this week — we'd love to meet them. Reply STOP to opt out.`
    : `Hi {first_name}, it's been a little while! We'd love to see you at ${name} this week. Reply STOP to opt out.`
  const rule = friend ? 'customers who agreed to marketing and visited in the last 60 days' : 'customers who agreed to marketing and haven\u2019t visited in 30+ days'
  return {
    title: 'Campaign draft for "' + goal.title.slice(0, 80) + '"',
    subtitle: 'Draft SMS — nothing sent: "' + draft + '"',
    reason: progressText + ' Audience: ' + (audience == null ? 'unknown' : audience) + ' — ' + rule + '. No offer is included; add one only if you choose. '
      + 'Approving saves this as your plan. Send it from Marketing when you\u2019re ready.',
    draft_text: draft,
    audience_rule: rule,
  }
}
