export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runCostFell } from '@/lib/pos/cost-fell-run'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ReconciliationAgent } from '@/lib/agents/reconciliation-agent'
import { getPaymentDrift, describeDrift, type DriftRow } from '@/lib/pos/payment-drift'
import { runTillFraudWatch } from '@/lib/pos/till-fraud-watch-run'
import { runTillWeeks } from '@/lib/pos/till-weeks-run'
import { runDailyMoneyCheck } from '@/lib/pos/daily-money-check-run'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const { data: businesses } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('is_active', true)

  const agent = new ReconciliationAgent(supabaseAdmin)
  const yesterday = new Date(Date.now() - 86400000)
  let processed = 0
  let errors = 0

  // POS-INTEGRITY-1 §3 — the payment-drift check rides the existing daily reconciliation cron
  // rather than adding a function. Any incident is a completed sale whose recorded tender does not
  // add up to its total.
  const driftSummaries: Array<{ business_id: string; summary: string; incidents: DriftRow[] }> = []
  let driftIncidents = 0
  // SCAM-1 — till fraud watch: watch-and-warn only, one owner card per business per day.
  // SCAM-2 — daily money check: till vs bank vs Xero; unknown sources said as unknown, never $0.
  const moneyCheck: Array<{ business_id: string; gaps: number; lines: string[]; decision_id: string | null; skipped?: string; error?: string }> = []
  // M108c — a cheaper delivery and a price that stayed the same. One card, nothing changed by it.
  const tillWeeks: Array<{ business_id: string; facts: number; decision_id: string | null; skipped?: string; error?: string }> = []
  const costFell: Array<{ business_id: string; items: number; decision_id: string | null; error?: string }> = []
  const tillWatch: Array<{ business_id: string; flags: number; cannot_check: string[]; decision_id: string | null; skipped?: string; error?: string }> = []

  for (const biz of businesses ?? []) {
    try {
      const result = await agent.run(biz.id, yesterday)
      if (result.errors.length > 0) errors++
      processed++
    } catch { errors++ }

    // Separate try: a drift check must not be lost because the agent above threw, and a failed
    // drift check must not mark the agent's run as failed. They answer different questions.
    try {
      const since = new Date(Date.now() - 86400000).toISOString()
      const report = await getPaymentDrift(biz.id, since)
      if (report.incidents.length > 0) {
        driftIncidents += report.incidents.length
        console.error('[reconciliation] PAYMENT DRIFT', biz.id, describeDrift(report), JSON.stringify(report.incidents.slice(0, 20)))
      }
      driftSummaries.push({ business_id: biz.id, summary: describeDrift(report), incidents: report.incidents })
    } catch (e) {
      // Reported as unknown, never as "no drift" — a check that could not run has found nothing.
      driftSummaries.push({ business_id: biz.id, summary: 'Payment drift could not be checked: ' + (e as Error).message, incidents: [] })
    }

    // SCAM-1 — separate try, same reason as the drift check: it answers a different question and
    // must neither be lost to, nor fail, the checks above. A failure is reported, never read as clean.
    try {
      const tz = await resolveBusinessTimezone(biz.id)
      const run = await runTillFraudWatch(supabaseAdmin, biz.id, tz)
      tillWatch.push({ business_id: biz.id, flags: run.result.flags.length, cannot_check: run.result.cannot_check.map(c => c.check), decision_id: run.decisionId, skipped: run.skipped })
    } catch (e) {
      tillWatch.push({ business_id: biz.id, flags: 0, cannot_check: ['all'], decision_id: null, error: (e as Error).message })
    }

    // MS-WATCH — Mondays: what has changed at the till over weeks.
    try { const run = await runTillWeeks(supabaseAdmin, biz.id, await resolveBusinessTimezone(biz.id)); tillWeeks.push({ business_id: biz.id, facts: run.facts, decision_id: run.decisionId, skipped: run.skipped }) }
    catch (e) { tillWeeks.push({ business_id: biz.id, facts: 0, decision_id: null, error: (e as Error).message }) }

    try { const run = await runCostFell(supabaseAdmin, biz.id); costFell.push({ business_id: biz.id, items: run.items, decision_id: run.decisionId }) }
    catch (e) { costFell.push({ business_id: biz.id, items: 0, decision_id: null, error: (e as Error).message }) }

    // SCAM-2 — after the agent above, so yesterday's daily_reconciliations row (tender split) exists.
    try {
      const tz = await resolveBusinessTimezone(biz.id)
      const run = await runDailyMoneyCheck(supabaseAdmin, biz.id, tz)
      moneyCheck.push({ business_id: biz.id, gaps: run.result.gaps.length, lines: run.result.lines, decision_id: run.decisionId, skipped: run.skipped })
    } catch (e) {
      moneyCheck.push({ business_id: biz.id, gaps: 0, lines: ['Money check could not run: ' + (e as Error).message], decision_id: null, error: (e as Error).message })
    }
  }

  return NextResponse.json({
    till_weeks: tillWeeks,
    cost_fell: costFell,
    ok: true, processed, errors,
    businesses: businesses?.length ?? 0,
    date: yesterday.toISOString().slice(0, 10),
    payment_drift: { incidents: driftIncidents, businesses: driftSummaries },
    till_watch: tillWatch,
    money_check: moneyCheck,
  })
}
