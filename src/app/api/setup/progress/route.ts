export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'
import { readLifecycleCounts, type LifecycleCounts } from '@/lib/aria/business-lifecycle'

// M21 — mark one setup task done/undone, or dismiss the guide. The handler keeps its own messages.
const SetupProgressBody = z.object({
  task_key: z.string().nullish(),
  completed: zFlag.nullish(),
  dismissed: zFlag.nullish(),
}).passthrough()

const TASK_KEYS = ['add_product', 'test_sale', 'set_hours', 'invite_staff', 'connect_google'] as const
type TaskKey = typeof TASK_KEYS[number]

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabase.from('businesses')
    .select('id, google_business_url')
    .eq('user_id', user.id).eq('is_active', true)
    .order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'No business' }, { status: 404 })

  // Cross-check real data to auto-complete tasks.
  // BRAIN-QUALITY-3 P1 — the counts come from the ONE lifecycle reader (business-lifecycle.ts), the
  // same fact Aria's brain now reasons from, so the checklist and the brain cannot disagree. This
  // also fixes the staff count: the inline query filtered staff_members by `is_active`, a column
  // that table does not have; the error was discarded and "Invite a staff member" never ticked.
  let counts: LifecycleCounts
  try {
    counts = await readLifecycleCounts(biz.id)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  const { data: progress, error: progressErr } = await supabaseAdmin.from('business_setup_progress').select('*').eq('business_id', biz.id).maybeSingle()
  if (progressErr) return NextResponse.json({ error: progressErr.message }, { status: 500 })

  const autoCompleted: TaskKey[] = []
  if (counts.product_count > 0) autoCompleted.push('add_product')
  if (counts.completed_sales_total > 0) autoCompleted.push('test_sale')
  if (counts.hours_count > 0) autoCompleted.push('set_hours')
  if (counts.staff_count > 0) autoCompleted.push('invite_staff')
  if (biz.google_business_url) autoCompleted.push('connect_google')

  const stored: TaskKey[] = progress?.completed_tasks ?? []
  const completedTasks = Array.from(new Set([...stored, ...autoCompleted]))

  // LIVE-REPAIR-4 — a failed progress write answers 500 rather than progress that was never stored.
  if (!progress) {
    const { error: insertErr } = await supabaseAdmin.from('business_setup_progress').insert({
      business_id: biz.id,
      user_id: user.id,
      completed_tasks: completedTasks,
      dismissed: false,
    })
    if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 500 })
  } else if (autoCompleted.length > stored.length) {
    const { error: updateErr } = await supabaseAdmin.from('business_setup_progress').update({
      completed_tasks: completedTasks,
      updated_at: new Date().toISOString(),
    }).eq('business_id', biz.id)
    if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 })
  }

  return NextResponse.json({
    business_id: biz.id,
    completed_tasks: completedTasks,
    dismissed: progress?.dismissed ?? false,
    all_tasks: TASK_KEYS,
  })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabase.from('businesses')
    .select('id').eq('user_id', user.id).eq('is_active', true)
    .order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'No business' }, { status: 404 })

  const parsed = await validateBody(req, SetupProgressBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  // LIVE-REPAIR-4 C3 — a failed read must not upsert an empty task list over the stored one, and a
  // failed write must not answer ok:true.
  const { data: current, error: currentErr } = await supabaseAdmin.from('business_setup_progress')
    .select('completed_tasks').eq('business_id', biz.id).maybeSingle()
  if (currentErr) return NextResponse.json({ error: currentErr.message }, { status: 500 })

  const existing: string[] = current?.completed_tasks ?? []

  if (body.dismissed !== undefined) {
    const { error: dismissErr } = await supabaseAdmin.from('business_setup_progress').upsert({
      business_id: biz.id, user_id: user.id,
      completed_tasks: existing, dismissed: body.dismissed,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id' })
    if (dismissErr) return NextResponse.json({ error: dismissErr.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  if (body.task_key) {
    let updated = [...existing]
    if (body.completed && !updated.includes(body.task_key)) {
      updated.push(body.task_key)
    } else if (!body.completed) {
      updated = updated.filter(t => t !== body.task_key)
    }
    const { error: taskErr } = await supabaseAdmin.from('business_setup_progress').upsert({
      business_id: biz.id, user_id: user.id,
      completed_tasks: updated,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id' })
    if (taskErr) return NextResponse.json({ error: taskErr.message }, { status: 500 })
    return NextResponse.json({ ok: true, completed_tasks: updated })
  }

  return NextResponse.json({ error: 'Provide task_key or dismissed' }, { status: 400 })
}

export const GET = withErrorCapture('setup/progress', _GET)
export const PATCH = withErrorCapture('setup/progress', _PATCH)
