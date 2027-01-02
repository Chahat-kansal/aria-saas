export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher, onUTCDay } from '@/lib/cron/dispatch'
import { GET as nightlySync } from '@/app/api/cron/nightly-sync/route'
import { GET as ariaBrain } from '@/app/api/cron/aria-brain/route'
import { GET as seoVerifyFixes } from '@/app/api/cron/seo-verify-fixes/route'
import { GET as xeroSync } from '@/app/api/cron/xero-sync/route'
import { GET as wasteNoonCheck } from '@/app/api/cron/waste-noon-check/route'
import { GET as industryBenchmarks } from '@/app/api/cron/industry-benchmarks/route'
import { GET as peerFigures } from '@/app/api/cron/peer-figures/route'
import { GET as silentBlankCheck } from '@/app/api/cron/silent-blank-check/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 02:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
// MONITOR-1 — 02:00 UTC = ~12pm AEST, one of 3 daily silent-blank-check runs
// (also h22, h06) folded into existing dispatch hours; no new cron entries.
export const GET = (req: Request) => runDispatcher(req, 'h02', [
  { name: 'nightly-sync', fn: nightlySync },
  { name: 'aria-brain', fn: ariaBrain },
  { name: 'seo-verify-fixes', fn: seoVerifyFixes },
  { name: 'xero-sync', fn: xeroSync },
  { name: 'waste-noon-check', fn: wasteNoonCheck },
  { name: 'industry-benchmarks', fn: industryBenchmarks, gate: onUTCDay(0) },
  // BEAT-THEM-1 — only shops whose owner said yes to being compared.
  { name: 'peer-figures', fn: peerFigures, gate: onUTCDay(0) },
  { name: 'silent-blank-check', fn: silentBlankCheck },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
