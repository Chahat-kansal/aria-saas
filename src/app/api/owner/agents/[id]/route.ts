export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'
import { AGENT_COLUMNS, agentManager, readAgent, type AgentTask } from '@/lib/aria/agents/gate'
import { agentCard } from '@/lib/aria/agents/card'
import { changeAgent, goBack, validAgentCap, versionsOf } from '@/lib/aria/agents/versions'
import { eventOf } from '@/lib/aria/agents/events'
import { runsOf, spentThisMonth } from '@/lib/aria/agents/spend'
import { practiceRun } from '@/lib/aria/agents/practice'
import { describeSchedule } from '@/lib/aria/proactive/schedule'

type Params = { params: Promise<{ id: string }> | { id: string } }
const Body = z.object({ business_id: z.string(), enabled: z.boolean().optional(), schedule: z.string().optional(), cap_cents: z.number().nullable().optional(), back_to: z.number().int().optional() }).passthrough()
const gone = () => NextResponse.json({ error: 'That agent is not here any more.' }, { status: 404 })

// GET — its runs, what it has cost this month, and its versions.
async function _GET(req: Request, { params }: Params) {
  const { id } = await params
  const q = validateQuery(req, z.object({ business_id: z.string().optional() }).passthrough())
  if ('error' in q) return q.error
  const business_id = q.data.business_id
  const who = await agentManager(business_id)
  if (who instanceof NextResponse) return who
  const a = await readAgent(business_id!, id)
  if (!a) return gone()
  const [runs, spent] = await Promise.all([runsOf(business_id!, id), spentThisMonth(business_id!, id)])
  return NextResponse.json({ agent: agentCard(a), runs, spent, versions: versionsOf(a).map(v => ({ ...v, when: describeSchedule(v.schedule) })).reverse() })
}

// POST — a practice run: what it would do now. Writes nothing, sends nothing, costs nothing.
async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const parsed = await validateOptionalBody(req, Body)
  if ('error' in parsed) return parsed.error
  const who = await agentManager(parsed.data.business_id)
  if (who instanceof NextResponse) return who
  const a = await readAgent(parsed.data.business_id, id)
  if (!a) return gone()
  try { return NextResponse.json({ practice: await practiceRun(a.business_id, a) }) } catch (e) {
    console.error('[owner/agents] practice run failed:', (e as Error).message)
    return NextResponse.json({ error: 'The practice run could not read your records just now. Nothing was changed.' }, { status: 503 })
  }
}

// PATCH — on or off, its time, its monthly limit, or back to an earlier version.
async function _PATCH(req: Request, { params }: Params) {
  const { id } = await params
  const parsed = await validateOptionalBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, who = await agentManager(b.business_id)
  if (who instanceof NextResponse) return who
  const a = await readAgent(b.business_id, id)
  if (!a) return gone()
  const now = new Date()
  let save: Record<string, unknown> | null = null
  if (b.back_to !== undefined) save = goBack(a, b.back_to, who.who, now)
  else if (b.cap_cents !== undefined) {
    if (b.cap_cents !== null && !validAgentCap(b.cap_cents)) return NextResponse.json({ error: 'A limit is from US$0.10 to US$500 a month.' }, { status: 400 })
    save = changeAgent(a, { cap_cents: b.cap_cents }, who.who, b.cap_cents === null ? 'Limit taken off' : 'Limit US$' + (b.cap_cents / 100).toFixed(2) + ' a month', now)
  } else if (b.schedule !== undefined) {
    if (!/^(daily|weekdays|mon|tue|wed|thu|fri|sat|sun|monthly_(0[1-9]|1\d|2[0-8]))_([01]\d|2[0-3]):[0-5]\d$/.test(b.schedule) && !eventOf(b.schedule)) return NextResponse.json({ error: 'That start could not be used.' }, { status: 400 })
    save = changeAgent(a, { schedule: b.schedule }, who.who, 'Starts: ' + describeSchedule(b.schedule), now)
  }
  if (b.enabled !== undefined) {
    save = { ...(save ?? {}), enabled: b.enabled }
    // Turned back on: what happened while it was off does not start it.
    if (b.enabled && a.spec?.event_state) { const spec = { ...((save.spec as Record<string, unknown>) ?? a.spec) }; delete spec.event_state; save.spec = spec }
  }
  if (!save) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 })
  // updated_at guards against two people changing it at once: the later save is told, not silently lost.
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').update({ ...save, updated_at: now.toISOString() }).eq('id', id).eq('business_id', b.business_id).eq('updated_at', a.updated_at).select(AGENT_COLUMNS).maybeSingle()
  if (error) { console.error('[owner/agents] not saved:', error.message); return NextResponse.json({ error: 'That was not saved. Try again.' }, { status: 503 }) }
  if (!data) return NextResponse.json({ error: 'This agent was just changed or is running. Have another look and try again.' }, { status: 409 })
  return NextResponse.json({ agent: agentCard(data as AgentTask) })
}
export const GET = withErrorCapture('owner/agents/[id]', _GET)
export const POST = withErrorCapture('owner/agents/[id]', _POST)
export const PATCH = withErrorCapture('owner/agents/[id]', _PATCH)
