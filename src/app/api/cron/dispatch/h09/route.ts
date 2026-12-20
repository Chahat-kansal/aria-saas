export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as publishScheduled } from '@/app/api/cron/publish-scheduled/route'
import { GET as loyaltyBirthday } from '@/app/api/cron/loyalty-birthday/route'
import { GET as timedPrices } from '@/app/api/cron/timed-prices/route'
import { GET as trialWarnings } from '@/app/api/cron/trial-warnings/route'
import { GET as invoicesRecurring } from '@/app/api/cron/invoices-recurring/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 09:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h09', [
  { name: 'publish-scheduled', fn: publishScheduled },
  { name: 'loyalty-birthday', fn: loyaltyBirthday },
  { name: 'timed-prices', fn: timedPrices },
  { name: 'trial-warnings', fn: trialWarnings },
  { name: 'invoices-recurring', fn: invoicesRecurring },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
