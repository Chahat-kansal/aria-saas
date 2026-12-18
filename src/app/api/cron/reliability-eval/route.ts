export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { trackCron } from '@/app/api/cron/_lib/track-cron'
import { LIVE_SIP_BUSINESS_ID } from '@/lib/testing/test-business'
import { runReliability, NIGHTLY_OPTS } from '@/lib/aria/evals/reliability'
import { liveAnswerer, loadNightContext } from '@/lib/aria/evals/reliability-answerer'

/**
 * SUBSTRATE · MOVE 5 — NIGHTLY RELIABILITY SCORES (pass^k). Runs from dispatch/h17 (17:00 UTC =
 * 04:00 AEDT / 03:00 AEST — the quietest hour for a café).
 *
 * The fixed owner questions in `RELIABILITY_CASES`, k=5 times each, against Sip Café's real data,
 * through the lookup lane's real prompt and read-only tools (see reliability-answerer.ts for exactly
 * what is and is not the production path). Scored by the existing verifier plus exact expected
 * values; per-case pass@1, pass^5 and consistency are stored in `cron_runs.metadata` (no new table)
 * and logged as one structured line, so a later autonomy gate can read them.
 *
 * NEVER messages anyone and NEVER writes business data: the only writes are the gateway's
 * `aria_ai_calls` ledger rows (agent_key 'reliability_eval') and this run's `cron_runs` row.
 *
 * SPEND CEILING: 150 cents a night (NIGHTLY_OPTS), enforced by reserving each case's k runs at
 * worst case before starting them. Expected ~$0.56/night (scripts/ai-cost-model.json, key
 * `reliability_eval_nightly`).
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const bid = LIVE_SIP_BUSINESS_ID
  const summary = await trackCron('reliability-eval', async (mark) => {
    const night = await loadNightContext(bid)
    const s = await runReliability(liveAnswerer(bid, night), NIGHTLY_OPTS)
    mark({
      rowsAffected: s.cases.reduce((n, c) => n + c.runs, 0),
      metadata: { business_id: bid, ...s },
    })
    return s
  })

  // One structured line, so the result survives even if the cron_runs write was rejected
  // (trackCron logs but does not surface a failed update).
  console.log('[reliability-eval] ' + JSON.stringify({
    business_id: bid,
    k: summary.k,
    meanPassAt1: summary.meanPassAt1,
    passHatKRate: summary.passHatKRate,
    casesFullyChecked: summary.casesFullyChecked,
    complete: summary.complete,
    spentCents: summary.spentCents,
    stoppedBy: summary.stoppedBy,
    cases: summary.cases.map(c => ({ id: c.id, passAt1: c.passAt1, passHatK: c.passHatK, consistency: c.consistency, reasons: c.reasons })),
  }))

  return NextResponse.json({ ok: true, ...summary })
}
