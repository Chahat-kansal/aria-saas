export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { requireOwner } from '@/lib/staff/owner-only'
import { agentSwitch, mergeSwitch } from '@/lib/agents/switch'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { SWITCH } from '@/lib/social/till-draft-store'

/** The owner's on and off for drafts made from the till. */
async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const s = await agentSwitch(o.business_id, SWITCH)
  return s.known ? NextResponse.json({ on: s.on }) : NextResponse.json({ error: 'This setting could not be read. Please try again.' }, { status: 500 })
}
async function _PATCH(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const body = await validateBody(req, z.object({ on: z.boolean() }))
  if ('error' in body) return body.error
  const had = await supabaseAdmin.from('agent_settings').select('enabled, config').eq('business_id', o.business_id).eq('agent_type', SWITCH).maybeSingle()
  if (had.error) return NextResponse.json({ error: 'This setting could not be read, so nothing was saved. Please try again.' }, { status: 500 })
  const { error } = await supabaseAdmin.from('agent_settings').upsert({ business_id: o.business_id, agent_type: SWITCH, ...mergeSwitch(had.data, { enabled: body.data.on }) as { enabled: boolean; config: never }, updated_at: new Date().toISOString() }, { onConflict: 'business_id,agent_type' })
  if (error) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
  return NextResponse.json({ on: body.data.on })
}
export const GET = withErrorCapture('social/till-drafts', _GET)
export const PATCH = withErrorCapture('social/till-drafts', _PATCH)
