export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { messageAgent } from '@/lib/aria/agents/message-agent'
import { automationAgent } from '@/lib/aria/agents/automation-agent'
import { writeAutomationMemory } from '@/lib/aria/agents/automation-agent'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — approve or dismiss one agent action. The handler keeps its own 'action_id and decision required'.
const ApproveActionBody = z.object({
  action_id: z.string().nullish(),
  decision: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, ApproveActionBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { action_id, decision } = body
  if (!action_id || !decision) return NextResponse.json({ error: 'action_id and decision required' }, { status: 400 })

  const { data: action, error: readErr } = await supabaseAdmin.from('aria_agent_actions')
    .select('*')
    .eq('id', action_id)
    .maybeSingle()

  if (readErr) return NextResponse.json({ error: 'That could not be read just now, so nothing was changed. Try again.' }, { status: 503 })
  if (!action) return NextResponse.json({ error: 'Action not found' }, { status: 404 })

  // Verify business ownership
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', action.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (decision === 'dismiss') {
    // M23 (RULE 7) — both answers discarded a refused write and said ok, so the row "stayed pending" after an approval.
    const { error: noErr } = await supabaseAdmin.from('aria_agent_actions').update({
      approved: false, approved_at: new Date().toISOString(), approved_by: user.id,
    }).eq('id', action_id)
    if (noErr) return NextResponse.json({ error: 'Your answer was not saved. Try again.' }, { status: 503 })

    // Write rejection to memory for learning
    if (action.agent_name === 'automation_agent' && action.action_output?.triggered) {
      for (const t of (action.action_output.triggered as Array<{ automation: string }>) ?? []) {
        await writeAutomationMemory(action.business_id, t.automation, 'rejected').catch(() => null)
      }
    }

    return NextResponse.json({ ok: true, executed: false })
  }

  // Approve: mark approved and execute
  // Nothing is carried out unless the yes itself was kept.
  const { error: yesErr } = await supabaseAdmin.from('aria_agent_actions').update({
    approved: true, approved_at: new Date().toISOString(), approved_by: user.id,
  }).eq('id', action_id)
  if (yesErr) return NextResponse.json({ error: 'Your answer was not saved, so nothing was done. Try again.' }, { status: 503 })

  let executed = false
  try {
    if (action.agent_name === 'message_agent') {
      const intent = (action.action_input as Record<string, unknown>)?.intent as string ?? 'follow up'
      await messageAgent(intent, action.business_id)
      executed = true
    } else if (action.agent_name === 'automation_agent') {
      const recs = ((action.action_input as Record<string, unknown>)?.recommendations as string[]) ?? []
      await automationAgent(recs, action.business_id)
      executed = true
    }

    if (executed) {
      await supabaseAdmin.from('aria_agent_actions').update({
        executed: true, executed_at: new Date().toISOString(),
      }).eq('id', action_id)
    }
  } catch (e) {
    noted(await supabaseAdmin.from('aria_agent_actions').update({
      error_detail: (e as Error).message,
    }).eq('id', action_id), 'aria_agent_actions update')
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, executed })
}

export const POST = withErrorCapture('aria/approve-action', _POST)
