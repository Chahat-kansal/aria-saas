export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { GET as goalCheck } from '@/app/api/cron/goal-check/route'
import { runDispatcher, onUTCDay } from '@/lib/cron/dispatch'
import { GET as labourOptimisation } from '@/app/api/cron/labour-optimisation/route'
import { GET as inventoryFinancing } from '@/app/api/cron/inventory-financing/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 19:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h19', [
  { name: 'labour-optimisation', fn: labourOptimisation },
  { name: 'inventory-financing', fn: inventoryFinancing, gate: onUTCDay(0) },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
  // V14 — each goal once a week, by code. Monday morning in Australia.
  { name: 'goal-check', fn: goalCheck },
])
