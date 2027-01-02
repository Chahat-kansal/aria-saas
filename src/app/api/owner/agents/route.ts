export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { AGENT_COLUMNS, agentManager, type AgentTask } from '@/lib/aria/agents/gate'
import { agentCard } from '@/lib/aria/agents/card'
import { GALLERY, galleryFor } from '@/lib/aria/agents/gallery'
import { hireRole } from '@/lib/aria/agents/hire'
import { describeSchedule } from '@/lib/aria/proactive/schedule'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'
import { z } from 'zod'

// GET /api/owner/agents?business_id=X — the agents (standing jobs) this business has.
async function _GET(req: Request) {
  const q = validateQuery(req, z.object({ business_id: z.string().optional() }).passthrough())
  if ('error' in q) return q.error
  const business_id = q.data.business_id
  const who = await agentManager(business_id)
  if (who instanceof NextResponse) return who
  const { data, error } = await supabaseAdmin.from('aria_user_tasks').select(AGENT_COLUMNS).eq('business_id', business_id!).not('schedule', 'is', null).order('created_at', { ascending: true }).limit(200)
  if (error) { console.error('[owner/agents] list not read:', error.message); return NextResponse.json({ error: 'Your agents could not be read just now. Try again.' }, { status: 503 }) }
  const [biz, own] = await Promise.all([
    supabaseAdmin.from('businesses').select('industry').eq('id', business_id!).maybeSingle(),
    supabaseAdmin.from('aria_skills').select('id, name, system_prompt_addition, allowed_tools, enabled').eq('business_id', business_id!).eq('kind', 'agent').order('created_at', { ascending: true }).limit(50),
  ])
  if (biz.error) console.error('[owner/agents] kind of business not read (gallery keeps its usual order):', biz.error.message)
  if (own.error) console.error('[owner/agents] chat agents not read:', own.error.message)
  const agents = (data ?? []) as AgentTask[], hired = new Set(agents.map(a => a.spec?.role))
  return NextResponse.json({
    agents: agents.map(agentCard),
    gallery: galleryFor(biz.data?.industry as string | null).map(g => ({ id: g.id, name: g.name, does: g.does, good_for: g.good_for, when: describeSchedule(g.schedule), hired: hired.has(g.id) })),
    /** Ones the owner described in chat. They shape Aria's answers; they have no runs of their own. Null = could not be read. */
    chat_agents: own.error ? null : (own.data ?? []).map(s => ({ id: s.id, name: s.name, told: s.system_prompt_addition, enabled: s.enabled !== false, may_change: ((s.allowed_tools as string[] | null) ?? []).length > 0 })),
  })
}

// POST — hire one from the gallery. Pressing twice never makes a twin (hireRole).
async function _POST(req: Request) {
  const parsed = await validateOptionalBody(req, z.object({ business_id: z.string(), hire: z.string() }).passthrough())
  if ('error' in parsed) return parsed.error
  const who = await agentManager(parsed.data.business_id)
  if (who instanceof NextResponse) return who
  const pick = GALLERY.find(g => g.id === parsed.data.hire)
  if (!pick) return NextResponse.json({ error: 'That agent is not in the gallery.' }, { status: 400 })
  const r = await hireRole(parsed.data.business_id, pick, pick.schedule, 'Picked from the gallery')
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: pick.name + ' could not be added just now. Try again in a minute.' }, { status: 503 })
}
export const POST = withErrorCapture('owner/agents', _POST)
export const GET = withErrorCapture('owner/agents', _GET)
