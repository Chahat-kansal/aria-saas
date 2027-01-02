export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as rfmDaily } from '@/app/api/cron/rfm-daily/route'
import { GET as dailyBriefingSubmit } from '@/app/api/cron/daily-briefing-submit/route'
import { GET as memoryExtract } from '@/app/api/cron/memory-extract/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'
import { GET as dataChecks } from '@/app/api/cron/data-checks/route'

// BUGFIX-CRON-1 — dispatcher for 16:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h16', [
  { name: 'rfm-daily', fn: rfmDaily },
  { name: 'daily-briefing-submit', fn: dailyBriefingSubmit },
  { name: 'memory-extract', fn: memoryExtract },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
  // M146 — what must always be true in each shop's records. Last, and small: a minute at most.
  { name: 'data-checks', fn: dataChecks },
])
