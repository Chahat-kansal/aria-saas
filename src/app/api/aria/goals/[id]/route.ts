export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { markFood, readGoalNotes, splitFood, withFood } from '@/lib/aria/goals/weekly-run'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateGoal, GOAL_COLUMNS } from '@/lib/aria/goals/goals'
import { LIBRARY_COLUMNS } from '@/lib/aria/files/library'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

/**
 * PARITY-FEAT-1 P4 (G1, G2, G5) — one goal.
 *   GET   → { goal, chats: [{id,title,last_message_at}], files: [...] } — what sits inside it.
 *            Private chats and their files are never listed.
 *   PATCH { title?, instructions?, target_*?, baseline_value?, period_*?, status? } → the saved goal.
 *            status 'archived' stamps archived_at (the CHECK); there is no delete — archive instead.
 */
type Ctx = { params: Promise<{ id: string }> | { id: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GoalPatch = z.object({}).passthrough()   // WALL 11; validateGoal() is the rule
async function idOf(ctx: Ctx) { const p = 'then' in ctx.params ? await ctx.params : ctx.params; return String(p.id ?? '') }

async function _GET(_req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const id = await idOf(ctx)
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: goal, error } = await supabaseAdmin.from('aria_goals').select(GOAL_COLUMNS).eq('id', id).eq('business_id', bid).maybeSingle()
  if (error) return NextResponse.json({ error: 'That goal could not be read.' }, { status: 500 })
  if (!goal) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [c, f] = await Promise.all([
    supabaseAdmin.from('aria_conversations').select('id, title, last_message_at').eq('business_id', bid).eq('goal_id', id)
      .is('deleted_at', null).eq('is_incognito', false).order('last_message_at', { ascending: false }).limit(50),
    supabaseAdmin.from('aria_tenant_files').select(LIBRARY_COLUMNS).eq('business_id', bid).eq('goal_id', id)
      .eq('status', 'ready').is('deleted_at', null).is('purge_after', null).order('created_at', { ascending: false }).limit(100),
  ])
  if (c.error || f.error) {
    console.error('[aria/goals/id] contents read failed:', c.error?.message ?? f.error?.message)
    return NextResponse.json({ error: 'What is in this goal could not be read.' }, { status: 500 })
  }
  let shown = goal as { id: string; target_metric: string | null }
  if (goal.target_metric === 'custom') { try { shown = withFood(shown, await readGoalNotes(bid)) } catch (e) { console.error('[aria/goals/id] notes not read:', (e as Error).message) } }
  return NextResponse.json({ goal: shown, chats: c.data ?? [], files: f.data ?? [] })
}

async function _PATCH(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const id = await idOf(ctx)
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const body = await validateBody(req, GoalPatch)
  if ('error' in body) return body.error
  const { data: current, error: rErr } = await supabaseAdmin.from('aria_goals').select(GOAL_COLUMNS).eq('id', id).eq('business_id', bid).maybeSingle()
  if (rErr) return NextResponse.json({ error: 'That goal could not be read, so nothing changed.' }, { status: 500 })
  if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const split = splitFood(body.data)
  const v = validateGoal(split.body, current as Record<string, unknown>, new Date().toISOString())
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })
  if (split.food !== null) { try { await markFood(bid, id, split.food) } catch (e) { console.error('[aria/goals/id] not noted:', (e as Error).message); return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500 }) } }
  const { data, error } = await supabaseAdmin.from('aria_goals').update(v.row).eq('id', id).eq('business_id', bid).select(GOAL_COLUMNS).maybeSingle()
  if (error || !data) {
    console.error('[aria/goals/id] save failed:', error?.message ?? 'no row')
    return NextResponse.json({ error: 'Your change was not saved. Try again.' }, { status: 500 })
  }
  return NextResponse.json({ goal: split.food ? { ...data, target_metric: 'food_cost_pct' } : data })
}

export const GET = withBusinessContext('aria/goals/id', _GET)
export const PATCH = withBusinessContext('aria/goals/id', _PATCH)
