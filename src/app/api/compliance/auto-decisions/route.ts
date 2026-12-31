export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** M16 — which of the decisions in auto-decisions.ts are switched on for this business. Owner only. Reads only. */
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRoute } from '@/lib/staff/team-actor'
import { loadTeamRules } from '@/lib/staff/team-rules'
import { loadAuto } from '@/lib/staff/auto-roster-store'
import { loadEarlyPay } from '@/lib/staff/early-pay-store'
import { loadHiring } from '@/lib/staff/hiring-store'
import { policyWords, type InUse } from '@/lib/compliance/auto-decisions'

async function _GET() {
  const g = await ownerRoute()
  if ('denied' in g) return g.denied
  const [rules, auto, early, hiring, loyalty, biz] = await Promise.all([
    loadTeamRules(g.bid), loadAuto(g.bid), loadEarlyPay(g.bid), loadHiring(g.bid),
    supabaseAdmin.from('pos_loyalty_config').select('program_enabled').eq('business_id', g.bid).limit(1).maybeSingle(),
    supabaseAdmin.from('businesses').select('name,email').eq('id', g.bid).maybeSingle(),
  ])
  // A failed read must not come out as "off": the owner would leave it out of their policy.
  if (loyalty.error) throw new Error('pos_loyalty_config read failed: ' + loyalty.error.message)
  if (biz.error) throw new Error('businesses read failed: ' + biz.error.message)
  const b = biz.data as { name: string | null; email: string | null } | null
  const state: InUse = { on: {
    timesheets: rules.timesheet_auto_approve, swaps: rules.swap_auto, early_pay: early.settings.on && early.settings.auto_approve, early_limit: early.settings.on,
    publish: auto.on && auto.publish, stops: rules.block_lapsed || rules.block_rest || rules.block_over_38 || rules.block_training,
    build: auto.on && !auto.publish, hiring: Object.keys(hiring.jobs).length > 0, loyalty: (loyalty.data as { program_enabled?: boolean } | null)?.program_enabled === true,
  } }
  return NextResponse.json({ ...state, words: policyWords(state, b?.name ?? '', b?.email ?? null) })
}
export const GET = withErrorCapture('compliance/auto-decisions', _GET)
