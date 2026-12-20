export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher, onUTCDate } from '@/lib/cron/dispatch'
import { GET as sendScheduledReports } from '@/app/api/cron/send-scheduled-reports/route'
import { GET as councilSession } from '@/app/api/cron/council-session/route'
import { GET as reconciliation } from '@/app/api/cron/reconciliation/route'
import { GET as supplierNegotiation } from '@/app/api/cron/supplier-negotiation/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 20:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h20', [
  { name: 'send-scheduled-reports', fn: sendScheduledReports },
  { name: 'council-session', fn: councilSession },
  { name: 'reconciliation', fn: reconciliation },
  { name: 'supplier-negotiation', fn: supplierNegotiation, gate: onUTCDate(1) },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
