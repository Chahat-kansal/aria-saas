export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as outcomeCheck } from '@/app/api/cron/outcome-check/route'
import { GET as reliabilityEval } from '@/app/api/cron/reliability-eval/route'
import { GET as purgeIncognito } from '@/app/api/cron/purge-incognito/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'
import { GET as dataExports } from '@/app/api/cron/data-exports/route'

// BUGFIX-CRON-1 — dispatcher for 17:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h17', [
  { name: 'outcome-check', fn: outcomeCheck },
  // SUBSTRATE move 5 — nightly pass^k reliability run (04:00 AEDT). Read-only; ≤150c; ≤180s.
  { name: 'reliability-eval', fn: reliabilityEval },
  // PARITY-FEAT-1 P2 — private (incognito) chats past their 30-day keep period are deleted, ids logged.
  { name: 'purge-incognito', fn: purgeIncognito },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
  // PARITY-14+15 P2 — reruns stuck full-data exports; removes expired export zips (rows kept, marked expired).
  { name: 'data-exports', fn: dataExports },
])
