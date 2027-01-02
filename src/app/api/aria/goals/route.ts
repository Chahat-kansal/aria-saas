export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { markFood, readGoalNotes, splitFood, withFood, type GoalNotes } from '@/lib/aria/goals/weekly-run'
import { checkLine } from '@/lib/aria/goals/weekly'
import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateGoal, GOAL_COLUMNS } from '@/lib/aria/goals/goals'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

/**
 * PARITY-FEAT-1 P4 (G1) — goals.
 *   GET  → { goals: [...with chat_count, file_count] } (archived last; ?include_archived=1 to list them)
 *   POST { title, instructions?, target_metric?, target_value?, target_unit?, baseline_value?,
 *          period_start?, period_end? } → the new goal
 * Business-scoped, admin client after the ownership check (aria_goals is owner-SELECT RLS only).
 */
const GoalBody = z.object({}).passthrough()   // WALL 11 — read through a schema; validateGoal() is the rule

async function _GET(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const includeArchived = new URL(req.url).searchParams.get('include_archived') === '1'
  let q = supabaseAdmin.from('aria_goals').select(GOAL_COLUMNS).eq('business_id', bid)
  if (!includeArchived) q = q.neq('status', 'archived')
  const { data, error } = await q.order('created_at', { ascending: false }).limit(100)
  if (error) {
    console.error('[aria/goals] list failed:', error.message)
    return NextResponse.json({ error: 'Your goals could not be read.' }, { status: 500 })
  }
  // V14 — what each goal really measures, and last week's check. Unreadable: the goals still show, without it.
  const notes = await readGoalNotes(bid).catch((e: Error): GoalNotes => { console.error('[aria/goals] weekly checks not read:', e.message); return { goals: {} } })
  const goals = ((data ?? []) as Array<Record<string, unknown> & { id: string; target_metric: string | null }>).map(g => withFood(g, notes))
  const ids = goals.map(g => g.id)
  const chats = new Map<string, number>()
  const files = new Map<string, number>()
  if (ids.length > 0) {
    const [c, f] = await Promise.all([
      supabaseAdmin.from('aria_conversations').select('goal_id').eq('business_id', bid).in('goal_id', ids).is('deleted_at', null).eq('is_incognito', false),
      supabaseAdmin.from('aria_tenant_files').select('goal_id').eq('business_id', bid).in('goal_id', ids).is('deleted_at', null).is('purge_after', null),
    ])
    // A failed count is unknown (null), never 0.
    if (c.error) console.error('[aria/goals] chat counts failed:', c.error.message)
    if (f.error) console.error('[aria/goals] file counts failed:', f.error.message)
    for (const r of (c.data ?? []) as Array<{ goal_id: string }>) chats.set(r.goal_id, (chats.get(r.goal_id) ?? 0) + 1)
    for (const r of (f.data ?? []) as Array<{ goal_id: string }>) files.set(r.goal_id, (files.get(r.goal_id) ?? 0) + 1)
    // OTHER-AI-45 P5 — each measurable goal's progress, read from the ledger (goals/progress.ts). A failure is
    // unknown with its reason, never a number. Additive field; the goals page is the only consumer.
    const progress = new Map<string, { line: string; value: number | null; share_of_target: number | null; gap: number | null; unknown_reason: string | null }>()
    const measurable = goals.filter(g => g.target_metric && g.target_value != null && g.status !== 'archived').slice(0, 20)
    if (measurable.length) {
      const { goalProgress, progressLine } = await import('@/lib/aria/goals/progress')
      const { resolveBusinessTimezone } = await import('@/lib/aria/business-timezone')
      const tz = await resolveBusinessTimezone(bid)
      await Promise.all(measurable.map(async g => {
        try {
          const p = await goalProgress(bid, g as never, tz)
          progress.set(g.id, { line: progressLine(p, Number(g.target_value)), value: p.value, share_of_target: p.share_of_target, gap: p.gap, unknown_reason: p.unknown_reason })
        } catch (e) {
          console.error('[aria/goals] progress failed:', (e as Error).message)
          progress.set(g.id, { line: 'Progress: unknown — your records could not be read just now.', value: null, share_of_target: null, gap: null, unknown_reason: 'read failed' })
        }
      }))
    }
    return NextResponse.json({
      goals: goals.map(g => ({ ...g, chat_count: c.error ? null : (chats.get(g.id) ?? 0), file_count: f.error ? null : (files.get(g.id) ?? 0), progress: progress.get(g.id) ?? null, week: notes.goals[g.id]?.checks[0] && g.target_metric ? checkLine({ metric: g.target_metric, target: g.target_value == null ? null : Number(g.target_value) }, notes.goals[g.id].checks[0]) : null })),
    })
  }
  return NextResponse.json({ goals: [] })
}

async function _POST(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const body = await validateBody(req, GoalBody)
  if ('error' in body) return body.error
  const split = splitFood(body.data), id = randomUUID()
  const v = validateGoal(split.body, null, new Date().toISOString())
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })
  // Noted before the goal exists, so there is never a food-cost goal nobody knows is one.
  if (split.food) { try { await markFood(bid, id, true) } catch (e) { console.error('[aria/goals] not noted:', (e as Error).message); return NextResponse.json({ error: 'The goal was not saved. Try again.' }, { status: 500 }) } }
  const { data, error } = await supabaseAdmin
    .from('aria_goals')
    .insert({ ...v.row, ...(split.food ? { id } : {}), business_id: bid, created_by: userId, status: 'active' })
    .select(GOAL_COLUMNS)
    .maybeSingle()
  if (error || !data) {
    console.error('[aria/goals] create failed:', error?.message ?? 'no row')
    return NextResponse.json({ error: 'The goal was not saved. Try again.' }, { status: 500 })
  }
  return NextResponse.json({ goal: split.food ? { ...data, target_metric: 'food_cost_pct' } : data })
}

export const GET = withBusinessContext('aria/goals', _GET)
export const POST = withBusinessContext('aria/goals', _POST)
