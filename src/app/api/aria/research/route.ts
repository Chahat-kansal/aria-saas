export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { waitUntil } from '@vercel/functions'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { recordEvent } from '@/lib/moat/recordEvent'
import { resolveSearchConfig } from '@/lib/aria/search/config'
import { NOT_CONNECTED_TEXT, searchLimitText } from '@/lib/aria/search'

/**
 * PARITY-RESEARCH P3 — POST /api/aria/research { question, conversation_id? } → { task_id }.
 *
 * Starts a research task on the EXISTING durable runner: one `aria_user_tasks` row (spec.kind =
 * 'research') dispatched to /api/aria/process-user-task with waitUntil — exactly how the Ask
 * background lane and the Jobs tab queue work. The business is the caller's own (withBusinessContext).
 *
 * Refuses up front, in plain words, when research could not do anything: web search not connected,
 * the day's search limit already spent, or two research tasks already running for this business.
 */
const MAX_RUNNING = 2

// WALL 11 — the body has a schema. Unknown keys pass through (house rule); odd values are handled below.
const StartBody = z.object({ question: z.unknown().optional(), conversation_id: z.unknown().optional() }).passthrough()

async function _POST(req: Request, _ctx: unknown, biz: { businessId: string; userId: string }) {
  const parsed = await validateBody(req, StartBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1_000) : ''
  if (question.length < 4) return NextResponse.json({ error: 'Type the question you want researched.' }, { status: 400 })
  const conversationId = typeof body.conversation_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.conversation_id) ? body.conversation_id : null

  if (resolveSearchConfig().provider === 'none') return NextResponse.json({ error: NOT_CONNECTED_TEXT, not_configured: true }, { status: 409 })

  const { checkSpendAllowed } = await import('@/lib/aria/cost-guard')
  const spend = await checkSpendAllowed(biz.businessId, 'web_search', 1)
  if (!spend.allowed) return NextResponse.json({ error: searchLimitText(spend.reason), limit_reached: true }, { status: 429 })

  const { data: running, error: runErr } = await supabaseAdmin.from('aria_user_tasks').select('id, spec')
    .eq('business_id', biz.businessId).in('status', ['queued', 'running'])
  if (runErr) return NextResponse.json({ error: 'Could not check running research: ' + runErr.message }, { status: 500 })
  const researchRunning = (running ?? []).filter(r => (r.spec as { kind?: string } | null)?.kind === 'research').length
  if (researchRunning >= MAX_RUNNING) {
    return NextResponse.json({ error: 'Two research tasks are already running — let one finish (or cancel it) first.' }, { status: 429 })
  }

  const { data: row, error } = await supabaseAdmin.from('aria_user_tasks').insert({
    business_id: biz.businessId,
    title: 'Research: ' + question.replace(/\s+/g, ' ').slice(0, 100),
    task_prompt: question,
    status: 'queued',
    notify_email: false,
    created_by: 'owner',
    spec: { kind: 'research', question, conversation_id: conversationId },
    steps: [{ label: 'Waiting to start', state: 'pending' }],
  }).select('id').maybeSingle()
  if (error || !row?.id) return NextResponse.json({ error: 'Could not start the research: ' + (error?.message ?? 'no id') }, { status: 500 })

  await recordEvent({ business_id: biz.businessId, entity_type: 'job', entity_id: row.id as string, event_type: 'job_created', actor: 'owner' })
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  const cronSec = process.env.CRON_SECRET ?? ''
  waitUntil(
    fetch(appUrl + '/api/aria/process-user-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cron-secret': cronSec },
      body: JSON.stringify({ task_id: row.id, business_id: biz.businessId }),
    }).catch(e => console.error('[aria/research] dispatch failed:', (e as Error).message)),
  )
  return NextResponse.json({ task_id: row.id, status: 'queued' })
}

export const POST = withBusinessContext('aria/research', _POST)
