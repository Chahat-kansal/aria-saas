export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { runDispatcher, onUTCDay } from '@/lib/cron/dispatch'
import { GET as dailyBriefingPoll } from '@/app/api/cron/daily-briefing-poll/route'
import { GET as hypothesisEngineBatchPoll } from '@/app/api/cron/hypothesis-engine-batch-poll/route'
import { GET as syncEngagement } from '@/app/api/cron/sync-engagement/route'
import { GET as signalEngine } from '@/app/api/cron/signal-engine/route'
import { GET as customerScoring } from '@/app/api/cron/customer-scoring/route'
import { GET as seoKeywordCheck } from '@/app/api/cron/seo-keyword-check/route'
import { GET as memoryConsolidate } from '@/app/api/cron/memory-consolidate/route'
import { GET as patternMemory } from '@/app/api/cron/pattern-memory/route'
import { GET as standingJobsScan } from '@/app/api/cron/standing-jobs-scan/route'
import { GET as proactiveTick } from '@/app/api/cron/proactive-tick/route'

// BUGFIX-CRON-1 — dispatcher for 03:00 UTC. Runs each job in-process (auth forwarded, per-job isolated).
// AI-COST-2 — hypothesis-engine-batch-poll added alongside daily-briefing-poll (same ~11h
// submit-to-poll margin from their shared h15/h16 submit hours).
export const GET = (req: Request) => runDispatcher(req, 'h03', [
  { name: 'daily-briefing-poll', fn: dailyBriefingPoll },
  { name: 'hypothesis-engine-batch-poll', fn: hypothesisEngineBatchPoll },
  { name: 'sync-engagement', fn: syncEngagement },
  { name: 'signal-engine', fn: signalEngine },
  { name: 'customer-scoring', fn: customerScoring },
  { name: 'seo-keyword-check', fn: seoKeywordCheck },
  { name: 'pattern-memory', fn: patternMemory, gate: onUTCDay(1) },
  // M138 (MEMORY-DEDUPE-1) — written long ago and never scheduled. It joins twin memories and deletes nothing (M35). No model call.
  { name: 'memory-consolidate', fn: memoryConsolidate, gate: onUTCDay(1) },
  // PARITY-12 P2 — standing jobs fire at the venue's own hour, so the scan runs every hour (idempotent per venue day).
  { name: 'standing-jobs-scan', fn: standingJobsScan },
  // PARITY-12 P3 — owner rules/approvals, decision nudges, morning brief, weekly recap (venue clock, opt-in, idempotent).
  { name: 'proactive-tick', fn: proactiveTick },
])
