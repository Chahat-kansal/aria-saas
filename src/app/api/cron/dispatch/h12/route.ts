export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as sendScheduledCampaigns } from '@/app/api/cron/send-scheduled-campaigns/route'
import { GET as wasteReconcile } from '@/app/api/cron/waste-reconcile/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 12:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h12', [
  { name: 'send-scheduled-campaigns', fn: sendScheduledCampaigns },
  { name: 'waste-reconcile', fn: wasteReconcile },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
