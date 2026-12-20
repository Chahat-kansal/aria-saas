export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { GOAL_COLUMNS } from '@/lib/aria/goals/goals'
import { goalProgress, progressLine } from '@/lib/aria/goals/progress'
import { buildGoalCampaignDraft } from '@/lib/aria/goals/campaign-draft'
import { createDecision } from '@/lib/decisions/createDecision'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * OTHER-AI-45 P5 — POST → a campaign DRAFT for one measured goal, as a proposal in Decisions.
 * Business-scoped (withBusinessContext + .eq('business_id')). Sends nothing, spends nothing.
 * → 200 { decision_id, draft_text, audience } · 409 { error } when there is nothing honest to draft.
 */
type Ctx = { params: Promise<{ id: string }> | { id: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const Body = z.object({}).passthrough()   // WALL 11 — nothing is read from the body

async function _POST(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const body = await validateBody(req, Body)
  if ('error' in body) return body.error
  const p = 'then' in ctx.params ? await ctx.params : ctx.params
  const id = String(p.id ?? '')
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: goal, error } = await supabaseAdmin.from('aria_goals').select(GOAL_COLUMNS).eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) return NextResponse.json({ error: 'That goal could not be read.' }, { status: 500 })
  if (!goal) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const g = goal as unknown as { id: string; title: string; target_metric: string | null; target_value: number | null; target_unit: string | null; baseline_value: number | null; period_start: string | null; period_end: string | null; created_at: string | null; status: string }
  if (g.status === 'archived') return NextResponse.json({ error: 'That goal is archived.' }, { status: 409 })

  const tz = await resolveBusinessTimezone(bid)
  let progress
  try { progress = await goalProgress(bid, g, tz) } catch (e) {
    console.error('[goals/campaign-draft] progress failed:', (e as Error).message)
    return NextResponse.json({ error: 'Your sales could not be read just now — nothing was drafted.' }, { status: 500 })
  }
  const { data: biz, error: bErr } = await supabaseAdmin.from('businesses').select('name').eq('id', bid).maybeSingle()
  if (bErr) console.error('[goals/campaign-draft] business read failed:', bErr.message)

  // The audience is COUNTED only (no names, no numbers leave the server): consenting, live customers.
  const friend = g.target_metric === 'new_customers'
  const cutoff = new Date(Date.now() - (friend ? 60 : 30) * 86_400_000).toISOString()
  let aq = supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true })
    .eq('business_id', bid).eq('marketing_consent', true).is('deleted_at', null).is('merged_into', null)
  aq = friend ? aq.gte('last_visit', cutoff) : aq.lt('last_visit', cutoff)
  const { count, error: aErr } = await aq
  if (aErr) console.error('[goals/campaign-draft] audience count failed (unknown):', aErr.message)
  const audience = aErr ? null : (count ?? 0)

  const d = buildGoalCampaignDraft(g, progress, progressLine(progress, g.target_value == null ? null : Number(g.target_value)), String(biz?.name ?? ''), audience)
  if ('refused' in d) return NextResponse.json({ error: d.refused }, { status: 409 })

  const decisionId = await createDecision({
    business_id: bid, domain: 'growth', kind: 'goal_campaign_draft', title: d.title, subtitle: d.subtitle, aria_reason: d.reason,
    category: 'marketing', action_type: 'goal_campaign_draft', agent_type: 'goal', notify: false,
    payload: { goal_id: g.id, draft_text: d.draft_text, channel: 'sms', audience: { rule: d.audience_rule, count: audience }, send_from: '/dashboard/marketing', propose_only: true },
  })
  if (!decisionId) return NextResponse.json({ error: 'The draft could not be saved to Decisions — nothing was drafted.' }, { status: 500 })
  return NextResponse.json({ decision_id: decisionId, draft_text: d.draft_text, audience })
}

export const POST = withBusinessContext('aria/goals/id/campaign-draft', _POST)
