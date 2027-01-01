export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher } from '@/lib/cron/dispatch'
import { GET as leaveAccrual } from '@/app/api/cron/leave-accrual/route'
import { GET as markOverdue } from '@/app/api/cron/mark-overdue/route'
import { GET as invoiceChase } from '@/app/api/cron/invoice-chase/route'
import { GET as xeroAutoSync } from '@/app/api/cron/xero-auto-sync/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'
import { GET as rosterPatterns } from '@/app/api/cron/roster-patterns/route'

// BUGFIX-CRON-1 — dispatcher for 01:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
export const GET = (req: Request) => runDispatcher(req, 'h01', [
  { name: 'leave-accrual', fn: leaveAccrual },
  // TEAM-5 — repeating roster patterns, filled four weeks ahead as drafts.
  { name: 'roster-patterns', fn: rosterPatterns },
  { name: 'mark-overdue', fn: markOverdue },
  // MS-MONEY (M109) — the owner's own chase texts, after the day's overdue invoices are marked.
  { name: 'invoice-chase', fn: invoiceChase },
  { name: 'xero-auto-sync', fn: xeroAutoSync },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
