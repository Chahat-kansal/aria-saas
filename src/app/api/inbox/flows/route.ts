export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { activeStaff, loadDoc, mutateDoc } from '@/lib/inbox/store'
import { FLOWS_AGENT_TYPE, FLOW_TEMPLATES, MAX_FLOWS, STEP_TYPES, TRIGGERS, allowedSteps, normaliseFlowsDoc, validateFlow, type Flow } from '@/lib/inbox/flows'

/** INBOX-1 P4 — automations: list / save / delete one, with templates and the recent run log. */
async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const [doc, staff] = await Promise.all([loadDoc(businessId, FLOWS_AGENT_TYPE).then(d => normaliseFlowsDoc(d.config)), activeStaff(businessId)])
  return NextResponse.json({
    flows: doc.flows, log: doc.log.slice().reverse(), waiting: doc.runs.length,
    templates: FLOW_TEMPLATES, triggers: TRIGGERS, steps: STEP_TYPES,
    allowed: Object.fromEntries(TRIGGERS.map(t => [t, allowedSteps(t)])), staff,
  })
}

const Save = z.object({ flow: z.record(z.unknown()) })
async function _PUT(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Save)
  if ('error' in v) return v.error
  const { flow, errors } = validateFlow(v.data.flow as Partial<Flow>)
  if (!flow) return NextResponse.json({ error: errors.join(' '), errors }, { status: 400 })
  // An assign step may only name THIS business's active staff.
  const named = flow.steps.map(s => s.assign_to).filter((a): a is string => !!a && a !== 'round_robin')
  if (named.length) {
    const ids = new Set((await activeStaff(businessId)).map(s => s.id))
    if (named.some(a => !ids.has(a))) return NextResponse.json({ error: 'Assign step names someone who is not on your active staff.' }, { status: 400 })
  }
  const cur = normaliseFlowsDoc((await loadDoc(businessId, FLOWS_AGENT_TYPE)).config)
  if (!cur.flows.some(f => f.id === flow.id) && cur.flows.length >= MAX_FLOWS) return NextResponse.json({ error: 'You have the maximum of ' + MAX_FLOWS + ' automations.' }, { status: 400 })
  const { doc } = await mutateDoc(businessId, FLOWS_AGENT_TYPE, normaliseFlowsDoc, d => {
    const exists = d.flows.some(f => f.id === flow.id)
    return { doc: { ...d, flows: exists ? d.flows.map(f => (f.id === flow.id ? flow : f)) : [...d.flows, flow].slice(0, MAX_FLOWS) } }
  })
  return NextResponse.json({ flow, flows: doc.flows })
}

const Del = z.object({ id: z.string().min(1).max(64) })
async function _DELETE(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Del)
  if ('error' in v) return v.error
  // Removes the owner's own automation definition (and its pending waits) — not customer data.
  const { doc } = await mutateDoc(businessId, FLOWS_AGENT_TYPE, normaliseFlowsDoc, d => ({ doc: { ...d, flows: d.flows.filter(f => f.id !== v.data.id), runs: d.runs.filter(r => r.flow_id !== v.data.id) } }))
  return NextResponse.json({ flows: doc.flows })
}

export const GET = withBusinessContext('inbox/flows', _GET)
export const PUT = withBusinessContext('inbox/flows', _PUT)
export const DELETE = withBusinessContext('inbox/flows', _DELETE)
