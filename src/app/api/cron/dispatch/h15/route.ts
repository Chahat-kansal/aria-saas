export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { GET as timesheetAutoApprove } from '@/app/api/cron/timesheet-auto-approve/route'
import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as hypothesisEngineBatchSubmit } from '@/app/api/cron/hypothesis-engine-batch-submit/route'
import { GET as marketPriceRefresh } from '@/app/api/cron/market-price-refresh/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 15:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
// AI-COST-2 — hypothesis-engine moved to the Batch API pattern (submit here, poll at h03 alongside
// daily-briefing-poll — see hypothesis-engine-batch-submit/-poll). The old realtime
// src/app/api/cron/hypothesis-engine/route.ts is left in place, untouched, just no longer scheduled.
export const GET = (req: Request) => runDispatcher(req, 'h15', [
  { name: 'hypothesis-engine-batch-submit', fn: hypothesisEngineBatchSubmit },
  { name: 'market-price-refresh', fn: marketPriceRefresh },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
  // TEAM-3 — clean timesheets approve themselves overnight, only where the owner switched that on (02:00 AEDT).
  { name: 'timesheet-auto-approve', fn: timesheetAutoApprove },
])
