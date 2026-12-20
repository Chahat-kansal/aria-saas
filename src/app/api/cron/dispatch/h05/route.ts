export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as priceSchedules } from '@/app/api/cron/price-schedules/route'
import { GET as ariaHealthMonitor } from '@/app/api/cron/aria-health-monitor/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 05:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h05', [
  { name: 'price-schedules', fn: priceSchedules },
  { name: 'aria-health-monitor', fn: ariaHealthMonitor },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
