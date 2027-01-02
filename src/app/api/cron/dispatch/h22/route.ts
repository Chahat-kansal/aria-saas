export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher, onUTCDay } from '@/lib/cron/dispatch'
import { GET as competitorMonitor } from '@/app/api/cron/competitor-monitor/route'
import { GET as basMonitor } from '@/app/api/cron/bas-monitor/route'
import { GET as weeklyReport } from '@/app/api/cron/weekly-report/route'
import { GET as silentBlankCheck } from '@/app/api/cron/silent-blank-check/route'
import { GET as aiFailoverAlertCheck } from '@/app/api/cron/ai-failover-alert-check/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'
import { GET as tillDrafts } from '@/app/api/cron/till-drafts/route'

// BUGFIX-CRON-1 — dispatcher for 22:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
// MONITOR-1 — 22:00 UTC = ~8am AEST, one of 3 daily silent-blank-check runs
// (also h02, h06) folded into existing dispatch hours; no new cron entries.
export const GET = (req: Request) => runDispatcher(req, 'h22', [
  { name: 'competitor-monitor', fn: competitorMonitor },
  { name: 'bas-monitor', fn: basMonitor },
  { name: 'weekly-report', fn: weeklyReport, gate: onUTCDay(0) },
  { name: 'silent-blank-check', fn: silentBlankCheck },
  { name: 'ai-failover-alert-check', fn: aiFailoverAlertCheck },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
  // M204 — one post draft a shop at most, from yesterday's till. Waits for the owner.
  { name: 'till-drafts', fn: tillDrafts },
])
