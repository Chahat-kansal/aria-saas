import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * GAPS-1 (G5) — WHAT IS LEARNED IN A GOAL STAYS IN THAT GOAL. `goal_id` existed on every memory; nothing
 * wrote it or read it. Memories with no goal are used everywhere, as before; one with a goal is used only in
 * that goal's chats, where it comes first.
 */
export interface ScopedMemory { id: string; kind: string; content: string; topic: string | null; importance: number }
type GoalRow = ScopedMemory & { goal_id: string }

/** Pure: drop other goals' memories, put this goal's first, keep the cap. */
export function applyGoalScope<T extends ScopedMemory>(memories: T[], goalRows: GoalRow[], goalId: string | null, cap = 15): Array<T | ScopedMemory> {
  const owner = new Map(goalRows.map(r => [r.id, r.goal_id]))
  const mine = goalId ? goalRows.filter(r => r.goal_id === goalId).map(({ goal_id: _g, ...m }) => m) : []
  const ids = new Set(mine.map(m => m.id))
  return [...mine, ...memories.filter(m => !ids.has(m.id) && (!owner.has(m.id) || owner.get(m.id) === goalId))].slice(0, cap)
}

/** Null when the read failed: the caller then uses no goal memory rather than leak one. */
export async function readGoalMemories(businessId: string, sensitiveOk: boolean): Promise<GoalRow[] | null> {
  const q = supabaseAdmin.from('aria_business_memory').select('id, kind, content, topic, importance, goal_id')
    .eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).not('goal_id', 'is', null)
  const { data, error } = await (sensitiveOk ? q : q.eq('sensitivity', 'normal')).order('importance', { ascending: false }).limit(300)
  if (error) { console.error('[goal-scope] read failed:', error.message); return null }
  return (data ?? []) as GoalRow[]
}
